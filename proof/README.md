# Check Satyahook's maths yourself

Three parts of Satyahook you can run on your own computer, before you connect anything:

1. **Signatures.** Is a Razorpay or Cashfree webhook genuine?
2. **Paise.** Rupees become whole paise exactly, or are refused. Never rounded.
3. **Redaction.** What is stored of a webhook in mirror mode, and what is dropped.

You need Node.js 18 or newer. No account, no key, no packages, no internet.

```
node --test verify.test.js
```

`src/` is the code, `vectors/` the cases. The expected signatures were made with Python's `hmac`, not with this code. You can check the first one with OpenSSL: put its `body` in a file with no line break at the end, then

```
openssl dgst -sha256 -hmac satyahook-demo body.txt
```

Every name, number and secret in the cases is made up.

## Where your data goes in mirror mode

Mirror mode means Satyahook watches a second copy of each webhook. Your shop keeps its own webhook, and Satyahook sends nothing to it.

1. Razorpay sends the copy to Satyahook, signed with a separate secret that Satyahook made for you. It ends after 30 days, and you can replace it or delete the webhook in Razorpay at any time. Your main secret stays with you.
2. The copy passes through Cloudflare's network to a server in Bangalore.
3. In that server's memory, the signature is checked on the exact bytes that arrived.
4. Customer details are dropped.
5. What is left is stored in a database in Mumbai, with a SHA-256 fingerprint of the bytes that arrived.

**Kept:** event name; payment, order, refund, settlement and dispute ids; exact amounts; status; payment method (such as `upi`); times; bank references (UTR, RRN, ARN).

**Dropped:** name, email, phone, address, card, UPI handle, bank account, notes other than the order number, and any field not on the kept list. A field a gateway adds tomorrow is dropped too.

## What this does not prove

- **Live mode is different.** When Satyahook delivers webhooks to your app, it stores the full body, customer details included, for your plan's history. Your app needs the exact body, also on a retry.
- **Cashfree** signs every webhook with your account's secret key. A Cashfree mirror needs that key; there is no separate one.
- **An order number is your own text.** A value with "@", a space, no digit, or the shape of an Indian mobile number is dropped, but a name joined to a digit, such as `asha7`, would be kept. Use plain order numbers.
- **The fingerprint** cannot be turned back into the webhook, but someone who already has the exact webhook can show it matches.
- These tests show what this code does. They cannot show you which code a server runs. Satyahook has had no outside security audit, and has no SOC 2 or ISO 27001 certificate.
- Standby server: `draft_unverified_ha`. A standby taking over has not been proven.
- Uptime during real shop traffic: `UNKNOWN`. No shop has completed a pilot yet.
