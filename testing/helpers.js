/**
 * @fileoverview Tiny zero-dependency test harness + Vercel req/res mocks.
 */
'use strict';

const results = [];
let passed = 0;
let failed = 0;
const suites = [];

function assert(name, cond, msg) {
  if (cond) { passed += 1; results.push(`  ✓ ${name}`); } else { failed += 1; results.push(`  ✗ ${name}${msg ? ` — ${msg}` : ''}`); }
}
function describe(label, fn) { suites.push({ label, fn }); }

let ipCounter = 0;
/** Each request gets its own IP unless one is given, so rate limits don't bleed between tests. */
function req({ method = 'GET', url = '/', body, token, headers = {}, ip } = {}) {
  ipCounter += 1;
  const h = { 'x-forwarded-for': ip || `10.0.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`, ...headers };
  if (body !== undefined && !('content-type' in h)) h['content-type'] = 'application/json';
  if (token) h.authorization = `Bearer ${token}`;
  return { method, url, body, headers: h };
}
function res() {
  return {
    statusCode: 200, body: null, headers: {},
    status(c) { this.statusCode = c; return this; },
    json(d) { this.body = d; return this; },
    end(s) { if (s && !this.body) { try { this.body = JSON.parse(s); } catch { this.body = s; } } return this; },
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; return this; },
  };
}
/** Invoke a handler and return the response mock. */
async function call(handler, opts) { const r = res(); await handler(req(opts), r); return r; }

async function run(title) {
  console.log(`\n${title}\n${'─'.repeat(50)}`);
  for (const s of suites) {
    results.push(`\n${s.label}`);
    try { await s.fn(); } catch (e) { failed += 1; results.push(`  ✗ suite crashed — ${e.message}`); }
  }
  console.log(results.join('\n'));
  console.log(`\n${'─'.repeat(50)}\nTotal: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`);
  if (failed) { console.log('\nSome tests failed.'); process.exit(1); }
  console.log('\nAll tests passed.');
}

module.exports = { assert, describe, call, run, req, res };
