#!/usr/bin/env node
'use strict';

const lib = require('../lib/listen');

const USAGE = `Satyahook: test payment webhooks on your own laptop

  satyahook listen <port>[/path]     free public link that forwards to your app (no account)
      satyahook listen 3000
      satyahook listen 3000/webhooks/payments
      satyahook listen 3000/webhooks/payments --sample razorpay

Options for listen:
  --sample <razorpay|cashfree>  also send one signed sample payment, to try it without a
                                gateway account. Signed with RAZORPAY_WEBHOOK_SECRET or
                                CASHFREE_SECRET_KEY from your environment, or "test_secret".
  --new                         make a new link instead of reusing today's
  --host <origin>               default ${lib.DEFAULT_HOST}

Use it with test mode only. Anything sent to the link is kept by Satyahook for up to 24 hours.
Credentials such as the Authorization header are hidden and never forwarded.

With a Satyahook account:
  satyahook init | test | status | example | send | verify | verify-audit
  satyahook listen --target <id> --to <local_url>
  satyahook help account             details of these commands
`;

const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const bold = paint(1);
const dim = paint(2);
const red = paint(31);
const green = paint(32);
const yellow = paint(33);

function parse(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--new') out.fresh = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--sample' || a === '--host') {
      const next = argv[i + 1];
      const missing = next === undefined || next.startsWith('--');
      if (a === '--host' && missing) throw lib.fault('--host needs an address');
      out[a.slice(2)] = missing ? 'razorpay' : next;
      if (!missing) i += 1;
    } else if (a.startsWith('-')) throw lib.fault(`Unknown option ${a}. Run satyahook --help`);
    else out._.push(a);
  }
  return out;
}

function accountCli() {
  try {
    return require('../../cli/bin/route11.js');
  } catch (err) {
    if (!err || err.code !== 'MODULE_NOT_FOUND') throw err;
    return require('@route11/cli/bin/route11.js');
  }
}

function showResult(entry, result) {
  const time = new Date(entry.at).toLocaleTimeString('en-IN', { hour12: false });
  const summary = lib.plain((entry.analysis && entry.analysis.summary) || `${entry.method} request`);
  console.log(`\n${dim(time)} ${bold(summary)}`);
  for (const warning of (entry.analysis && entry.analysis.warnings) || []) console.log(yellow(`  ! ${lib.plain(warning)}`));
  if (result.skipped) return console.log(yellow(`  Not sent: ${result.skipped}`));
  if (result.error) return console.log(red(`  Failed: ${lib.plain(result.error)}`));
  const ok = result.status >= 200 && result.status < 300;
  console.log((ok ? green : red)(`  Your app answered ${result.status}`) + dim(` in ${result.ms} ms`));
  if (!ok && result.body) console.log(dim(`  ${lib.plain(result.body)}`));
  if (result.hidden.length) console.log(yellow(`  Not forwarded (credentials are never stored): ${result.hidden.join(', ')}`));
}

async function listen(argv) {
  const args = parse(argv);
  if (args.help) { process.stdout.write(USAGE); return 0; }
  const base = lib.localUrl(args._[0]);
  const gateway = args.sample;
  if (gateway && !['razorpay', 'cashfree'].includes(gateway)) throw lib.fault('--sample takes razorpay or cashfree');
  const host = String(args.host || process.env.SATYAHOOK_HOST || lib.DEFAULT_HOST).replace(/\/+$/, '');
  const link = await lib.openLink({ host, file: lib.stateFile(), fresh: args.fresh });

  console.log(`${bold('Your test link')}${link.reused ? dim(' (same as before)') : ''}`);
  console.log(`  ${green(link.capture_url)}`);
  console.log(`Sends to  ${base}`);
  console.log(`See them  ${host}/inspect/${link.id}`);
  console.log(dim(`Paste the link in Razorpay or Cashfree, in test mode. It works until ${new Date(link.expires_at).toLocaleString('en-IN')}.`));
  console.log(dim('Satyahook answers the gateway 200 at once, whatever your app says. Press Ctrl+C to stop.'));

  process.on('SIGINT', () => {
    console.log(dim('\nStopped. The link stays yours until it expires; run the same command to use it again.'));
    process.exit(0);
  });

  const state = lib.newState(link.last);
  if (gateway) {
    const name = gateway === 'cashfree' ? 'CASHFREE_SECRET_KEY' : 'RAZORPAY_WEBHOOK_SECRET';
    await lib.sendSample({ host, link, gateway, secret: process.env[name] || 'test_secret' });
    console.log(`\nSent a sample ${gateway} payment, signed with ${process.env[name] ? name : 'the secret "test_secret"'}.`);
  }

  let complained = false;
  for (;;) {
    const out = await lib.pollOnce({ host, link, base, state, onResult: showResult });
    if (!out.ok && out.status === 404) {
      console.error(yellow('\nThis link has expired. Run the command again for a new one.'));
      return 1;
    }
    if (!out.ok && !complained) console.error(yellow(`\n${out.message} Trying again…`));
    if (out.ok && complained) console.log(green('Connected again.'));
    complained = !out.ok;
    await new Promise((resolve) => { setTimeout(resolve, out.ok ? lib.POLL_MS : 5 * lib.POLL_MS); });
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const command = argv[0];
  if (!command) { process.stdout.write(USAGE); return 1; }
  if (command === '--help' || command === '-h' || (command === 'help' && argv[1] !== 'account')) { process.stdout.write(USAGE); return 0; }
  if (command === 'help') { process.stdout.write(accountCli().USAGE.replace(/\broute11 (?=init|test|status|example|listen|send|verify)/g, 'satyahook ')); return 0; }
  // --target means the account version, which streams a real destination.
  if (command === 'listen' && !argv.includes('--target')) return listen(argv.slice(1));
  accountCli().main();
  return null;
}

if (require.main === module) {
  main().then((code) => { if (code !== null) process.exitCode = code; }).catch((err) => {
    console.error(red(err.friendly ? err.message : `Something went wrong: ${err.message}`));
    process.exitCode = 1;
  });
}

module.exports = { USAGE, parse };
