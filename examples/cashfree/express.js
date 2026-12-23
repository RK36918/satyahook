// Cashfree payment webhooks in Express.
// Run: CASHFREE_SECRET_KEY=... node express.js
const crypto = require('crypto');
const express = require('express');

// Checks the Cashfree signature over the exact bytes received.
function signatureIsValid(rawBody, header) {
  const secret = process.env.CASHFREE_SECRET_KEY;
  if (!secret) throw new Error('Set CASHFREE_SECRET_KEY');
  const timestamp = header('x-webhook-timestamp');
  const given = header('x-webhook-signature');
  const expected = crypto.createHmac('sha256', secret).update(timestamp + rawBody, 'utf8').digest('base64');
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Records a payment once. Returns true the first time a payment id is seen.
// DEMO ONLY: a Set forgets everything on restart and is not shared between servers.
// In your app, insert into a table with a UNIQUE payment_id column, for example
//   INSERT INTO paid_payments (payment_id, order_id, amount_paise) VALUES ($1, $2, $3)
//   ON CONFLICT (payment_id) DO NOTHING
// and mark the order paid in the same transaction. Return whether a row was inserted.
const seen = new Set();
async function recordPaymentOnce(paymentId, orderId, amountPaise) {
  if (seen.has(paymentId)) return false;
  seen.add(paymentId);
  // TODO: mark orderId as paid in your database here.
  return true;
}

async function handlePaymentWebhook(rawBody, header) {
  if (!signatureIsValid(rawBody, header)) return { status: 401, body: 'Bad signature' };
  let event;
  try { event = JSON.parse(rawBody); } catch { return { status: 400, body: 'Not JSON' }; }
  if (event.type !== 'PAYMENT_SUCCESS_WEBHOOK') return { status: 200, body: 'Ignored' };
  const payment = event.data && event.data.payment;
  if (!payment || payment.cf_payment_id == null || payment.payment_status !== 'SUCCESS') return { status: 200, body: 'Ignored' };
  const paymentId = String(payment.cf_payment_id);
  const orderId = event.data.order && event.data.order.order_id;
  const amountPaise = Math.round(Number(payment.payment_amount) * 100);
  const first = await recordPaymentOnce(paymentId, orderId, amountPaise);
  // 2xx only after the payment is saved. If saving throws, the error answers 500 and the webhook is sent again.
  return { status: 200, body: first ? 'Recorded' : 'Already recorded' };
}

const app = express();

// express.text keeps the raw body. Do not put express.json() in front of this route:
// re-encoded JSON no longer matches the signature.
app.post('/webhooks/payments', express.text({ type: '*/*', limit: '1mb' }), async (req, res) => {
  try {
    const rawBody = typeof req.body === 'string' ? req.body : '';
    const result = await handlePaymentWebhook(rawBody, (name) => req.get(name) || '');
    res.status(result.status).send(result.body);
  } catch (err) {
    console.error('payment webhook failed', err);
    res.status(500).send('Not saved');
  }
});

if (require.main === module) {
  const port = Number(process.env.PORT) || 4000;
  app.listen(port, () => console.log(`Listening on http://localhost:${port}/webhooks/payments`));
}

module.exports = { app, handlePaymentWebhook, signatureIsValid };
