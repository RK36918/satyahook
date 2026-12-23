---
name: cashfree-webhooks
description: Receive and verify Cashfree Payment Gateway webhooks. Use when writing a Cashfree webhook handler, fixing an x-webhook-signature mismatch, or testing Cashfree sandbox webhooks on localhost.
license: MIT
---

# Cashfree Payment Gateway webhooks

## The rules that matter

1. **Sign the timestamp, then the raw body, joined directly.** The signature is `base64(HMAC-SHA256(secret, x-webhook-timestamp + rawBody))`. **There is no dot between them.** One example in Cashfree's docs is written `$timestamp.$payload`, which looks as if there is.
2. **base64, not hex.** In PHP pass `true` as the last argument of `hash_hmac`.
3. **The secret is the Payment Gateway secret key** of the same environment. There is no separate webhook secret. This key also works for the API, so never use the production one in a test.
4. **Use the raw bytes**, never a body that was parsed and written again.
5. **Compare in constant time**, and refuse to run when the secret is empty.
6. **Record each payment once, by `data.payment.cf_payment_id`.** The same webhook can come twice.
7. **Answer 2xx only after saving.** A redirect counts as a failure. By default Cashfree tries again only three times, after 2, 10 and 30 minutes.

These rules are for Payment Gateway webhooks. Some other Cashfree products sign differently.

A paid order is `type` `PAYMENT_SUCCESS_WEBHOOK` with `data.payment.payment_status` `SUCCESS`. `payment_amount` is in rupees; convert it to integer paise once and keep paise.

Complete receivers for Express, Next.js, Flask, Django, Laravel and PHP: https://github.com/RK36918/satyahook/tree/main/examples/cashfree

## Check your signing code

Timestamp `1746427759733`, body `{"type":"PAYMENT_SUCCESS_WEBHOOK"}` and secret `test_secret` must give:

```
eaUBCsmRakchjWOeN9JcEj99AncIgaZPQ1ELj/D38dU=
```

## Test on localhost

```sh
npx satyahook listen 3000/webhooks/payments --sample cashfree
```

This prints a public link that forwards to the app, and sends one signed sample. Set `CASHFREE_SECRET_KEY` to the same value in the app and in this terminal, or leave it unset here and use `test_secret` in the app. Add the link in Cashfree's sandbox only.

Guide: https://satyahook.com/guides/test-cashfree-webhooks-localhost

## Safety

Never print, log or ask for the secret key. Never switch the signature check off to make a test pass.
