/**
 * @fileoverview Recruiter (HR) verification — stops scammers posing as HR.
 *   GET   /api/recruiters/check?email=   public: is this a verified recruiter? (rate-limited, masked)
 *   GET   /api/recruiters/me             HR: my verification status and automatic checks
 *   GET   /api/recruiters/queue          admin: all HR accounts · company: HRs naming this company
 *   PATCH /api/recruiters/:email         admin or the named company: { decision: approve|reject, note }
 * @module backend/api/recruiters
 */

'use strict';

const { validateEmail, sanitizeText } = require('../utils/validation');
const S = require('../utils/security');
const store = require('../utils/store');
const recruiters = require('../utils/recruiters');
const auth = require('./auth');

const lc = s => String(s || '').trim().toLowerCase();

/** Tokens carry only email + role; the company name comes from the account record. */
async function withCompany(user) {
  if (user.role !== 'company') return user;
  await auth._ensureUsers();
  const acc = auth._users.get(user.email);
  return Object.assign({}, user, { companyName: acc ? acc.companyName : null });
}

async function handler(req, res) {
  if (!S.applyBaseSecurity(req, res, 'GET, PATCH')) return undefined;
  const [pathPart, query] = (req.url || '').split('?');
  const parts = pathPart.split('/').filter(Boolean); // api, recruiters, :sub
  const sub = parts[2] ? decodeURIComponent(parts[2]) : null;

  if (req.method === 'GET' && sub === 'check') {
    if (!S.rateLimit(req, res, 'recruiter-check', 60, 60 * 1000)) return S.send(res, 429, { error: 'Too many requests' });
    return check(res, new URLSearchParams(query || '').get('email'));
  }

  const { user: tokenUser, viaCookie } = S.authenticate(req);
  if (!tokenUser) return S.send(res, 401, { error: 'Authentication required' });
  const user = await withCompany(tokenUser);
  if (!S.csrfOk(req, viaCookie)) return S.send(res, 403, { error: 'CSRF check failed' });
  if (!S.rateLimit(req, res, 'recruiters', 30, 60 * 1000)) return S.send(res, 429, { error: 'Too many requests' });

  if (req.method === 'GET' && sub === 'me') return me(res, user);
  if (req.method === 'GET' && sub === 'queue') return queue(res, user);
  if (req.method === 'PATCH' && sub && sub !== 'me' && sub !== 'queue' && sub !== 'check') {
    const parsed = S.readJsonBody(req);
    if (!parsed.ok) return S.send(res, 400, { error: parsed.error });
    return decide(res, user, sub, parsed.body);
  }
  return S.send(res, 405, { error: 'Method not allowed' });
}

/** Public lookup — reveals only name, role, company and status. */
function check(res, email) {
  const v = validateEmail(email);
  if (!v.valid) return S.send(res, 400, { error: v.error });
  const r = recruiters.find(v.value);
  if (!r) return S.send(res, 200, { status: 'unknown', webmail: recruiters.isFreeMail(v.value) });
  return S.send(res, 200, Object.assign({ webmail: recruiters.isFreeMail(r.workEmail) }, recruiters.publicView(r)));
}

function me(res, user) {
  if (user.role !== 'hr') return S.send(res, 403, { error: 'Only HR accounts have a recruiter verification' });
  const r = recruiters.get(user.email);
  if (!r) return S.send(res, 404, { error: 'No verification record. Re-register with your work email and company CIN.' });
  return S.send(res, 200, { recruiter: r, canIssue: r.status === 'verified' });
}

function queue(res, user) {
  if (!['admin', 'company'].includes(user.role)) return S.send(res, 403, { error: 'Only admins and companies can review recruiters' });
  const list = recruiters.queueFor(user);
  return S.send(res, 200, { pending: list.filter(r => r.status === 'pending').length, recruiters: list });
}

function decide(res, user, email, body) {
  if (!['admin', 'company'].includes(user.role)) return S.send(res, 403, { error: 'Only admins and companies can verify recruiters' });
  const r = recruiters.get(email);
  if (!r) return S.send(res, 404, { error: 'Recruiter not found' });
  if (user.role === 'company' && lc(user.companyName) !== lc(r.companyName)) {
    return S.send(res, 403, { error: 'A company can only verify HR accounts that name it' });
  }
  if (!['approve', 'reject'].includes(body.decision)) return S.send(res, 400, { error: 'decision must be approve or reject' });
  const note = body.note ? sanitizeText(String(body.note), 300) : { valid: true, value: '' };
  if (!note.valid) return S.send(res, 400, { error: note.error });
  if (body.decision === 'approve' && store.isBlacklisted(r.companyName)) {
    return S.send(res, 409, { error: 'This company is on the fraud blacklist — its recruiters cannot be verified' });
  }
  const out = recruiters.decide(email, body.decision, user, note.value);
  store.audit(user.email, body.decision === 'approve' ? 'HR_VERIFIED' : 'HR_REJECTED', out.email);
  return S.send(res, 200, { recruiter: out });
}

module.exports = S.safeHandler(handler);
