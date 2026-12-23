'use strict';

// satyahook listen: a free public link whose requests are forwarded to an app on this machine.
// The link is a Satyahook Inspect address (24 hours, no account). Satyahook answers the
// gateway at once and keeps the request; this process reads it and sends it to the app.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_HOST = 'https://satyahook.com';
const POLL_MS = 2000;
const APP_TIMEOUT_MS = 15000;
// Two requests can be stored out of order, so each poll looks a little way back.
const LOOK_BACK = 10;

// Set by the HTTP client, or wrong once the body has been read and unpacked by Satyahook.
const NOT_FORWARDED = new Set([
  'host', 'connection', 'keep-alive', 'content-length', 'content-encoding', 'transfer-encoding',
  'accept-encoding', 'upgrade', 'te', 'trailer', 'expect', 'proxy-connection'
]);

function fault(message) {
  return Object.assign(new Error(message), { friendly: true });
}

// 3000 | 3000/webhooks/payments | localhost:3000/x | http://127.0.0.1:3000/x
function localUrl(input) {
  const text = String(input || '').trim();
  if (!text) throw fault('Tell me where your app is, for example: satyahook listen 3000/webhooks/payments');
  let full = text;
  if (/^\d{1,5}(\/.*)?$/.test(text)) full = `http://localhost:${text}`;
  else if (!/^[a-z]+:\/\//i.test(text)) full = `http://${text}`;
  let url;
  try { url = new URL(full); } catch { throw fault(`"${text}" is not a port or a web address.`); }
  if (!/^https?:$/.test(url.protocol)) throw fault('The app address must start with http:// or https://');
  return url;
}

// The path and query the gateway used after the link are added to the app address.
function appUrlFor(base, entry) {
  const url = new URL(base.toString());
  if (entry.path && entry.path !== '/') {
    const root = url.pathname.replace(/\/+$/, '');
    url.pathname = `${root}/${entry.path.replace(/^\/+/, '')}`;
    // Whoever holds the link must not climb out of the path the developer chose ("/../admin").
    if (!url.pathname.startsWith(`${root}/`)) url.pathname = root || '/';
  }
  if (entry.query) url.search = url.search ? `${url.search}&${entry.query}` : entry.query;
  return url;
}

function headersFor(entry) {
  const headers = new Headers();
  const hidden = [];
  for (const [name, value] of entry.headers || []) {
    const lower = String(name).toLowerCase();
    if (NOT_FORWARDED.has(lower) || lower === '…') continue;
    if (/\(hidden: Inspect never stores credentials\)$/.test(value)) { hidden.push(lower); continue; }
    try { headers.append(lower, value); } catch { hidden.push(lower); }
  }
  headers.set('x-satyahook-listen', '1');
  return { headers, hidden };
}

// Request content comes from outside: keep it from sending control codes to the terminal.
function plain(text) {
  return String(text ?? '').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ');
}

function refused(err) {
  const cause = err && err.cause;
  if (!cause) return false;
  if (cause.code === 'ECONNREFUSED') return true;
  return Array.isArray(cause.errors) && cause.errors.length > 0 && cause.errors.every((e) => e.code === 'ECONNREFUSED');
}

async function forward(base, entry, { fetchImpl = fetch } = {}) {
  const started = Date.now();
  const { headers, hidden } = headersFor(entry);
  const method = entry.method || 'POST';
  const body = method === 'GET' ? undefined : Buffer.from(entry.body || '', entry.body_encoding === 'base64' ? 'base64' : 'utf8');
  const send = (url) => fetchImpl(url, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(APP_TIMEOUT_MS) });
  const url = appUrlFor(base, entry);
  let res;
  try {
    res = await send(url);
  } catch (err) {
    // Some apps listen on 127.0.0.1 only while "localhost" means ::1. Nothing was
    // delivered on a refused connection, so trying the other address cannot repeat it.
    if (!refused(err) || url.hostname !== 'localhost') throw err;
    url.hostname = '127.0.0.1';
    res = await send(url);
  }
  const text = await res.text().catch(() => '');
  return { status: res.status, ms: Date.now() - started, body: text.slice(0, 300), hidden };
}

// ---------------------------------------------------------------- the link

function stateFile(home = os.homedir()) {
  return path.join(home, '.satyahook', 'listen.json');
}

function readSaved(file, host, nowMs = Date.now()) {
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))[host];
    // Not worth reusing for the last half hour: the link would stop in the middle of work.
    if (saved && saved.id && Date.parse(saved.expires_at) - nowMs > 30 * 60 * 1000) return saved;
  } catch { /* none saved */ }
  return null;
}

