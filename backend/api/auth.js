/**
 * @fileoverview Authentication — POST /api/auth (login), POST /api/auth/register,
 * POST /api/auth/logout, GET /api/auth/me.
 * Argon2id (m=64 MiB, t=3, p=4) password hashing, HMAC-signed tokens,
 * HttpOnly/Secure/SameSite=Strict cookie, rate limiting and account lockout.
 * @module backend/api/auth
 */

'use strict';

const { hashPassword, verifyPassword, needsRehash } = require('../utils/hash');
const { validateEmail, validatePassword, validateRole, sanitizeText } = require('../utils/validation');
const S = require('../utils/security');
const store = require('../utils/store');
const recruiters = require('../utils/recruiters');

/** Demo accounts. The password is hashed with Argon2id at cold start — never stored in plain text. */
const DEMO_ACCOUNTS = [
  { email: 'candidate@demo.com', name: 'Arjun Sharma', role: 'candidate' },
  { email: 'hr@demo.com', name: 'Priya Mehra', role: 'hr', companyName: 'TechCorp India Ltd' },
  { email: 'anita.hr@demo.com', name: 'Anita Joshi', role: 'hr', companyName: 'Nimbus Analytics Pvt Ltd' },
  { email: 'kiran.hr@demo.com', name: 'Kiran Das', role: 'hr', companyName: 'TechCorp India Ltd' },
  { email: 'company@demo.com', name: 'TechCorp India', role: 'company', companyName: 'TechCorp India Ltd' },
  { email: 'admin@demo.com', name: 'Platform Admin', role: 'admin' },
];
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'demo123';

/** @type {Map<string, Object>} */
const USERS = new Map();
let ready = null;
function ensureUsers() {
  if (!ready) {
    ready = hashPassword(DEMO_PASSWORD).then(hash => {
      DEMO_ACCOUNTS.forEach(u => USERS.set(u.email, { ...u, passwordHash: hash }));
    });
  }
  return ready;
}

/** Failed-login tracking for lockout: email -> { count, until } */
const FAILS = new Map();
const LOCK_AFTER = 5;
const LOCK_MS = 15 * 60 * 1000;

const delay = () => new Promise(r => setTimeout(r, 150 + Math.floor(Math.random() * 100)));
const publicUser = u => {
  const out = { email: u.email, name: u.name, role: u.role, companyName: u.companyName || null };
  if (u.role === 'hr') { const r = recruiters.get(u.email); out.hrStatus = r ? r.status : 'pending'; }
  return out;
};

async function handler(req, res) {
  if (!S.applyBaseSecurity(req, res, 'GET, POST')) return undefined;
  const path = (req.url || '').split('?')[0];

  if (req.method === 'GET' && path.endsWith('/me')) {
    const { user } = S.authenticate(req);
    if (!user) return S.send(res, 401, { error: 'Authentication required' });
    return S.send(res, 200, { user });
  }
  if (req.method !== 'POST') return S.send(res, 405, { error: 'Method not allowed' });
  if (!S.csrfOk(req, false)) return S.send(res, 415, { error: 'Content-Type must be application/json' });
  if (!S.rateLimit(req, res, 'auth', 10, 60 * 1000)) return S.send(res, 429, { error: 'Too many attempts. Try again later.' });

  const parsed = S.readJsonBody(req);
  if (!parsed.ok) return S.send(res, 400, { error: parsed.error });
  await ensureUsers();

  if (path.endsWith('/logout')) {
    res.setHeader('Set-Cookie', `${S.COOKIE_NAME}=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0`);
    return S.send(res, 200, { ok: true });
  }
  if (path.endsWith('/register')) return handleRegister(parsed.body, res);
  return handleLogin(parsed.body, res);
}

