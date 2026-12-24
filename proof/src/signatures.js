'use strict';

// Copied from the code Satyahook runs. Needs Node.js 18 or newer and nothing else.

const crypto = require('crypto');

function asBuffer(rawBody) {
  if (Buffer.isBuffer(rawBody)) return rawBody;
  if (rawBody == null) return Buffer.alloc(0);
  return Buffer.from(typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody));
}

function timingSafeEqualString(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

// Razorpay: hex HMAC-SHA256 of the raw body with the webhook secret, in X-Razorpay-Signature.
// https://razorpay.com/docs/webhooks/validate-test/
function verifyRazorpay({ secret, signature, rawBody }) {
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(asBuffer(rawBody)).digest('hex');
  return timingSafeEqualString(String(signature).trim(), expected);
}

// Cashfree payments: base64 HMAC-SHA256 of x-webhook-timestamp followed directly by the raw
// body, with the Cashfree secret key, in x-webhook-signature.
// https://www.cashfree.com/docs/payments/online/webhooks/overview
function verifyCashfree({ secret, signature, timestamp, rawBody }) {
  if (!secret || !signature || !timestamp) return false;
  const signed = Buffer.concat([Buffer.from(String(timestamp).trim(), 'utf8'), asBuffer(rawBody)]);
  const expected = crypto.createHmac('sha256', secret).update(signed).digest('base64');
  return timingSafeEqualString(String(signature).trim(), expected);
}

module.exports = { verifyRazorpay, verifyCashfree };
