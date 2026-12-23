// Cashfree payment webhooks in a Next.js App Router route.
// Save as app/api/webhooks/payments/route.ts and set CASHFREE_SECRET_KEY in your environment.
import crypto from 'node:crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Checks the Cashfree signature over the exact bytes received.
function signatureIsValid(rawBody: string, header: (name: string) => string): boolean {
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
const seen = new Set<string>();
async function recordPaymentOnce(paymentId: string, orderId: string | undefined, amountPaise: number): Promise<boolean> {
  if (seen.has(paymentId)) return false;
  seen.add(paymentId);
  // TODO: mark orderId as paid in your database here.
  return true;
}

async function handlePaymentWebhook(rawBody: string, header: (name: string) => string) {
  if (!signatureIsValid(rawBody, header)) return { status: 401, body: 'Bad signature' };
  let event: any;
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

export async function POST(req: Request): Promise<Response> {
  try {
    // req.text() gives the exact bytes as a string. Do not use req.json() before checking.
    const rawBody = await req.text();
    const result = await handlePaymentWebhook(rawBody, (name) => req.headers.get(name) || '');
    return new Response(result.body, { status: result.status });
  } catch (err) {
    console.error('payment webhook failed', err);
    return new Response('Not saved', { status: 500 });
  }
}
