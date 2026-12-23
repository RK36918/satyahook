# Razorpay payment webhooks in Flask.
# Run: RAZORPAY_WEBHOOK_SECRET=... flask --app flask_app run --port 4000
import hashlib
import hmac
import json
import os

from flask import Flask, request

app = Flask(__name__)


def signature_is_valid(raw_body: bytes, header) -> bool:
    """Checks the Razorpay signature over the exact bytes received."""
    secret = os.environ["RAZORPAY_WEBHOOK_SECRET"].encode()
    given = header("X-Razorpay-Signature") or ""
    expected = hmac.new(secret, raw_body, hashlib.sha256).hexdigest()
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
    if event.get("event") not in ("payment.captured", "order.paid"):
        return 200, "Ignored"
    payment = ((event.get("payload") or {}).get("payment") or {}).get("entity") or {}
    if not payment.get("id"):
        return 200, "Ignored"
    payment_id = payment["id"]
    order_id = payment.get("order_id")
    amount_paise = payment.get("amount")
    first = record_payment_once(payment_id, order_id, amount_paise)
    return 200, ("Recorded" if first else "Already recorded")


@app.post("/webhooks/payments")
def payment_webhook():
    # get_data() is the exact bytes. Do not use request.json before checking.
    status, text = handle_payment_webhook(request.get_data(), request.headers.get)
    return text, status
