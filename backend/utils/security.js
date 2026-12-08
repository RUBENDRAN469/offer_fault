/**
 * @fileoverview Shared security layer for every OfferVault serverless function.
 *  - HMAC-SHA256 signed session tokens (JWT, HS256) with expiry + timing-safe check
 *  - HttpOnly / Secure / SameSite=Strict session cookie
 *  - CORS origin allow-list (no wildcard)
 *  - CSRF defence for cookie-authenticated, state-changing requests
 *  - In-memory sliding-window rate limiter (per IP + route)
 *  - Strict security headers, JSON-only bodies with size limit
 *  - Role-based access control helper
 * Secrets come ONLY from environment variables — nothing is hard-coded.
 * @module backend/utils/security
 */

'use strict';

const crypto = require('crypto');

const IS_PROD = process.env.NODE_ENV === 'production';
const TOKEN_TTL_SECONDS = Number(process.env.JWT_EXPIRES_IN) || 60 * 60 * 8; // 8 h
const MAX_BODY_BYTES = 16 * 1024;
const COOKIE_NAME = 'ov_session';

let _secret = null;
/**
 * Resolve the signing secret from the environment.
 * If JWT_SECRET is missing (local demo), a random per-instance secret is generated
 * so tokens can never be forged with a known value.
 * @returns {Buffer}
 */
function getSecret() {
  if (_secret) return _secret;
  const env = process.env.JWT_SECRET;
  if (env && env.length >= 32) {
    _secret = Buffer.from(env, 'utf8');
  } else {
    _secret = crypto.randomBytes(48);
  }
  return _secret;
}

/** @param {string|Buffer} s */
const b64url = s => Buffer.from(s).toString('base64url');

/**
 * Sign a session token (JWT HS256).
 * @param {{ email: string, role: string }} payload
 * @returns {string}
 */
function signToken(payload) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({
    sub: payload.email, email: payload.email, role: payload.role,
    iat: now, exp: now + TOKEN_TTL_SECONDS, jti: crypto.randomBytes(8).toString('hex'),
  }));
  const sig = crypto.createHmac('sha256', getSecret()).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

/**
 * Verify a token's signature, algorithm and expiry.
 * @param {string} token
 * @returns {{ email: string, role: string }|null}
 */
function verifyTokenString(token) {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  try {
    const h = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
    if (h.alg !== 'HS256' || h.typ !== 'JWT') return null; // blocks alg:none
    const expected = crypto.createHmac('sha256', getSecret()).update(`${header}.${body}`).digest();
    const given = Buffer.from(sig, 'base64url');
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!p.exp || p.exp < Math.floor(Date.now() / 1000)) return null;
    if (!['candidate', 'hr', 'company', 'admin'].includes(p.role)) return null;
    return { email: p.email, role: p.role };
  } catch {
    return null;
  }
}

/**
 * Parse cookies from the request.
 * @param {Object} req
 * @returns {Object<string,string>}
 */
function parseCookies(req) {
  const out = {};
  const raw = (req.headers && req.headers.cookie) || '';
  raw.split(';').forEach(pair => {
    const i = pair.indexOf('=');
    if (i > 0) out[pair.slice(0, i).trim()] = decodeURIComponent(pair.slice(i + 1).trim());
  });
  return out;
}

/**
 * Authenticate the request from a Bearer header or the HttpOnly session cookie.
 * @param {Object} req
 * @returns {{ user: {email:string,role:string}|null, viaCookie: boolean }}
 */
function authenticate(req) {
  const h = (req.headers && req.headers.authorization) || '';
  if (h.startsWith('Bearer ')) return { user: verifyTokenString(h.slice(7)), viaCookie: false };
  const c = parseCookies(req)[COOKIE_NAME];
  if (c) return { user: verifyTokenString(c), viaCookie: true };
  return { user: null, viaCookie: false };
}

/**
 * Build the Set-Cookie header for a session.
 * @param {string} token
 * @returns {string}
 */
