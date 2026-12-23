# satyahook

Test Razorpay and Cashfree webhooks on your own laptop. No account needed.

```sh
npx satyahook listen 3000/webhooks/payments
```

You get a public link. Paste it as the webhook URL in the Razorpay or Cashfree dashboard, in **test mode**. Each webhook is sent on to your app with its exact body and signature header, so your signature check works as it will in production. The terminal shows what arrived and what your app answered.

No gateway account yet? Send yourself a signed sample payment:

```sh
npx satyahook listen 3000/webhooks/payments --sample razorpay
```

It is signed with `RAZORPAY_WEBHOOK_SECRET` (or `CASHFREE_SECRET_KEY`) from your environment, or with `test_secret` if that is not set.

## Good to know

- The link lasts 24 hours. Running the command again reuses it, so you don't have to paste a new one; `--new` makes another.
- Satyahook answers the gateway `200` at once, whatever your app says, so the gateway will not retry. To see a failure, look at the terminal.
- Requests are kept for up to 24 hours and can be read on the page shown in the terminal. Use test mode only, never real customer payments.
- `Authorization` headers, cookies and API keys are hidden and not forwarded. PhonePe and Juspay prove themselves with `Authorization`, so that check cannot be tested this way.
- Bodies over 32 KB are not forwarded.
- Limits: 30 requests a minute per link, 10 new links an hour per network.

## For production

[Satyahook](https://satyahook.com) stores every payment webhook in India and keeps delivering it until your app confirms. With an account, `satyahook init`, `test`, `status` and `example` set it up from the terminal; `satyahook help account` explains them.

Node.js 18 or newer. MIT license.
