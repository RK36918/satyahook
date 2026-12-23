'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const lib = require('../cli/lib/listen');
const { USAGE } = require('../cli/bin/satyahook');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const hmac = (text, encoding) => crypto.createHmac('sha256', 'test_secret').update(text).digest(encoding);

describe('skills', () => {
  for (const name of fs.readdirSync(path.join(root, 'skills'))) {
    it(`${name} has a name that matches its folder, and a description`, () => {
      const front = /^---\n([\s\S]*?)\n---\n/.exec(read('skills', name, 'SKILL.md'))[1];
      assert.match(front, new RegExp(`^name: ${name}$`, 'm'));
      const description = /^description: (.+)$/m.exec(front)[1];
      assert.ok(description.length > 50 && description.length <= 1024);
    });
  }

  it('print the right signatures for their fixed values', () => {
    assert.ok(read('skills', 'razorpay-webhooks', 'SKILL.md').includes(hmac('{"event":"payment.captured"}', 'hex')));
    assert.ok(read('skills', 'cashfree-webhooks', 'SKILL.md').includes(hmac('1746427759733{"type":"PAYMENT_SUCCESS_WEBHOOK"}', 'base64')));
  });
});

describe('listen', () => {
  it('forwards only to the address the developer chose', () => {
    assert.equal(lib.localUrl('3000/webhooks/pay').href, 'http://localhost:3000/webhooks/pay');
    assert.throws(() => lib.localUrl('99999'), /not a port/);
  });

  it('signs samples the way the gateways do', () => {
    assert.equal(lib.signSample('razorpay', 'test_secret', '{}')['x-razorpay-signature'], hmac('{}', 'hex'));
    assert.equal(lib.signSample('cashfree', 'test_secret', '{}', '1')['x-webhook-signature'], hmac('1{}', 'base64'));
  });

  it('explains the options the readme uses', () => {
    assert.match(USAGE, /--sample <razorpay\|cashfree>/);
  });
});

describe('readme', () => {
  it('links only to files that exist', () => {
    for (const [, target] of read('README.md').matchAll(/\]\((?!https?:)([^)#]+)\)/g)) assert.ok(fs.existsSync(path.join(root, target)), target);
  });
});
