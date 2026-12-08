/**
 * @fileoverview Fraud reports, public blacklist and appeals.
 *   GET   /api/fraud?q=            public blacklist (confirmed only, reporter identity hidden)
 *   POST  /api/fraud               submit evidence-backed report (candidate, hr)
 *   GET   /api/fraud/queue         admin review queue
 *   GET   /api/fraud/:id           report (admin or reporter)
 *   PATCH /api/fraud/:id           admin review: investigating | confirmed | dismissed | appeal_upheld | appeal_rejected
 *   POST  /api/fraud/:id/appeal    company / hr of the named company appeals a confirmed listing with evidence
 * @module backend/api/fraud
 */

'use strict';

const crypto = require('crypto');
const { validateFraudReportPayload, sanitizeText } = require('../utils/validation');
const S = require('../utils/security');
const store = require('../utils/store');

const MIN_EVIDENCE = 20;
const ADMIN_DECISIONS = ['investigating', 'confirmed', 'dismissed', 'appeal_upheld', 'appeal_rejected'];

async function handler(req, res) {
  if (!S.applyBaseSecurity(req, res, 'GET, POST, PATCH')) return undefined;
  const parts = (req.url || '').split('?')[0].split('/').filter(Boolean); // api, fraud, :id, appeal
  const id = parts[2] ? decodeURIComponent(parts[2]).toUpperCase() : null;
  const sub = parts[3] || null;

  if (req.method === 'GET' && !id) {
    if (!S.rateLimit(req, res, 'blacklist', 120, 60 * 1000)) return S.send(res, 429, { error: 'Too many requests' });
    return listBlacklist(req, res);
  }

  const { user, viaCookie } = S.authenticate(req);
  if (!user) return S.send(res, 401, { error: 'Authentication required' });
  if (!S.csrfOk(req, viaCookie)) return S.send(res, 403, { error: 'CSRF check failed' });
  if (!S.rateLimit(req, res, 'fraud', 20, 60 * 1000)) return S.send(res, 429, { error: 'Too many requests' });

  let body = {};
  if (req.method === 'POST' || req.method === 'PATCH') {
    const parsed = S.readJsonBody(req);
    if (!parsed.ok) return S.send(res, 400, { error: parsed.error });
    body = parsed.body;
  }

  if (req.method === 'GET' && id === 'QUEUE') return queue(res, user);
  if (req.method === 'POST' && !id) return submitReport(res, user, body);
  if (req.method === 'POST' && id && sub === 'appeal') return submitAppeal(res, user, id, body);
  if (req.method === 'GET' && id) return getReport(res, user, id);
  if (req.method === 'PATCH' && id) return review(res, user, id, body);
  return S.send(res, 405, { error: 'Method not allowed' });
}

function listBlacklist(req, res) {
  const params = new URLSearchParams((req.url || '').split('?')[1] || '');
  const q = String(params.get('q') || '').toLowerCase().trim().slice(0, 100);
  const byCompany = new Map();
  store.reports.filter(r => r.status === 'confirmed' || r.status === 'appeal_rejected' || r.status === 'appealed').forEach(r => {
    const key = r.reportedCompany.toLowerCase();
    const e = byCompany.get(key) || { company: r.reportedCompany, reportCount: 0, reasons: [], underAppeal: false, firstReportedAt: r.reportedAt };
    e.reportCount += 1;
    e.reasons.push(r.description);
    if (r.status === 'appealed') e.underAppeal = true;
    byCompany.set(key, e);
  });
  let results = [...byCompany.values()];
  if (q) results = results.filter(r => r.company.toLowerCase().includes(q));
  return S.send(res, 200, { results, total: results.length });
}