async function handleLogin(body, res) {
  const emailRes = validateEmail(body.email);
  if (!emailRes.valid) return S.send(res, 400, { error: emailRes.error });
  if (typeof body.password !== 'string' || !body.password || body.password.length > 128) {
    return S.send(res, 400, { error: 'Password is required' });
  }

  const f = FAILS.get(emailRes.value);
  if (f && f.until > Date.now()) {
    await delay();
    return S.send(res, 423, { error: 'Account temporarily locked after repeated failures. Try again in 15 minutes.' });
  }

  const user = USERS.get(emailRes.value);
  const valid = user ? await verifyPassword(user.passwordHash, body.password) : false;
  if (!valid) {
    const rec = FAILS.get(emailRes.value) || { count: 0, until: 0 };
    rec.count += 1;
    if (rec.count >= LOCK_AFTER) { rec.until = Date.now() + LOCK_MS; rec.count = 0; }
    FAILS.set(emailRes.value, rec);
    await delay(); // same response + timing for unknown user and wrong password
    return S.send(res, 401, { error: 'Invalid email or password' });
  }
  FAILS.delete(emailRes.value);
  if (needsRehash(user.passwordHash)) user.passwordHash = await hashPassword(body.password);

  const token = S.signToken(user);
  res.setHeader('Set-Cookie', S.sessionCookie(token));
  store.audit(user.email, 'LOGIN', user.role);
  return S.send(res, 200, { token, user: publicUser(user) });
}

async function handleRegister(body, res) {
  const emailRes = validateEmail(body.email);
  const passRes = validatePassword(body.password);
  const roleRes = validateRole(body.role);
  const nameRes = sanitizeText(body.name, 100);

  const errors = [];
  if (!emailRes.valid) errors.push(emailRes.error);
  if (!passRes.valid) errors.push(passRes.error);
  if (!roleRes.valid) errors.push(roleRes.error);
  else if (roleRes.value === 'admin') errors.push('Admin accounts cannot be self-registered');
  if (!nameRes.valid) errors.push(nameRes.error);
  if (body.consent !== true) errors.push('You must accept the privacy notice (DPDP Act 2023 consent)');
  let hr = null;
  if (roleRes.valid && roleRes.value === 'hr') {
    // Recruiter verification: HR sign-ups must say who they work for, so it can be checked
    const company = sanitizeText(body.companyName || '', 200);
    const designation = sanitizeText(body.designation || '', 100);
    const cin = sanitizeText(String(body.cin || '').toUpperCase(), 40);
    const gstin = sanitizeText(String(body.gstin || '').toUpperCase(), 40);
    const work = body.workEmail ? validateEmail(body.workEmail) : emailRes;
    if (!company.valid || !company.value) errors.push('HR accounts need the company name');
    if (!designation.valid || !designation.value) errors.push('HR accounts need a designation');
    if (!cin.valid || !cin.value) errors.push('HR accounts need the company CIN');
    if (!work.valid) errors.push('Enter a valid work email');
    if (!errors.length) hr = { companyName: company.value, designation: designation.value, cin: cin.value, gstin: gstin.valid ? gstin.value : '', workEmail: work.value };
  }
  if (errors.length) return S.send(res, 400, { errors });

  if (USERS.has(emailRes.value)) {
    await delay();
    return S.send(res, 409, { error: 'An account with this email already exists' });
  }

  const newUser = {
    email: emailRes.value,
    name: nameRes.value,
    role: roleRes.value,
    companyName: roleRes.value !== 'candidate' ? (sanitizeText(body.companyName || '', 200).value || null) : null,
    passwordHash: await hashPassword(body.password),
    consentAt: new Date().toISOString(),
  };
  USERS.set(newUser.email, newUser);
  store.audit(newUser.email, 'REGISTER', newUser.role);
  if (hr) {
    const rec = recruiters.register(Object.assign({ email: newUser.email, name: newUser.name }, hr), store.isBlacklisted(hr.companyName) ? [hr.companyName] : []);
    if (!rec) return S.send(res, 503, { error: 'Recruiter registry is at capacity' });
  }

  const token = S.signToken(newUser);
  res.setHeader('Set-Cookie', S.sessionCookie(token));
  return S.send(res, 201, { token, user: publicUser(newUser) });
}

module.exports = S.safeHandler(handler);
module.exports._users = USERS;
module.exports._ensureUsers = ensureUsers;
module.exports._fails = FAILS;
