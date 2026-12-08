/**
 * @fileoverview Data layer for OfferVault serverless functions.
 * In-memory repository (per warm instance) with the same interface a Postgres
 * adapter would expose. Every query is a keyed lookup or filter on validated
 * values — there is no string-built SQL anywhere, so SQL injection is not possible;
 * a DB adapter must use parameterised queries only (see README).
 * Bounded collections protect memory under high traffic.
 * @module backend/utils/store
 */

'use strict';

const crypto = require('crypto');

const MAX_OFFERS = 10000;
const MAX_REPORTS = 5000;
const MAX_AUDIT = 2000;

/** All offer lifecycle statuses. */
const OFFER_STATUSES = ['offered', 'accepted', 'declined', 'withdrawn', 'pre_joining', 'joined', 'delayed', 'revoked', 'expired'];

/** Allowed transitions per role (admin may override any). */
const TRANSITIONS = {
  candidate: { offered: ['accepted', 'declined'], accepted: ['withdrawn'] },
  hr:      { offered: ['revoked', 'expired'], accepted: ['revoked', 'pre_joining'], pre_joining: ['joined', 'revoked', 'delayed'], delayed: ['joined', 'revoked'] },
  company: { offered: ['revoked', 'expired'], accepted: ['revoked', 'pre_joining'], pre_joining: ['joined', 'revoked', 'delayed'], delayed: ['joined', 'revoked'] },
};

/** Fraud report statuses incl. appeals. */
const REPORT_STATUSES = ['pending', 'investigating', 'confirmed', 'dismissed', 'appealed', 'appeal_upheld', 'appeal_rejected'];

/**
 * Deterministic SHA-256 fingerprint of an offer's binding terms.
 * @param {Object} o
 * @returns {string}
 */
