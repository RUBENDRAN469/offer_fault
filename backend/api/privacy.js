/**
 * @fileoverview Data-principal rights (DPDP Act 2023 §11–13, ISO/IEC 27701 aligned) + audit + health.
 *   GET    /api/privacy/export   download all data held about me (JSON)
 *   DELETE /api/privacy/erase    erase my personal data (offers are pseudonymised, not destroyed,
 *                                so the public ORN registry keeps its integrity)
 *   GET    /api/privacy/audit    tamper-evident audit chain (admin)
 *   GET    /api/health           liveness for load / uptime checks
 * @module backend/api/privacy
 */

'use strict';

const crypto = require('crypto');
const S = require('../utils/security');
const store = require('../utils/store');

async function handler(req, res) {
  if (!S.applyBaseSecurity(req, res, 'GET, DELETE')) return undefined;
  const path = (req.url || '').split('?')[0];

  if (path.endsWith('/health')) {
    return S.send(res, 200, { status: 'ok', offers: store.offers.size, time: new Date().toISOString() });
  }

  const { user, viaCookie } = S.authenticate(req);
  if (!user) return S.send(res, 401, { error: 'Authentication required' });
  if (!S.rateLimit(req, res, 'privacy', 20, 60 * 1000)) return S.send(res, 429, { error: 'Too many requests' });

  if (req.method === 'GET' && path.endsWith('/export')) {
    const mine = [...new Set([...store.offersFor('candidate', user.email), ...store.offersFor('issuer', user.email)])];
    const reports = store.reports.filter(r => r.reportedBy === user.email);
    store.audit(user.email, 'DATA_EXPORTED', user.email);
    return S.send(res, 200, { exportedAt: new Date().toISOString(), user, offers: mine, fraudReports: reports, legalBasis: 'DPDP Act 2023 §11 — right to access' });
  }

  if (req.method === 'DELETE' && path.endsWith('/erase')) {
    if (viaCookie) {
      if (!S.csrfOk({ method: 'DELETE', headers: { ...req.headers, 'content-type': 'application/json' } }, true)) return S.send(res, 403, { error: 'CSRF check failed' });
    }
    if (user.role === 'admin') return S.send(res, 403, { error: 'Admin accounts are erased by a second admin' });
    const alias = `erased-${crypto.createHash('sha256').update(user.email).digest('hex').slice(0, 12)}@redacted.invalid`;
    const count = store.reassignCandidate(user.email, alias);
    store.reports.forEach(r => { if (r.reportedBy === user.email) r.reportedBy = alias; });
    store.erased.add(user.email);
    store.audit(alias, 'DATA_ERASED', `${count} offers pseudonymised`);
    res.setHeader('Set-Cookie', `${S.COOKIE_NAME}=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0`);
    return S.send(res, 200, { erased: true, offersPseudonymised: count, legalBasis: 'DPDP Act 2023 §12 — right to erasure' });
  }

  if (req.method === 'GET' && path.endsWith('/audit')) {
    if (user.role !== 'admin') return S.send(res, 403, { error: 'Admin only' });
    return S.send(res, 200, { entries: store.auditLog.slice(-200), total: store.auditLog.length });
  }
  return S.send(res, 405, { error: 'Method not allowed' });
}

module.exports = S.safeHandler(handler);
