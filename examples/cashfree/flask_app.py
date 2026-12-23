# Cashfree payment webhooks in Flask.
# Run: CASHFREE_SECRET_KEY=... flask --app flask_app run --port 4000
import base64
import hashlib
import hmac
import json
import os

from flask import Flask, request

app = Flask(__name__)


def signature_is_valid(raw_body: bytes, header) -> bool:
    """Checks the Cashfree signature over the exact bytes received."""
    secret = os.environ["CASHFREE_SECRET_KEY"].encode()
    timestamp = header("X-Webhook-Timestamp") or ""
    given = header("X-Webhook-Signature") or ""
    digest = hmac.new(secret, timestamp.encode() + raw_body, hashlib.sha256).digest()
    expected = base64.b64encode(digest).decode()
    return hmac.compare_digest(given.encode(), expected.encode())


# DEMO ONLY: a set forgets everything on restart and is not shared between workers.
# In your app, insert into a table with a UNIQUE payment_id column, for example
#   INSERT INTO paid_payments (payment_id, order_id, amount_paise) VALUES (%s, %s, %s)
#   ON CONFLICT (payment_id) DO NOTHING
# and mark the order paid in the same transaction. Return whether a row was inserted.
_seen = set()


def record_payment_once(payment_id, order_id, amount_paise) -> bool:
    """Records a payment once. Returns True the first time a payment id is seen."""
    if payment_id in _seen:
        return False
    _seen.add(payment_id)
    # TODO: mark order_id as paid in your database here.
    return True


def handle_payment_webhook(raw_body: bytes, header):
    """Returns (status, text). Answers 2xx only after the payment is saved."""
    if not signature_is_valid(raw_body, header):
        return 401, "Bad signature"
    try:
        event = json.loads(raw_body)
    except ValueError:
        return 400, "Not JSON"
    if event.get("type") != "PAYMENT_SUCCESS_WEBHOOK":
        return 200, "Ignored"
    data = event.get("data") or {}
    payment = data.get("payment") or {}
    if payment.get("cf_payment_id") is None or payment.get("payment_status") != "SUCCESS":
        return 200, "Ignored"
    payment_id = str(payment["cf_payment_id"])
    order_id = (data.get("order") or {}).get("order_id")
    amount_paise = round(float(payment.get("payment_amount") or 0) * 100)
    first = record_payment_once(payment_id, order_id, amount_paise)
    return 200, ("Recorded" if first else "Already recorded")


@app.post("/webhooks/payments")
def payment_webhook():
    # get_data() is the exact bytes. Do not use request.json before checking.
    status, text = handle_payment_webhook(request.get_data(), request.headers.get)
    return text, status