function save(file, host, link) {
  try {
    let all = {};
    try { all = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first one */ }
    all[host] = link;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    // The page id lets its holder read the requests: keep the file private.
    fs.writeFileSync(file, JSON.stringify(all, null, 2), { mode: 0o600 });
  } catch { /* a read-only home only means a new link next time */ }
}

async function api(host, pathname, { method = 'GET', fetchImpl = fetch } = {}) {
  let res;
  try {
    res = await fetchImpl(`${host}${pathname}`, { method, headers: { accept: 'application/json', 'user-agent': 'satyahook-cli/0.1' }, signal: AbortSignal.timeout(10000) });
  } catch {
    return { status: 0, body: { ok: false, message: `Could not reach ${host}. Check your internet connection.` } };
  }
  const body = await res.json().catch(() => ({ ok: false, message: `${host} answered ${res.status}` }));
  return { status: res.status, body };
}

async function openLink({ host, file, fresh, fetchImpl }) {
  const saved = fresh ? null : readSaved(file, host);
  if (saved) {
    const { status, body } = await api(host, `/inspect/${saved.id}/events.json`, { fetchImpl });
    if (body.ok) return { ...saved, reused: true, last: Math.max(0, ...body.events.map((e) => e.n)) };
    if (status !== 404) throw fault(body.message);
  }
  const made = await api(host, '/inspect/new.json', { method: 'POST', fetchImpl });
  if (!made.body.ok) throw fault(made.body.message || 'Could not make a link.');
  const link = { id: made.body.id, capture_url: made.body.capture_url, expires_at: made.body.expires_at };
  save(file, host, link);
  return { ...link, reused: false, last: 0 };
}

// ---------------------------------------------------------------- a sample payment

function signSample(gateway, secret, body, timestamp) {
  if (gateway === 'cashfree') {
    return {
      'x-webhook-timestamp': timestamp,
      'x-webhook-signature': crypto.createHmac('sha256', secret).update(timestamp + body).digest('base64')
    };
  }
  return {
    'x-razorpay-signature': crypto.createHmac('sha256', secret).update(body).digest('hex'),
    'x-razorpay-event-id': `evt_${crypto.randomBytes(7).toString('hex')}`
  };
}

async function sendSample({ host, link, gateway, secret, fetchImpl = fetch }) {
  const { body: sample } = await api(host, `/inspect/sample.json?gateway=${gateway}`, { fetchImpl });
  if (!sample.body) throw fault(sample.message || 'Could not make a sample payment.');
  const res = await fetchImpl(link.capture_url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...signSample(gateway, secret, sample.body, sample.timestamp) },
    body: sample.body,
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw fault(`The sample was not accepted: ${(await res.text()).slice(0, 200)}`);
}

// ---------------------------------------------------------------- reading and forwarding

// Reads new requests once and forwards them, oldest first. state: { last, seen }.
async function pollOnce({ host, link, base, state, onResult, fetchImpl = fetch }) {
  const after = Math.max(0, state.last - LOOK_BACK);
  const { status, body } = await api(host, `/inspect/${link.id}/events.json?after=${after}`, { fetchImpl });
  if (!body.ok) return { ok: false, status, message: body.message };
  const fresh = body.events.filter((e) => e.n > state.floor && !state.seen.has(e.n)).sort((a, b) => a.n - b.n);
  for (const entry of fresh) {
    state.seen.add(entry.n);
    state.last = Math.max(state.last, entry.n);
    if (entry.truncated) {
      onResult(entry, { skipped: 'It is over 32 KB, so only part was kept and it was not sent to your app.' });
      continue;
    }
    try {
      onResult(entry, await forward(base, entry, { fetchImpl }));
    } catch (err) {
      const why = refused(err) ? `Nothing is listening on ${base.origin}. Is your app running?`
        : err.name === 'TimeoutError' ? `Your app did not answer within ${APP_TIMEOUT_MS / 1000} seconds.`
          : (err.cause && err.cause.message) || err.message;
      onResult(entry, { error: why });
    }
  }
  return { ok: true, status };
}

function newState(last) {
  return { floor: last, last, seen: new Set() };
}

module.exports = {
  DEFAULT_HOST,
  POLL_MS,
  appUrlFor,
  fault,
  forward,
  headersFor,
  localUrl,
  newState,
  openLink,
  plain,
  pollOnce,
  readSaved,
  sendSample,
  signSample,
  stateFile
};
