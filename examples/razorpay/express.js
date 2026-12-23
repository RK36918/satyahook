// Razorpay payment webhooks in Express.
// Run: RAZORPAY_WEBHOOK_SECRET=... node express.js
const crypto = require('crypto');
const express = require('express');

// Checks the Razorpay signature over the exact bytes received.
function signatureIsValid(rawBody, header) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) throw new Error('Set RAZORPAY_WEBHOOK_SECRET');
  const given = header('x-razorpay-signature');
  const expected = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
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
  if (!["payment.captured","order.paid"].includes(event.event)) return { status: 200, body: 'Ignored' };
  const payment = event.payload && event.payload.payment && event.payload.payment.entity;
  if (!payment || !payment.id) return { status: 200, body: 'Ignored' };
  const paymentId = payment.id;
  const orderId = payment.order_id;
  const amountPaise = payment.amount;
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
