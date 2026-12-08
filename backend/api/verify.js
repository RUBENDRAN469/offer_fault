/**
 * @fileoverview Public verification API (no login).
 *   GET  /api/verify?orn=...            ORN lookup → verification status
 *   GET  /api/verify?fingerprint=<hex>  SHA-256 lookup (duplicate / tamper check)
 *   POST /api/verify/naitei             fake-offer risk scan (Offer Gap model)
 * Verification statuses: VERIFIED, REVOKED, EXPIRED, BLACKLISTED_ISSUER, NOT_FOUND, INVALID.
 * Compensation is returned as a band; the exact CTC only if the candidate consented.
 * @module backend/api/verify
 */

'use strict';

const { validateOrn } = require('../utils/validation');
const S = require('../utils/security');
const store = require('../utils/store');

const LABELS = {
  LOW_FIXED_RATIO: 'Low fixed-to-variable pay ratio',
  LONG_PROBATION: 'Extended probation period',
  JOINING_BONUS_CLAWBACK: 'Potential joining bonus clawback risk',
  HIDDEN_OFFICE_CLAUSE: 'Office location not specified',
  VARIABLE_DISCREPANCY: 'Variable component exceeds disclosure',
  UPFRONT_FEE: 'Asks the candidate to pay money',
};

/**
 * Fake-offer risk scan (named naiteiDiffScan for backwards compatibility).
 * @param {Object} offer
 * @returns {Array<{flag:string,label:string,description:string}>}
 */
function naiteiDiffScan(offer) {
  const flags = [];
  const ctc = Number(offer.ctc) || 0;
  const fixedCtc = Number(offer.fixedCtc) || ctc;
  const variableCtc = ctc - fixedCtc;
  if (ctc > 0 && fixedCtc / ctc < 0.6) flags.push({ flag: 'LOW_FIXED_RATIO', label: LABELS.LOW_FIXED_RATIO, description: `Fixed component is ${Math.round((fixedCtc / ctc) * 100)}% of total CTC — below the 60% threshold.` });
  if (Number(offer.probationMonths) > 6) flags.push({ flag: 'LONG_PROBATION', label: LABELS.LONG_PROBATION, description: `Probation period of ${Number(offer.probationMonths)} months exceeds the standard 6-month maximum.` });
  if (offer.joiningBonus && Number(offer.joiningBonus) > 0) flags.push({ flag: 'JOINING_BONUS_CLAWBACK', label: LABELS.JOINING_BONUS_CLAWBACK, description: 'Joining bonus present — verify clawback terms if employment ends early.' });
  if (!offer.officeLocation || String(offer.officeLocation).trim() === '') flags.push({ flag: 'HIDDEN_OFFICE_CLAUSE', label: LABELS.HIDDEN_OFFICE_CLAUSE, description: 'Work location not specified — mandatory office or relocation should be explicit.' });
  if (variableCtc > 0 && ctc > 0 && variableCtc / ctc > 0.4) flags.push({ flag: 'VARIABLE_DISCREPANCY', label: LABELS.VARIABLE_DISCREPANCY, description: `Variable component (${Math.round((variableCtc / ctc) * 100)}%) exceeds the 40% cap.` });
  if (offer.asksForFee === true || (Number(offer.feeAmount) || 0) > 0) flags.push({ flag: 'UPFRONT_FEE', label: LABELS.UPFRONT_FEE, description: 'Genuine employers never charge a deposit, training or processing fee.' });
  return flags;
}

function publicRecord(o) {
  let status = 'VERIFIED';
  if (store.isBlacklisted(o.companyName)) status = 'BLACKLISTED_ISSUER';
  else if (o.status === 'revoked') status = 'REVOKED';
  else if (o.status === 'expired') status = 'EXPIRED';
  const rec = {
    orn: o.orn, companyName: o.companyName, roleTitle: o.roleTitle, offerStatus: o.status,
    issuedAt: o.issuedAt, joiningDate: o.joiningDate, fingerprint: o.fingerprint,
    ctcBand: store.ctcToBand(o.ctc), verificationStatus: status,
  };
  if (o.consent && o.consent.shareExactCtc) rec.ctc = o.ctc;
  return rec;
}

async function handler(req, res) {
  if (!S.applyBaseSecurity(req, res, 'GET, POST')) return undefined;
  if (!S.rateLimit(req, res, 'verify', 120, 60 * 1000)) return S.send(res, 429, { error: 'Too many requests' });
  const url = req.url || '';
  const params = new URLSearchParams(url.split('?')[1] || '');

  if (req.method === 'GET' && params.has('orn')) {
    const v = validateOrn(String(params.get('orn')));
    if (!v.valid) return S.send(res, 400, { verified: false, verificationStatus: 'INVALID', error: v.error });
    const o = store.offers.get(v.value);
    if (!o) return S.send(res, 404, { verified: false, verificationStatus: 'NOT_FOUND', error: 'ORN not found in registry' });
    const rec = publicRecord(o);
    return S.send(res, 200, { verified: rec.verificationStatus === 'VERIFIED', offer: rec });
  }
  if (req.method === 'GET' && params.has('fingerprint')) {
    const fp = String(params.get('fingerprint'));
    if (!/^[0-9a-f]{64}$/i.test(fp)) return S.send(res, 400, { verified: false, verificationStatus: 'INVALID', error: 'Invalid fingerprint — expected 64-char hex SHA-256' });
    const o = store.findByFingerprint(fp.toLowerCase());
    if (!o) return S.send(res, 404, { verified: false, verificationStatus: 'NOT_FOUND', error: 'No offer matches this fingerprint' });
    const rec = publicRecord(o);
    return S.send(res, 200, { verified: rec.verificationStatus === 'VERIFIED', orn: o.orn, offer: rec });
  }
  if (req.method === 'POST' && (url.includes('/offer-gap') || url.includes('/naitei'))) {
    if (!S.csrfOk(req, false)) return S.send(res, 415, { error: 'Content-Type must be application/json' });
    const parsed = S.readJsonBody(req);
    if (!parsed.ok) return S.send(res, 400, { error: parsed.error });
    const ctc = Number(parsed.body.ctc);
    if (!Number.isFinite(ctc) || ctc <= 0 || ctc > 100000000) return S.send(res, 400, { error: 'ctc must be a positive number up to ₹10 crore' });
    const flags = naiteiDiffScan(parsed.body);
    const riskLevel = flags.length === 0 ? 'LOW' : flags.length <= 2 ? 'MEDIUM' : 'HIGH';
    return S.send(res, 200, { flags, riskLevel, scannedAt: new Date().toISOString() });
  }
  return S.send(res, 400, { error: 'Provide ?orn=... or ?fingerprint=... or POST /offer-gap' });
}

module.exports = S.safeHandler(handler);
module.exports.naiteiDiffScan = naiteiDiffScan;
module.exports.offerGapScan = naiteiDiffScan;
