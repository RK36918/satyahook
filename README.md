# Satyahook developer tools

Free tools for Razorpay and Cashfree payment webhooks: test them on your laptop, copy a receiver that works, and teach your AI coding assistant to get them right.

Made by [Satyahook](https://satyahook.com). Everything here works without an account and is MIT licensed.

## Test webhooks on localhost

With your app running on port 3000:

```sh
npx satyahook listen 3000/webhooks/payments --sample razorpay
```

You get a public link that forwards to your app, and one signed sample payment to try it with. Paste the link in Razorpay or Cashfree, in **test mode only**. Use `--sample cashfree` for Cashfree. Details and limits: [cli/README.md](cli/README.md).

## Receivers you can copy

| | Razorpay | Cashfree |
|---|---|---|
| Express | [express.js](examples/razorpay/express.js) | [express.js](examples/cashfree/express.js) |
| Next.js (App Router) | [nextjs-route.ts](examples/razorpay/nextjs-route.ts) | [nextjs-route.ts](examples/cashfree/nextjs-route.ts) |
| Flask | [flask_app.py](examples/razorpay/flask_app.py) | [flask_app.py](examples/cashfree/flask_app.py) |
| Django | [django_webhook.py](examples/razorpay/django_webhook.py) | [django_webhook.py](examples/cashfree/django_webhook.py) |
| Laravel | [PaymentWebhookController.php](examples/razorpay/PaymentWebhookController.php) | [PaymentWebhookController.php](examples/cashfree/PaymentWebhookController.php) |
| PHP | [webhook.php](examples/razorpay/webhook.php) | [webhook.php](examples/cashfree/webhook.php) |

Each one checks the signature over the raw body, records a payment once, and answers 2xx only after saving. The Express, Next.js, Flask and Django ones remember payments in memory: replace that with your database, as the comment in each file shows.

Tests run all of them against signed, repeated and badly signed webhooks, except the Laravel ones, which are only checked for valid PHP.

## Skills for AI coding assistants

Short instructions that help tools such as Claude Code and Cursor write these handlers correctly.

```sh
npx skills add RK36918/satyahook
```

- `razorpay-webhooks`
- `cashfree-webhooks`
- `woocommerce-payments`: paid orders stuck on Pending payment

## Check Satyahook's maths yourself

[proof/](proof/README.md) has the code Satyahook uses to check signatures, turn rupees into exact paise, and drop customer details in mirror mode, with 47 cases you can run on your own computer. It also says what it does not prove.

```sh
cd proof && node --test verify.test.js
```

## Guides

- [Test Razorpay webhooks on localhost](https://satyahook.com/guides/test-razorpay-webhooks-localhost)
- [Razorpay webhook signature mismatch](https://satyahook.com/guides/razorpay-webhook-signature-mismatch)
- [Razorpay webhook not received](https://satyahook.com/guides/razorpay-webhook-not-received)
- [Test Cashfree webhooks on localhost](https://satyahook.com/guides/test-cashfree-webhooks-localhost)
- [WooCommerce order stuck on Pending payment](https://satyahook.com/guides/woocommerce-pending-payment-razorpay)

## Help and contributions

Found a mistake, or want another framework? Open an issue or a pull request. See [CONTRIBUTING.md](CONTRIBUTING.md). Please never post keys, secrets or real customer data.

Satyahook is independent. It is not affiliated with Razorpay, Cashfree or WooCommerce.
