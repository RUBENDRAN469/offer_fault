/**
 * @fileoverview Offers API — RBAC-protected CRUD with ORN generation, SHA-256
 * duplicate detection, lifecycle state machine and consent-gated compensation.
 *   GET    /api/offers                 list (scoped by role)
 *   GET    /api/offers/:orn            single offer
 *   POST   /api/offers                 issue (hr, company)
 *   PATCH  /api/offers/:orn            status transition
 *   PATCH  /api/offers/:orn/consent    candidate grants/withdraws exact-CTC sharing
 * @module backend/api/offers
 */

'use strict';

const crypto = require('crypto');
const { validateOrn, validateOfferPayload, sanitizeText } = require('../utils/validation');
const S = require('../utils/security');
const store = require('../utils/store');
const recruiters = require('../utils/recruiters');

/**
 * ORN format: ORN-{YEAR}-{COMP4}-{RAND4}-{RAND4} (modelled on India's GST IRN).
 * @param {string} companyName
 * @returns {string}
 */
function generateOrn(companyName) {
  const comp4 = String(companyName).toUpperCase().replace(/[^A-Z0-9]/g, '').padEnd(4, 'X').slice(0, 4);
  const r = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  return `ORN-${new Date().getFullYear()}-${comp4}-${r()}-${r()}`;
}

/** Shape an offer for the requesting user (selective disclosure). */
function view(offer, user) {
  const canSeeExact = user.role === 'admin'
    || ((user.role === 'hr' || user.role === 'company') && offer.issuedBy === user.email)
    || (user.role === 'company' && offer.companyName === user.companyName);
  const { ctc, ...rest } = offer;
  const out = { ...rest, ctcBand: store.ctcToBand(ctc) };
  if (canSeeExact) out.ctc = ctc;
  return out;
}

async function handler(req, res) {
  if (!S.applyBaseSecurity(req, res, 'GET, POST, PATCH')) return undefined;
  const { user, viaCookie } = S.authenticate(req);
  if (!user) return S.send(res, 401, { error: 'Authentication required' });
  if (!S.csrfOk(req, viaCookie)) return S.send(res, 403, { error: 'CSRF check failed' });
  if (!S.rateLimit(req, res, 'offers', 60, 60 * 1000)) return S.send(res, 429, { error: 'Too many requests' });

  const parts = (req.url || '').split('?')[0].split('/').filter(Boolean); // api, offers, :orn, consent
  const orn = parts[2] ? decodeURIComponent(parts[2]) : null;
  const sub = parts[3] || null;

  let body = {};
  if (req.method === 'POST' || req.method === 'PATCH') {
    const parsed = S.readJsonBody(req);
    if (!parsed.ok) return S.send(res, 400, { error: parsed.error });
    body = parsed.body;
  }

  if (req.method === 'GET' && !orn) return listOffers(res, user);
  if (req.method === 'GET' && orn) return getOffer(res, user, orn);
  if (req.method === 'POST' && !orn) return createOffer(res, user, body);
  if (req.method === 'PATCH' && orn && sub === 'consent') return updateConsent(res, user, orn, body);
  if (req.method === 'PATCH' && orn && (!sub || sub === 'status')) return updateStatus(res, user, orn, body);
  return S.send(res, 405, { error: 'Method not allowed' });
}

/** Fields returned by the list endpoint — full detail (lifecycle, notes) only via GET /:orn. */
const SUMMARY_FIELDS = ['orn', 'companyName', 'candidateEmail', 'roleTitle', 'status', 'joiningDate', 'issuedAt', 'fingerprint', 'ctcBand', 'ctc'];

/**
 * Trim an offer view to the summary fields a table needs.
 * @param {Object} o - Role-shaped offer view
 * @returns {Object}
 */
function summary(o) {
  const out = {};
  SUMMARY_FIELDS.forEach(k => { if (o[k] !== undefined) out[k] = o[k]; });
  out.consentShared = Boolean(o.consent && o.consent.shareExactCtc);
  return out;
}

/**
 * List offers scoped to the caller (index lookups, summary payload).
 * @param {Object} res @param {{email:string, role:string}} user
 */
function listOffers(res, user) {
  let offers;
  if (user.role === 'candidate') offers = store.offersFor('candidate', user.email);
  else if (user.role === 'hr') offers = store.offersFor('issuer', user.email);
  else offers = [...store.offers.values()];
  return S.send(res, 200, { offers: offers.map(o => summary(view(o, user))), total: offers.length });
}

function findOffer(res, orn) {
  const v = validateOrn(orn);
  if (!v.valid) { S.send(res, 400, { error: v.error }); return null; }
  const offer = store.offers.get(v.value);
  if (!offer) { S.send(res, 404, { error: 'Offer not found' }); return null; }
  return offer;
}

