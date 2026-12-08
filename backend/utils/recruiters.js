/**
 * @fileoverview Recruiter (HR) verification registry.
 * An HR account can issue offers only once its company or a platform admin has verified it.
 * Automatic checks come from the shared engine in frontend/js/hr-verify.js.
 * In-memory per warm instance, bounded like the other stores.
 * @module backend/utils/recruiters
 */

'use strict';

const { checkRecruiter, isFreeMail } = require('../../frontend/js/hr-verify');

const MAX_RECRUITERS = 5000;
/** @type {Map<string, Object>} login email -> verification record */
const RECRUITERS = new Map();

const lc = s => String(s || '').trim().toLowerCase();

/**
 * Create (or replace) the record for an HR account. New records start as "pending".
 * @param {{ email: string, name: string, companyName: string, workEmail?: string, designation: string, cin: string, gstin?: string }} d
 * @param {string[]} [blacklist] company names on the fraud blacklist
 * @param {Object} [extra] fields to merge (status, decidedBy … — for seeds)
 * @returns {Object|null} the record, or null when the registry is full
 */
function register(d, blacklist, extra) {
  const email = lc(d.email);
  if (!RECRUITERS.has(email) && RECRUITERS.size >= MAX_RECRUITERS) return null;
  const workEmail = lc(d.workEmail || d.email);
  const result = checkRecruiter({ workEmail, companyName: d.companyName, cin: d.cin, gstin: d.gstin, blacklist: blacklist || [] });
  const rec = Object.assign({
    email, name: d.name, companyName: d.companyName, workEmail, designation: d.designation,
    cin: String(d.cin || '').toUpperCase(), gstin: String(d.gstin || '').toUpperCase() || null,
    status: 'pending', submittedAt: new Date().toISOString(),
  }, result, extra || {});
  RECRUITERS.set(email, rec);
  return rec;
}

/** @param {string} email login email @returns {Object|undefined} */
const get = email => RECRUITERS.get(lc(email));

/** Find by login email or work email. */
function find(email) {
  const e = lc(email);
  if (RECRUITERS.has(e)) return RECRUITERS.get(e);
  for (const r of RECRUITERS.values()) if (r.workEmail === e) return r;
  return undefined;
}

/**
 * Whether a user may issue offers. Company and admin accounts may; HR accounts only when verified.
 * HR accounts with no record (legacy) are treated as unverified.
 * @param {{ email: string, role: string }} user
 */
function canIssue(user) {
  if (!user) return false;
  if (user.role !== 'hr') return true;
  const r = get(user.email);
  return Boolean(r && r.status === 'verified');
}

/**
 * Approve or reject a recruiter.
 * @param {string} email
 * @param {'approve'|'reject'} decision
 * @param {{ email: string, role: string }} actor
 * @param {string} note
 * @returns {Object|undefined}
 */
function decide(email, decision, actor, note) {
  const r = get(email);
  if (!r) return undefined;
  r.status = decision === 'approve' ? 'verified' : 'rejected';
  r.decidedAt = new Date().toISOString();
  r.decidedBy = `${actor.email} (${actor.role === 'admin' ? 'Platform admin' : 'Company'})`;
  r.note = note || null;
  return r;
}

/** Records visible to an admin (all) or a company (its own HRs). */
function queueFor(user) {
  const all = Array.from(RECRUITERS.values());
  const list = user.role === 'admin' ? all : all.filter(r => lc(r.companyName) === lc(user.companyName));
  return list.sort((a, b) => (a.status === 'pending' ? -1 : 0) - (b.status === 'pending' ? -1 : 0));
}

/** Mask an email for public responses: pr***@techcorp.in */
function maskEmail(email) {
  const [u, d] = String(email || '').split('@');
  if (!d) return '***';
  return `${u.slice(0, 2)}***@${d}`;
}

/** Public view of a record — no CIN, no checks, masked email. */
function publicView(r) {
  return { name: r.name, designation: r.designation, companyName: r.companyName, status: r.status, workEmail: maskEmail(r.workEmail), decidedAt: r.decidedAt || null };
}

/* Demo seeds: two verified recruiters, one honest pending, one impersonator. */
function seed() {
  register({ email: 'hr@demo.com', name: 'Priya Mehra', companyName: 'TechCorp India Ltd', workEmail: 'priya.mehra@techcorp.in', designation: 'Talent Acquisition Lead', cin: 'U72200KA2015PTC081234' }, [], { status: 'verified', decidedAt: '2026-09-01T09:00:00Z', decidedBy: 'company@demo.com (Company)', note: 'Confirmed by TechCorp HR head' });
  register({ email: 'anita.hr@demo.com', name: 'Anita Joshi', companyName: 'Nimbus Analytics Pvt Ltd', workEmail: 'anita.joshi@nimbusanalytics.in', designation: 'Campus Recruiter', cin: 'U74999MH2018PTC305512' });
  register({ email: 'kiran.hr@demo.com', name: 'Kiran Das', companyName: 'TechCorp India Ltd', workEmail: 'techcorp.hiring.desk@gmail.com', designation: 'Senior HR', cin: 'TECHCORP2024' });
}
seed();

module.exports = { register, get, find, canIssue, decide, queueFor, publicView, maskEmail, isFreeMail, MAX_RECRUITERS, _map: RECRUITERS };