function submitReport(res, user, body) {
  if (!['candidate', 'hr'].includes(user.role)) return S.send(res, 403, { error: 'Only candidates and HR may submit fraud reports' });
  if (store.reports.length >= store.MAX_REPORTS) return S.send(res, 503, { error: 'Report queue is at capacity' });

  const validation = validateFraudReportPayload(body);
  const errors = validation.errors.slice();
  const ev = sanitizeText(body.evidence || '', 2000);
  if (!ev.valid || ev.value.length < MIN_EVIDENCE) errors.push(`evidence: describe your evidence (at least ${MIN_EVIDENCE} characters)`);
  if (errors.length) return S.send(res, 400, { errors });

  // Rate-limit duplicate reports from the same user against the same company
  const dup = store.reports.find(r => r.reportedBy === user.email && r.reportedCompany.toLowerCase() === validation.sanitized.reportedCompany.toLowerCase() && r.status === 'pending');
  if (dup) return S.send(res, 409, { error: 'You already have a pending report for this company', id: dup.id });

  const report = {
    id: `FR-${String(store.reports.length + 1).padStart(4, '0')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    reportedCompany: validation.sanitized.reportedCompany,
    orn: validation.sanitized.orn || null,
    description: validation.sanitized.description,
    evidence: ev.value,
    evidenceHash: crypto.createHash('sha256').update(ev.value).digest('hex'),
    reportedBy: user.email,
    reportedAt: new Date().toISOString(),
    status: 'pending',
    reviewNote: null,
    appeal: null,
  };
  store.reports.push(report);
  store.reportsChanged();
  store.audit(user.email, 'FRAUD_REPORTED', report.id);
  const { reportedBy: _hidden, ...pub } = report;
  return S.send(res, 201, { report: pub });
}

function queue(res, user) {
  if (user.role !== 'admin') return S.send(res, 403, { error: 'Admin only' });
  return S.send(res, 200, { reports: store.reports, total: store.reports.length });
}

function getReport(res, user, id) {
  const r = store.reports.find(x => x.id === id);
  if (!r) return S.send(res, 404, { error: 'Report not found' });
  if (user.role !== 'admin' && r.reportedBy !== user.email) return S.send(res, 403, { error: 'Access denied' });
  if (user.role === 'admin') return S.send(res, 200, { report: r });
  const { reportedBy: _h, ...pub } = r;
  return S.send(res, 200, { report: pub });
}

function review(res, user, id, body) {
  if (user.role !== 'admin') return S.send(res, 403, { error: 'Only admins may review fraud reports' });
  const r = store.reports.find(x => x.id === id);
  if (!r) return S.send(res, 404, { error: 'Report not found' });
  const status = typeof body.status === 'string' ? body.status : '';
  if (!ADMIN_DECISIONS.includes(status)) return S.send(res, 400, { error: `status must be one of: ${ADMIN_DECISIONS.join(', ')}` });
  if (status.startsWith('appeal_') && r.status !== 'appealed') return S.send(res, 422, { error: 'There is no open appeal on this report' });
  const note = sanitizeText(body.reviewNote || '', 2000);
  if (status !== 'investigating' && (!note.valid || note.value.length < 10)) {
    return S.send(res, 400, { error: 'A review note (at least 10 characters) is required for a decision' });
  }
  r.status = status === 'appeal_upheld' ? 'dismissed' : status === 'appeal_rejected' ? 'confirmed' : status;
  if (r.appeal && status.startsWith('appeal_')) r.appeal.outcome = status;
  r.reviewNote = note.valid ? note.value : r.reviewNote;
  r.reviewedBy = user.email;
  r.reviewedAt = new Date().toISOString();
  store.reportsChanged();
  store.audit(user.email, `FRAUD_${status.toUpperCase()}`, r.id);
  return S.send(res, 200, { report: r });
}

function submitAppeal(res, user, id, body) {
  if (!['company', 'hr'].includes(user.role)) return S.send(res, 403, { error: 'Only the listed company may appeal' });
  const r = store.reports.find(x => x.id === id);
  if (!r) return S.send(res, 404, { error: 'Report not found' });
  if (r.status !== 'confirmed') return S.send(res, 422, { error: 'Only confirmed listings can be appealed' });
  if (r.appeal) return S.send(res, 409, { error: 'An appeal has already been filed for this report' });
  const statement = sanitizeText(body.statement || '', 2000);
  const evidence = sanitizeText(body.evidence || '', 2000);
  if (!statement.valid || statement.value.length < 20) return S.send(res, 400, { error: 'statement must be at least 20 characters' });
  if (!evidence.valid || evidence.value.length < MIN_EVIDENCE) return S.send(res, 400, { error: `evidence must be at least ${MIN_EVIDENCE} characters` });
  r.appeal = {
    by: user.email, at: new Date().toISOString(), statement: statement.value,
    evidence: evidence.value, evidenceHash: crypto.createHash('sha256').update(evidence.value).digest('hex'), outcome: null,
  };
  r.status = 'appealed';
  store.reportsChanged();
  store.audit(user.email, 'APPEAL_FILED', r.id);
  return S.send(res, 201, { id: r.id, status: r.status, appeal: r.appeal });
}

module.exports = S.safeHandler(handler);
