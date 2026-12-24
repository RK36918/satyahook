'use strict';

// node --test verify.test.js
// Checks the code in src/ against the cases in vectors/. No network, no packages, no keys.

const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyRazorpay, verifyCashfree } = require('./src/signatures');
const { paiseFromMajor } = require('./src/paise');
const { redactWebhook } = require('./src/redaction');

for (const v of require('./vectors/signatures.json')) {
  test(`signature: ${v.name}`, () => {
    const verify = v.gateway === 'cashfree' ? verifyCashfree : verifyRazorpay;
    assert.equal(verify({ ...v, rawBody: Buffer.from(v.body, 'utf8') }), v.valid);
  });
}

for (const { rupees, paise } of require('./vectors/paise.json')) {
  test(`paise: ${JSON.stringify(rupees)} is ${paise === null ? 'refused' : paise}`, () => {
    assert.equal(paiseFromMajor(rupees), paise);
  });
}

for (const v of require('./vectors/redaction.json')) {
  test(`redaction: ${v.name}`, () => {
    assert.equal(JSON.stringify(redactWebhook(v.received)), JSON.stringify(v.stored));
  });
}