function fingerprintOf(o) {
  const canonical = JSON.stringify({
    companyName: String(o.companyName || '').trim().toLowerCase(),
    candidateEmail: String(o.candidateEmail || '').trim().toLowerCase(),
    roleTitle: String(o.roleTitle || '').trim().toLowerCase(),
    ctc: Number(o.ctc) || 0,
    joiningDate: o.joiningDate ? String(o.joiningDate).slice(0, 10) : null,
  });
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/**
 * Map exact CTC (₹) to a band — the only compensation value shown without consent.
 * @param {number} ctc
 * @returns {string}
 */
function ctcToBand(ctc) {
  if (!ctc) return 'Not disclosed';
  if (ctc < 300000) return 'Below ₹3 LPA';
  if (ctc < 600000) return '₹3–6 LPA';
  if (ctc < 1000000) return '₹6–10 LPA';
  if (ctc < 1500000) return '₹10–15 LPA';
  if (ctc < 2000000) return '₹15–20 LPA';
  return 'Above ₹20 LPA';
}

function seed() {
  const offers = new Map();
  [
    { orn: 'ORN-2024-TECH-0001-XJ7K', companyName: 'TechCorp India Ltd', candidateEmail: 'candidate@demo.com', roleTitle: 'Senior Software Engineer', ctc: 2400000, joiningDate: '2025-02-01', status: 'accepted', issuedBy: 'hr@demo.com', issuedAt: '2024-12-01T10:00:00Z', officeLocation: 'Bengaluru' },
    { orn: 'ORN-2024-FINK-0017-MN3P', companyName: 'FinKraft Solutions', candidateEmail: 'candidate@demo.com', roleTitle: 'Product Manager', ctc: 2200000, joiningDate: '2025-01-15', status: 'offered', issuedBy: 'hr@demo.com', issuedAt: '2024-12-10T09:30:00Z', officeLocation: 'Pune' },
    { orn: 'ORN-2024-FAKE-0099-ZZ0Z', companyName: 'GlobalSoft Technologies', candidateEmail: 'candidate@demo.com', roleTitle: 'Data Analyst', ctc: 1800000, joiningDate: '2025-03-01', status: 'declined', issuedBy: 'unknown@globalsoft.example', issuedAt: '2024-11-20T09:30:00Z', officeLocation: '' },
  ].forEach(o => {
    o.fingerprint = fingerprintOf(o);
    o.consent = { shareExactCtc: false, updatedAt: null };
    o.lifecycle = [{ event: o.status, at: o.issuedAt, actor: o.issuedBy }];
    offers.set(o.orn, o);
  });
  const reports = [
    { id: 'FR-0001', reportedCompany: 'GlobalSoft Technologies', orn: 'ORN-2024-FAKE-0099-ZZ0Z', description: 'Asked for a ₹25,000 "training deposit" before issuing the joining letter.', evidence: 'Payment request email + WhatsApp screenshots (SHA-256 of files recorded).', evidenceHash: crypto.createHash('sha256').update('demo-evidence-1').digest('hex'), reportedBy: 'candidate@demo.com', reportedAt: '2024-11-25T08:00:00Z', status: 'confirmed', reviewNote: 'Deposit demand confirmed by three candidates.', appeal: null },
  ];
  const idx = { byFingerprint: new Map(), byCandidate: new Map(), byIssuer: new Map() };
  offers.forEach(o => indexOffer(idx, o));
  return { offers, reports, audit: [], erased: new Set(), idx };
}

/** Add `orn` to the Set stored under `key` in `map`. */
function addTo(map, key, orn) {
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(orn);
}

/** Maintain O(1) secondary indexes (fingerprint, candidate, issuer). */
function indexOffer(idx, o) {
  idx.byFingerprint.set(o.fingerprint, o.orn);
  addTo(idx.byCandidate, o.candidateEmail, o.orn);
  addTo(idx.byIssuer, o.issuedBy, o.orn);
}

let db = seed();

/**
 * Append to the tamper-evident audit chain (each entry hashes the previous one).
 * @param {string} actor @param {string} action @param {string} target
 */
function audit(actor, action, target) {
  const prev = db.audit.length ? db.audit[db.audit.length - 1].hash : '0'.repeat(64);
  const entry = { at: new Date().toISOString(), actor, action, target, prev };
  entry.hash = crypto.createHash('sha256').update(JSON.stringify(entry)).digest('hex');
  db.audit.push(entry);
  if (db.audit.length > MAX_AUDIT) db.audit.shift();
}

/**
 * Add a new offer and update every index.
 * @param {Object} offer
 */
function addOffer(offer) {
  db.offers.set(offer.orn, offer);
  indexOffer(db.idx, offer);
}

/**
 * O(1) duplicate lookup by SHA-256 fingerprint.
 * @param {string} fp
 * @returns {Object|null}
 */
function findByFingerprint(fp) {
  const orn = db.idx.byFingerprint.get(fp);
  return orn ? db.offers.get(orn) || null : null;
}

/**
 * Offers for one candidate or issuer without scanning the whole registry.
 * @param {'candidate'|'issuer'} kind @param {string} email
 * @returns {Object[]}
 */
function offersFor(kind, email) {
  const set = (kind === 'candidate' ? db.idx.byCandidate : db.idx.byIssuer).get(email);
  return set ? [...set].map(orn => db.offers.get(orn)).filter(Boolean) : [];
}

/**
 * Move a candidate's offers to a new (pseudonymised) email in the index.
 * @param {string} from @param {string} to
 * @returns {number} offers updated
 */
function reassignCandidate(from, to) {
  const set = db.idx.byCandidate.get(from);
  if (!set) return 0;
  set.forEach(orn => { const o = db.offers.get(orn); if (o) { o.candidateEmail = to; o.notes = null; o.consent = { shareExactCtc: false, updatedAt: new Date().toISOString() }; } addTo(db.idx.byCandidate, to, orn); });
  db.idx.byCandidate.delete(from);
  return set.size;
}

/**
 * Is this company on the confirmed blacklist (confirmed or under appeal)?
 * @param {string} companyName
 * @returns {boolean}
 */
function isBlacklisted(companyName) {
  if (!db.blacklist) {
    db.blacklist = new Set(db.reports
      .filter(r => r.status === 'confirmed' || r.status === 'appealed')
      .map(r => r.reportedCompany.toLowerCase()));
  }
  return db.blacklist.has(String(companyName || '').toLowerCase());
}

/** Invalidate the memoised blacklist after any fraud-report change. */
function reportsChanged() {
  db.blacklist = null;
}

module.exports = {
  addOffer, findByFingerprint, offersFor, reassignCandidate, isBlacklisted, reportsChanged,
  OFFER_STATUSES, TRANSITIONS, REPORT_STATUSES, MAX_OFFERS, MAX_REPORTS,
  fingerprintOf, ctcToBand, audit,
  get offers() { return db.offers; },
  get reports() { return db.reports; },
  get auditLog() { return db.audit; },
  get erased() { return db.erased; },
  /** Reset to seed data (tests). */
  _reset() { db = seed(); },
};
