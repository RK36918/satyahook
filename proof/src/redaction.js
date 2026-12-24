'use strict';

// What Satyahook keeps of a webhook it only observes (mirror mode, sql/add_mirror_mode.sql).
//
// A list of what is KEPT, never a list of what to remove: a field a gateway adds tomorrow is
// dropped until it is named here. Kept: event names, payment, order, refund, settlement and
// dispute ids, exact amounts, statuses, times and bank references (UTR, RRN, ARN). Dropped:
// name, email, phone, address, card, UPI handle, bank account, free text, everything else.
//
// A kept text value must also look like an id. A shop can put anything in its order number,
// so a value with "@", a space, no digit, or the shape of an Indian mobile number is
// dropped too.
// Nothing is replaced by a hash: a phone number has so few possibilities that its hash can
// be turned back into the number.
//
// Deterministic: the same webhook always gives the same bytes, in the order written here.

const { isDeepStrictEqual } = require('util');
const TEST_HEADER = 'x-route11-test-event'; // marks Satyahook's own test payment

const VERSION = 'satyahook.redaction.v1';
const MARK = '_redacted';

const ID = /^[A-Za-z0-9_.#:\/-]{1,120}$/;
const TIME = /^\d{4}-\d{2}-\d{2}([T ][0-9:.]{4,18}(Z|[+-]\d{2}:?\d{2})?)?$/;
const MOBILE = /^(?:0|91|0091)?[6-9]\d{9}$/;
const AMOUNT = /^-?\d{1,15}(\.\d{1,2})?$/;

// Made by the gateway, so it is never a name or a phone number. It may have no digit in it.
const gatewayId = (v) => {
  if (typeof v === 'number') return Number.isSafeInteger(v) && v >= 0 ? v : undefined;
  return typeof v === 'string' && ID.test(v) ? v : undefined;
};
// Chosen by the shop.
const id = (v) => {
  const kept = gatewayId(v);
  return kept !== undefined && /\d/.test(String(kept)) && !MOBILE.test(String(kept).replace(/[.#:\/_-]/g, '')) ? kept : undefined;
};
const word = (v) => (typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,59}$/.test(v) ? v : undefined);
const flag = (v) => (typeof v === 'boolean' ? v : undefined);
// Whole paise, exactly.
const paise = (v) => (Number.isSafeInteger(v) ? v : undefined);
// Rupees with at most two decimals (Cashfree). A third decimal is refused, never rounded.
const rupees = (v) => ((typeof v === 'number' || typeof v === 'string') && AMOUNT.test(String(v)) ? v : undefined);
const time = (v) => {
  if (Number.isSafeInteger(v)) return v > 1e9 && v < 5e9 ? v : undefined; // unix seconds
  return typeof v === 'string' && TIME.test(v) ? v : undefined;
};
// A bank's own reference for the transfer. UPI's is 12 digits, longer than a mobile number.
const bankRef = (v) => (typeof v === 'string' && /^[A-Za-z0-9]{6,40}$/.test(v) && !/^0?[6-9]\d{9}$/.test(v) ? v : undefined);

const BANK = { rrn: bankRef, arn: bankRef, utr: bankRef, bank_transaction_id: bankRef, upi_transaction_id: bankRef };
const NOTES = { woocommerce_order_id: id, merchant_order_id: id, order_id: id };
const COMMON = { id: gatewayId, entity: word, amount: paise, currency: word, status: word, created_at: time };
const entity = (more) => ({ entity: { ...COMMON, ...more } });

const RAZORPAY = {
  entity: word,
  account_id: gatewayId,
  event: word,
  contains: [word],
  payload: {
    payment: entity({ order_id: gatewayId, method: word, captured: flag, international: flag, amount_refunded: paise, refund_status: word, fee: paise, tax: paise, acquirer_data: BANK, notes: NOTES }),
    order: entity({ amount_paid: paise, amount_due: paise, receipt: id, attempts: paise, notes: NOTES }),
    refund: entity({ payment_id: gatewayId, receipt: id, speed_processed: word, acquirer_data: BANK }),
    settlement: entity({ fees: paise, tax: paise, utr: bankRef }),
    dispute: entity({ payment_id: gatewayId, amount_deducted: paise, phase: word, reason_code: word, respond_by: time }),
    payment_link: entity({ reference_id: id }),
    invoice: entity({ payment_id: gatewayId, order_id: gatewayId })
  },
  created_at: time
};

const CASHFREE = {
  type: word,
  event_time: time,
  data: {
    order: { order_id: id, order_amount: rupees, order_currency: word },
    payment: { cf_payment_id: gatewayId, payment_status: word, payment_amount: rupees, payment_currency: word, payment_time: time, bank_reference: bankRef, payment_group: word },
    refund: { cf_refund_id: gatewayId, refund_id: id, cf_payment_id: gatewayId, order_id: id, refund_amount: rupees, refund_currency: word, refund_status: word, refund_arn: bankRef, created_at: time, processed_at: time }
  }
};

function keep(value, rule) {
  if (typeof rule === 'function') return rule(value);
  if (Array.isArray(rule)) {
    if (!Array.isArray(value)) return undefined;
    return value.slice(0, 20).map((v) => keep(v, rule[0])).filter((v) => v !== undefined);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out = {};
  for (const [name, inner] of Object.entries(rule)) {
    if (!Object.hasOwn(value, name)) continue;
    const kept = keep(value[name], inner);
    if (kept !== undefined) out[name] = kept;
  }
  return Object.keys(out).length ? out : undefined;
}

// A webhook from a gateway this file does not know keeps only its event name.
function redactWebhook(payload) {
  if (isRedacted(payload)) return payload;
  const known = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  let kept;
  if (typeof known.event === 'string' && known.payload && typeof known.payload === 'object') kept = keep(known, RAZORPAY);
  else if (typeof known.type === 'string' && known.data && typeof known.data === 'object') kept = keep(known, CASHFREE);
  else kept = keep(known, { event: word, type: word });
  return { [MARK]: VERSION, ...kept };
}

// The mark is only trusted together with content the rules would keep unchanged, so a sender
// cannot add it to have a full body stored. Key order does not count: Postgres jsonb changes it.
function isRedacted(payload) {
  if (!payload || typeof payload !== 'object' || payload[MARK] !== VERSION) return false;
  const { [MARK]: _mark, _delivery, ...body } = payload;
  return isDeepStrictEqual(redactWebhook(body), { [MARK]: VERSION, ...body });
}

// Headers a report needs. Never an address, a cookie or a credential.
const HEADERS = new Set(['content-type', 'x-razorpay-event-id', 'x-webhook-timestamp', 'x-webhook-version', 'webhook-id', 'webhook-timestamp', TEST_HEADER]);

function redactHeaders(headers = {}, alsoKeep = []) {
  const wanted = new Set([...HEADERS, ...alsoKeep.map((h) => String(h).toLowerCase())]);
  return Object.fromEntries(Object.entries(headers || {})
    .filter(([name, value]) => wanted.has(name.toLowerCase()) && value != null)
    .map(([name, value]) => [name.toLowerCase(), String(value).slice(0, 300)]));
}

module.exports = { MARK, VERSION, isRedacted, redactHeaders, redactWebhook };