function canAccess(user, offer) {
  if (user.role === 'admin' || user.role === 'company') return true;
  if (user.role === 'candidate') return offer.candidateEmail === user.email;
  if (user.role === 'hr') return offer.issuedBy === user.email;
  return false;
}

function getOffer(res, user, orn) {
  const offer = findOffer(res, orn);
  if (!offer) return undefined;
  if (!canAccess(user, offer)) return S.send(res, 403, { error: 'Access denied' });
  return S.send(res, 200, { offer: view(offer, user) });
}

function createOffer(res, user, body) {
  if (!['hr', 'company'].includes(user.role)) return S.send(res, 403, { error: 'Only HR or company users may issue offers' });
  if (!recruiters.canIssue(user)) return S.send(res, 403, { error: 'Your HR account is not verified yet. Your company or an OfferVault admin must approve it before you can issue offers.', code: 'HR_NOT_VERIFIED' });
  if (store.offers.size >= store.MAX_OFFERS) return S.send(res, 503, { error: 'Offer registry is at capacity' });

  const validation = validateOfferPayload(body);
  if (!validation.valid) return S.send(res, 400, { errors: validation.errors });
  const v = validation.sanitized;

  const probation = body.probationMonths === undefined ? 6 : v.probationMonths;
  const joiningBonus = body.joiningBonus === undefined ? null : Number(body.joiningBonus);
  if (joiningBonus !== null && (!Number.isFinite(joiningBonus) || joiningBonus < 0 || joiningBonus > v.ctc)) {
    return S.send(res, 400, { errors: ['joiningBonus: must be between 0 and the CTC'] });
  }

  const fingerprint = store.fingerprintOf(v);
  const duplicate = store.findByFingerprint(fingerprint);
  if (duplicate) {
    store.audit(user.email, 'DUPLICATE_BLOCKED', duplicate.orn);
    return S.send(res, 409, { error: 'Duplicate offer detected', existingOrn: duplicate.orn, fingerprint });
  }

  if (store.isBlacklisted(v.companyName)) return S.send(res, 403, { error: 'This company is on the fraud blacklist and cannot issue offers' });

  const now = new Date().toISOString();
  const offer = {
    orn: generateOrn(v.companyName),
    fingerprint,
    companyName: v.companyName,
    candidateEmail: v.candidateEmail,
    roleTitle: v.roleTitle,
    ctc: v.ctc,
    joiningDate: v.joiningDate || null,
    probationMonths: probation,
    joiningBonus,
    officeLocation: body.officeLocation ? (sanitizeText(body.officeLocation, 200).value || null) : null,
    notes: v.notes || null,
    status: 'offered',
    issuedBy: user.email,
    issuedAt: now,
    consent: { shareExactCtc: false, updatedAt: null },
    lifecycle: [{ event: 'offered', at: now, actor: user.email }],
  };
  store.addOffer(offer);
  store.audit(user.email, 'OFFER_ISSUED', offer.orn);
  return S.send(res, 201, { offer: view(offer, user), orn: offer.orn, fingerprint });
}

function updateStatus(res, user, orn, body) {
  const offer = findOffer(res, orn);
  if (!offer) return undefined;
  if (!canAccess(user, offer)) return S.send(res, 403, { error: 'Access denied' });

  const status = typeof body.status === 'string' ? body.status.trim().toLowerCase() : '';
  if (!store.OFFER_STATUSES.includes(status)) {
    return S.send(res, 400, { error: `status must be one of: ${store.OFFER_STATUSES.join(', ')}` });
  }
  if (user.role !== 'admin') {
    const allowed = ((store.TRANSITIONS[user.role] || {})[offer.status]) || [];
    if (!allowed.includes(status)) {
      return S.send(res, 422, { error: `Transition from ${offer.status} to ${status} is not permitted for role ${user.role}` });
    }
  }
  offer.status = status;
  offer.lifecycle.push({ event: status, at: new Date().toISOString(), actor: user.email });
  store.audit(user.email, `STATUS_${status.toUpperCase()}`, offer.orn);
  return S.send(res, 200, { offer: view(offer, user), status });
}

function updateConsent(res, user, orn, body) {
  const offer = findOffer(res, orn);
  if (!offer) return undefined;
  if (user.role !== 'candidate' || offer.candidateEmail !== user.email) {
    return S.send(res, 403, { error: 'Only the candidate can change consent for this offer' });
  }
  if (typeof body.shareExactCtc !== 'boolean') return S.send(res, 400, { error: 'shareExactCtc must be true or false' });
  offer.consent = { shareExactCtc: body.shareExactCtc, updatedAt: new Date().toISOString() };
  store.audit(user.email, body.shareExactCtc ? 'CONSENT_GRANTED' : 'CONSENT_WITHDRAWN', offer.orn);
  return S.send(res, 200, { orn: offer.orn, consent: offer.consent });
}

module.exports = S.safeHandler(handler);
module.exports.generateOrn = generateOrn;
