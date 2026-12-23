---
name: razorpay-webhooks
description: Receive and verify Razorpay webhooks. Use when writing a Razorpay webhook handler, fixing an X-Razorpay-Signature mismatch, testing on localhost, or finding out why a paid order was never marked paid.
license: MIT
---

# Razorpay webhooks

## The rules that matter

1. **Sign the raw body.** `X-Razorpay-Signature` is the lowercase hex HMAC-SHA256 of the exact request bytes. Never sign `JSON.stringify(req.body)` or any body that was parsed and written again.
2. **Use the webhook secret**, the one typed when the webhook was created. It is not the API key secret. Test mode and live mode have separate webhooks.
3. **Compare in constant time** (`crypto.timingSafeEqual`, `hmac.compare_digest`, `hash_equals`), and check the lengths first in Node.js.
4. **Refuse to run without a secret.** PHP's `hash_hmac` accepts an empty key, so a missing setting would let anyone fake a payment.
5. **Record each payment once, by payment id.** Razorpay can send the same event again, and sends both `payment.captured` and `order.paid` for one payment with different event ids. Use a unique column, not a check followed by an insert.
6. **Answer 2xx only after saving, and within 5 seconds.** Do emails and invoices afterwards. If saving fails, answer 500 so Razorpay sends it again.
7. **Do not rely on order.** Events can arrive in any order.

Amounts are integers in paise. Keep them that way.

## Do not confuse the two signatures

| | Webhook | After checkout |
|---|---|---|
| Where | `X-Razorpay-Signature` header | `razorpay_signature` field in the browser |
| Signed text | the raw body | `order_id + "\|" + payment_id` |
| Secret | webhook secret | API key secret |

## Getting the raw body

| Framework | Use | Not |
|---|---|---|
| Express | `express.raw({ type: '*/*' })` on the route, above `express.json()` | `req.body` after `express.json()` |
| Next.js App Router | `await req.text()` | `await req.json()` |
| Next.js Pages Router | `export const config = { api: { bodyParser: false } }`, then read the stream | `req.body` |
| Django | `request.body`, with `@csrf_exempt` | `request.POST` |
| Flask | `request.get_data()` | `request.json` |
| Laravel | `$request->getContent()`, route in `routes/api.php` | `$request->all()` |
| PHP | `file_get_contents('php://input')` | `$_POST` |

Complete receivers: https://github.com/RK36918/satyahook/tree/main/examples/razorpay

## Check your signing code

Body `{"event":"payment.captured"}` with secret `test_secret` must give:

```
7b4759e8bd54e78e807cd4f81e67b5a830c452a0d5ddee7c5cc53c1e25bcdaaa
```

If it does, the code is right and the body or the secret reaching it is wrong.

## Test on localhost

Razorpay refuses `localhost`, `ngrok.io`, `loca.lt` and `webhook.site` as webhook addresses. With the app running:

```sh
npx satyahook listen 3000/webhooks/payments --sample razorpay
```

This prints a public link that forwards to the app, and sends one signed sample. Set `RAZORPAY_WEBHOOK_SECRET` to the same value in the app and in this terminal, or leave it unset here and use `test_secret` in the app. Use the link in Test Mode only.

## When a webhook does not arrive

Check in this order: is the webhook still switched on (Razorpay turns it off after 24 hours of failures), is it the right mode, is the event ticked, is the payment captured and not only authorized, and does the address answer without a redirect. More: https://satyahook.com/guides/razorpay-webhook-not-received

## Safety

Never print, log or ask for the secret or API keys. To debug a secret, print its length. Never switch the signature check off to make a test pass.
