/**
 * @fileoverview SSRF-safe HTTP(S) fetcher for A11y Lens URL scans.
 *  - Only http: / https: on the default ports, no credentials in the URL.
 *  - Host names are resolved once and EVERY address must be public; the socket then
 *    connects to that checked address (custom `lookup`), so DNS rebinding cannot swap in
 *    127.0.0.1, 10.x, 169.254.169.254 (cloud metadata) or any other private range.
 *  - Redirects are followed by hand (max 3) and each hop is checked again.
 *  - Hard limits: 8 s timeout, size cap, text content types only.
 * @module backend/utils/safe-fetch
 */
'use strict';

const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');

const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 8000;
const BLOCKED_HOST = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain)$/i;

/* Test hook: lets the integration tests scan a stub site on 127.0.0.1. It only works when
   NODE_ENV === 'test', so production builds can never turn the loopback guard off. */
let testLoopback = false;
function _allowLoopbackForTests(on) { testLoopback = process.env.NODE_ENV === 'test' && Boolean(on); }
const testHost = host => testLoopback && host === '127.0.0.1';

/** IPv4 dotted string → 32-bit number. */
function v4num(ip) { return ip.split('.').reduce((n, o) => (n * 256) + Number(o), 0); }
const V4_BLOCKS = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
].map(([base, bits]) => [v4num(base), bits]);

/**
 * True for loopback, private, link-local, CGNAT, multicast, documentation and reserved addresses.
 * @param {string} ip
 * @returns {boolean}
 */
function isPrivateIp(ip) {
  const s = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIPv4(s)) {
    const n = v4num(s);
    return V4_BLOCKS.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      return ((n & mask) >>> 0) === ((base & mask) >>> 0);
    });
  }
  if (net.isIPv6(s)) {
    if (s === '::' || s === '::1') return true;
    const mapped = s.match(/^::ffff:(?:0:)?(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(s)) {
      const [hi, lo] = s.split(':').slice(-2).map(h => parseInt(h, 16));
      return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return /^(f[cd]|fe[89ab]|ff|2001:db8|64:ff9b|2002:)/.test(s) || /^0{0,4}:/.test(s);
  }
  return true; // not an IP at all → treat as unsafe
}

/**
 * Validate a user-supplied URL before any network access.
 * @param {string} input
 * @returns {{ ok: true, url: URL } | { ok: false, error: string }}
 */
function checkUrl(input) {
  let url;
  try { url = new URL(String(input || '').trim()); } catch { return { ok: false, error: 'Enter a full web address, for example https://example.com' }; }
  if (!['http:', 'https:'].includes(url.protocol)) return { ok: false, error: 'Only http and https addresses can be scanned' };
  if (url.username || url.password) return { ok: false, error: 'Addresses with a user name or password are not allowed' };
  if (url.port && !['80', '443'].includes(url.port) && !testHost(url.hostname)) return { ok: false, error: 'Only the standard web ports (80 and 443) can be scanned' };
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!host || BLOCKED_HOST.test(host) || (!host.includes('.') && !net.isIP(host))) return { ok: false, error: 'That address points to a private or local network' };
  if (net.isIP(host) && isPrivateIp(host) && !testHost(host)) return { ok: false, error: 'That address points to a private or local network' };
  if (String(input).length > 2048) return { ok: false, error: 'Address is too long' };
  return { ok: true, url };
}

/** dns.lookup replacement that only ever returns checked public addresses. */
function safeLookup(hostname, options, cb) {
  const done = typeof options === 'function' ? options : cb;
  const opts = typeof options === 'object' && options ? options : {};
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname) && !testHost(hostname)) return done(Object.assign(new Error('Blocked private address'), { code: 'EBLOCKED' }));
    const family = net.isIP(hostname);
    return opts.all ? done(null, [{ address: hostname, family }]) : done(null, hostname, family);
  }
  dns.lookup(hostname, { all: true }, (err, addrs) => {
    if (err) return done(err);
    if (!addrs.length || addrs.some(a => isPrivateIp(a.address))) return done(Object.assign(new Error('Blocked private address'), { code: 'EBLOCKED' }));
    return opts.all ? done(null, addrs) : done(null, addrs[0].address, addrs[0].family);
  });
  return undefined;
}

function getOnce(url, maxBytes) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(url, {
      method: 'GET', lookup: safeLookup, timeout: TIMEOUT_MS,
      headers: { 'User-Agent': 'OfferVault-A11yLens/1.0 (+https://github.com/G-Jayakiruthika/Offer_Vault)', Accept: 'text/html,text/css;q=0.9,*/*;q=0.1', 'Accept-Encoding': 'identity' },
    }, res => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) { res.resume(); resolve({ redirect: res.headers.location, status }); return; }
      const chunks = []; let size = 0;
      res.on('data', c => {
        size += c.length;
        if (size > maxBytes) { req.destroy(Object.assign(new Error('Page is too large to scan'), { code: 'ETOOBIG' })); return; }
        chunks.push(c);
      });
      res.on('end', () => resolve({ status, type: String(res.headers['content-type'] || ''), body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('The site took too long to answer'), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    req.end();
  });
}

/**
 * Fetch a public text resource safely.
 * @param {string} input URL
 * @param {{ maxBytes?: number, accept?: RegExp }} [opts]
 * @returns {Promise<{ ok: boolean, url?: string, body?: string, type?: string, error?: string }>}
 */
async function safeFetch(input, opts) {
  const maxBytes = (opts && opts.maxBytes) || 600 * 1024;
  const accept = (opts && opts.accept) || /text\/html|application\/xhtml|text\/css|text\/plain/i;
  let check = checkUrl(input);
  if (!check.ok) return check;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let res;
    try { res = await getOnce(check.url, maxBytes); } catch (e) {
      const msg = e.code === 'EBLOCKED' ? 'That address points to a private or local network'
        : e.code === 'ETOOBIG' ? 'Page is too large to scan'
          : e.code === 'ETIMEDOUT' ? 'The site took too long to answer' : 'Could not reach that site';
      return { ok: false, error: msg };
    }
    if (res.redirect) {
      let next;
      try { next = new URL(res.redirect, check.url).toString(); } catch { return { ok: false, error: 'The site sent a broken redirect' }; }
      check = checkUrl(next);
      if (!check.ok) return check;
      continue;
    }
    if (res.status >= 400) return { ok: false, error: `The site answered with HTTP ${res.status}` };
    if (res.type && !accept.test(res.type)) return { ok: false, error: 'That address is not a web page or stylesheet' };
    return { ok: true, url: check.url.toString(), body: res.body, type: res.type };
  }
  return { ok: false, error: 'Too many redirects' };
}

module.exports = { safeFetch, checkUrl, isPrivateIp, safeLookup, _allowLoopbackForTests };