function sessionCookie(token) {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${TOKEN_TTL_SECONDS}${IS_PROD ? '; Secure' : ''}`;
}

/** Allowed browser origins (no wildcard). */
function allowedOrigins() {
  const list = ['https://offervault-theta.vercel.app'];
  if (process.env.ALLOWED_ORIGIN) list.push(...process.env.ALLOWED_ORIGIN.split(',').map(s => s.trim()).filter(Boolean));
  if (!IS_PROD) list.push('http://localhost:3000', 'http://localhost:8077', 'http://localhost:8078');
  return list;
}

/**
 * Same-origin requests (Origin host === Host header) are always safe.
 * @param {Object} req @param {string} origin
 * @returns {boolean}
 */
function isSameOrigin(req, origin) {
  try { return new URL(origin).host === String((req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || ''); } catch { return false; }
}

/**
 * Apply security headers + CORS. Returns false if the request was fully handled (preflight / bad origin).
 * @param {Object} req @param {Object} res @param {string} methods
 * @returns {boolean} true to continue
 */
function applyBaseSecurity(req, res, methods) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Origin');

  const origin = req.headers && req.headers.origin;
  if (origin) {
    if (!allowedOrigins().includes(origin) && !isSameOrigin(req, origin)) {
      res.statusCode = 403;
      res.end(JSON.stringify({ error: 'Origin not allowed' }));
      return false;
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', `${methods}, OPTIONS`);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return false;
  }
  return true;
}

/**
 * CSRF: for state-changing requests that authenticate with the cookie, the
 * Origin/Referer must be an allowed origin and the body must be JSON
 * (an HTML form cannot send application/json cross-site).
 * @param {Object} req @param {boolean} viaCookie
 * @returns {boolean} true if safe
 */
function csrfOk(req, viaCookie) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
  const ct = String((req.headers && req.headers['content-type']) || '');
  if (!ct.toLowerCase().startsWith('application/json')) return false;
  if (!viaCookie) return true;
  const src = (req.headers && (req.headers.origin || req.headers.referer)) || '';
  if (!src) return false;
  try { if (isSameOrigin(req, new URL(src).origin)) return true; } catch { return false; }
  return allowedOrigins().some(o => src === o || src.startsWith(`${o}/`));
}

/**
 * Validate the request body: JSON object, under size limit.
 * @param {Object} req
 * @returns {{ ok: boolean, body?: Object, error?: string }}
 */
function readJsonBody(req) {
  let b = req.body;
  if (b === undefined || b === null || b === '') return { ok: true, body: {} };
  if (typeof b === 'string') {
    if (Buffer.byteLength(b) > MAX_BODY_BYTES) return { ok: false, error: 'Request body too large' };
    try { b = JSON.parse(b); } catch { return { ok: false, error: 'Malformed JSON' }; }
  } else if (Buffer.byteLength(JSON.stringify(b)) > MAX_BODY_BYTES) {
    return { ok: false, error: 'Request body too large' };
  }
  if (typeof b !== 'object' || Array.isArray(b)) return { ok: false, error: 'Body must be a JSON object' };
  // reject prototype-pollution keys
  if (Object.prototype.hasOwnProperty.call(b, '__proto__') || Object.prototype.hasOwnProperty.call(b, 'constructor')) {
    return { ok: false, error: 'Invalid body' };
  }
  return { ok: true, body: b };
}

const _buckets = new Map();
/**
 * Sliding-window rate limiter (per instance). Sets RateLimit headers.
 * @param {Object} req @param {Object} res @param {string} key @param {number} max @param {number} windowMs
 * @returns {boolean} true if allowed
 */
function rateLimit(req, res, key, max, windowMs) {
  const ip = String((req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip'])) || (req.socket && req.socket.remoteAddress) || 'unknown').split(',')[0].trim();
  const id = `${key}:${ip}`;
  const now = Date.now();
  const arr = (_buckets.get(id) || []).filter(t => now - t < windowMs);
  if (arr.length >= max) {
    const retry = Math.ceil((windowMs - (now - arr[0])) / 1000);
    res.setHeader('Retry-After', String(retry));
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', '0');
    _buckets.set(id, arr);
    return false;
  }
  arr.push(now);
  _buckets.set(id, arr);
  res.setHeader('RateLimit-Limit', String(max));
  res.setHeader('RateLimit-Remaining', String(max - arr.length));
  if (_buckets.size > 5000) { // memory guard under high traffic
    for (const [k, v] of _buckets) if (!v.length || now - v[v.length - 1] > windowMs) _buckets.delete(k);
  }
  return true;
}

/** Test helper: clear rate-limit buckets. */
function _resetRateLimits() { _buckets.clear(); }

/**
 * Send JSON safely.
 * @param {Object} res @param {number} status @param {Object} obj
 */
function send(res, status, obj) {
  if (typeof res.status === 'function' && typeof res.json === 'function') return res.status(status).json(obj);
  res.statusCode = status;
  res.end(JSON.stringify(obj));
  return undefined;
}

/**
 * Wrap a handler so unexpected errors never leak stack traces.
 * @param {Function} fn
 * @returns {Function}
 */
function safeHandler(fn) {
  return async function wrapped(req, res) {
    try {
      return await fn(req, res);
    } catch {
      return send(res, 500, { error: 'Internal server error' });
    }
  };
}

module.exports = {
  signToken, verifyTokenString, authenticate, sessionCookie, parseCookies,
  applyBaseSecurity, csrfOk, readJsonBody, rateLimit, send, safeHandler,
  allowedOrigins, isSameOrigin, COOKIE_NAME, _resetRateLimits,
};
