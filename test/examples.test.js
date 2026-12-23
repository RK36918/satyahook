'use strict';

// Runs the receivers in examples/ against signed, repeated and badly signed webhooks.

const { after, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'satyahook-examples-'));
after(() => fs.rmSync(work, { recursive: true, force: true }));

const SECRET = 'test_secret';
const ENV = { razorpay: 'RAZORPAY_WEBHOOK_SECRET', cashfree: 'CASHFREE_SECRET_KEY' };
const example = (provider, file) => path.join(root, 'examples', provider, file);

// Spaces and a unicode name: these bytes change if the body is parsed and written again.
const BODIES = {
  razorpay: (event) => `{"event": "${event}", "payload": {"payment": {"entity": {"id": "pay_TEST1", "order_id": "order_TEST1", "amount": 49900, "notes": {"name": "\\u0d05\\u0d2d\\u0d3f"}}}}}`,
  cashfree: (type) => `{"type": "${type}", "data": {"order": {"order_id": "shop_1"}, "payment": {"cf_payment_id": 12345, "payment_status": "${type === 'PAYMENT_SUCCESS_WEBHOOK' ? 'SUCCESS' : 'FAILED'}", "payment_amount": 499.10, "note": "\\u0d05\\u0d2d\\u0d3f"}}}`
};

function headers(provider, body, secret = SECRET) {
  if (provider === 'razorpay') return { 'content-type': 'application/json', 'x-razorpay-signature': crypto.createHmac('sha256', secret).update(body).digest('hex') };
  const timestamp = '1746427759733';
  return { 'content-type': 'application/json', 'x-webhook-timestamp': timestamp, 'x-webhook-signature': crypto.createHmac('sha256', secret).update(timestamp + body).digest('base64') };
}

function cases(provider) {
  const paid = BODIES[provider](provider === 'razorpay' ? 'payment.captured' : 'PAYMENT_SUCCESS_WEBHOOK');
  const failed = BODIES[provider](provider === 'razorpay' ? 'payment.failed' : 'PAYMENT_FAILED_WEBHOOK');
  return [
    { body: paid, headers: headers(provider, paid, 'another secret'), want: [401, 'Bad signature'] },
    { body: paid, headers: { 'content-type': 'application/json' }, want: [401, 'Bad signature'] },
    { body: paid, headers: headers(provider, JSON.stringify(JSON.parse(paid))), want: [401, 'Bad signature'] },
    { body: paid, headers: headers(provider, paid), want: [200, 'Recorded'] },
    { body: paid, headers: headers(provider, paid), want: [200, 'Already recorded'] },
    { body: failed, headers: headers(provider, failed), want: [200, 'Ignored'] }
  ];
}

const works = (bin, args) => spawnSync(bin, args, { stdio: 'ignore' }).status === 0;

function runScript(bin, args, provider, extra = {}) {
  const out = spawnSync(bin, args, { input: JSON.stringify(cases(provider)), encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', [ENV[provider]]: SECRET, ...extra } });
  assert.equal(out.status, 0, out.stderr || out.stdout);
  assert.deepEqual(JSON.parse(out.stdout), cases(provider).map((c) => c.want));
}

for (const provider of ['razorpay', 'cashfree']) {
  describe(`${provider} receivers`, () => {
    process.env[ENV[provider]] = SECRET;

    it('Express', async () => {
      const { app } = require(example(provider, 'express.js'));
      const server = http.createServer(app);
      await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
      try {
        for (const c of cases(provider)) {
          const res = await fetch(`http://127.0.0.1:${server.address().port}/webhooks/payments`, { method: 'POST', headers: c.headers, body: c.body });
          assert.deepEqual([res.status, await res.text()], c.want);
        }
      } finally { server.close(); }
    });

    it('Next.js App Router', async (t) => {
      const [major, minor] = process.versions.node.split('.').map(Number);
      if (major < 22 || (major === 22 && minor < 18)) return t.skip('this Node.js cannot load TypeScript');
      const file = path.join(work, `${provider}.mts`);
      fs.copyFileSync(example(provider, 'nextjs-route.ts'), file);
      const { POST } = await import(file);
      for (const c of cases(provider)) {
        const res = await POST(new Request('http://localhost/', { method: 'POST', headers: c.headers, body: c.body }));
        assert.deepEqual([res.status, await res.text()], c.want);
      }
    });

    it('Flask', (t) => {
      if (!works('python3', ['-c', 'import flask'])) return t.skip('Flask is not installed');
      runScript('python3', ['-c', `import json, sys
sys.path.insert(0, ${JSON.stringify(path.dirname(example(provider, 'x')))})
import flask_app
client = flask_app.app.test_client()
out = []
for c in json.load(sys.stdin):
    r = client.post('/webhooks/payments', data=c['body'].encode(), headers=c['headers'])
    out.append([r.status_code, r.get_data(as_text=True)])
print(json.dumps(out))`], provider);
    });

    it('Django', (t) => {
      if (!works('python3', ['-c', 'import django'])) return t.skip('Django is not installed');
      runScript('python3', ['-c', `import json, sys
sys.path.insert(0, ${JSON.stringify(path.dirname(example(provider, 'x')))})
from django.conf import settings
settings.configure(ALLOWED_HOSTS=['*'], SECRET_KEY='test-only')
import django
django.setup()
from django.test import RequestFactory
from django_webhook import payment_webhook
out = []
for c in json.load(sys.stdin):
    extra = {'HTTP_' + k.upper().replace('-', '_'): v for k, v in c['headers'].items() if k != 'content-type'}
    r = payment_webhook(RequestFactory().post('/', data=c['body'].encode(), content_type='application/json', **extra))
    out.append([r.status_code, r.content.decode()])
print(json.dumps(out))`], provider);
    });

    it('PHP, and it refuses an empty secret', (t) => {
      if (!works('php', ['-r', 'exit(in_array("sqlite", PDO::getAvailableDrivers(), true) ? 0 : 1);'])) return t.skip('PHP with pdo_sqlite is not installed');
      const dsn = `sqlite:${path.join(work, `${provider}.sqlite`)}`;
      const load = `require ${JSON.stringify(example(provider, 'webhook.php'))};`;
      runScript('php', ['-r', `${load}
(new PDO(getenv('DATABASE_DSN')))->exec('CREATE TABLE paid_payments (payment_id VARCHAR(64) PRIMARY KEY, order_id VARCHAR(64), amount_paise BIGINT)');
$out = [];
foreach (json_decode(stream_get_contents(STDIN), true) as $c) {
  $out[] = handle_payment_webhook($c['body'], fn (string $n): string => (string) ($c['headers'][strtolower($n)] ?? ''));
}
echo json_encode($out);`], provider, { DATABASE_DSN: dsn });
      const saved = spawnSync('php', ['-r', `echo (new PDO(${JSON.stringify(dsn)}))->query('SELECT amount_paise FROM paid_payments')->fetchColumn();`], { encoding: 'utf8' }).stdout;
      assert.equal(Number(saved), provider === 'razorpay' ? 49900 : 49910);
      const empty = spawnSync('php', ['-r', `${load} handle_payment_webhook('{}', fn (string $n): string => '');`], { encoding: 'utf8', env: { ...process.env, [ENV[provider]]: '' } });
      assert.notEqual(empty.status, 0);
    });

    it('Laravel: valid PHP', (t) => {
      if (!works('php', ['-v'])) return t.skip('PHP is not installed');
      assert.ok(works('php', ['-l', example(provider, 'PaymentWebhookController.php')]));
    });
  });
}
