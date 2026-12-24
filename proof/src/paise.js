'use strict';

// Copied from the code Satyahook runs. Needs Node.js 18 or newer and nothing else.

// Rupees to integer paise, exactly. Only a plain decimal with at most two digits after
// the point is accepted ("499", "499.5", "499.50"). A third decimal digit, an exponent
// ("1e3") or anything else is refused (null) rather than rounded: a money amount that
// needs rounding is a parsing error, and a float would round it differently.
function paiseFromMajor(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (typeof value === 'number' && !Number.isFinite(value)) return null;
  const raw = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) return null;
  const [, sign, whole, frac = ''] = match;
  const paise = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(paise)) return null;
  return sign && paise !== 0 ? -paise : paise;
}

module.exports = { paiseFromMajor };
