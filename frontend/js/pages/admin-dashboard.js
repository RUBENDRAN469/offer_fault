/**
 * @fileoverview Admin portal: user management, fraud review queue, appeals queue and system audit log.
 * Classic script loaded after the shared modules (state, auth, ui, api …).
 */
'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  window.OfferVaultA11y.applyStoredPreferences();
  window.OfferVaultAuth.requireAuth('admin');
  window.OfferVaultUI.initPage();

  const user = window.OfferVaultState.get('currentUser');
  if (!user) return;

  const nameEl = document.querySelector('[data-user-name]');
  if (nameEl) nameEl.textContent = user.name || user.email;

  // Load all state
  const users = window.OfferVaultState.get('users') || [];
  const offers = window.OfferVaultState.get('offers') || [];
  const fraudReports = window.OfferVaultState.get('fraudReports') || [];
  const blacklist = window.OfferVaultState.get('blacklist') || [];
  const auditLogs = window.OfferVaultState.get('auditLog') || [];

  // Stats
  document.getElementById('stat-users').textContent = users.length;
  document.getElementById('stat-offers').textContent = offers.length;
  document.getElementById('stat-fraud').textContent = fraudReports.length;
  document.getElementById('stat-blacklist').textContent = blacklist.length;
  const fraudBadge = document.getElementById('fraud-badge');
  if (fraudBadge) fraudBadge.textContent = fraudReports.filter(r => r.status === 'pending').length;
  const fraudCount = document.getElementById('fraud-count');
  if (fraudCount) fraudCount.textContent = fraudReports.filter(r => r.status === 'pending').length + ' pending';

  // Users table
  const usersTbody = document.getElementById('users-tbody');
  users.forEach(u => {
    const tr = document.createElement('tr');
    const roleClass = { candidate:'candidate', hr:'hr', company:'company', admin:'admin' }[u.role] || 'default';
    [
      u.name || '—',
      u.email,
      null, // badge
      u.companyName || '—',
      u.createdAt ? new Date(u.createdAt).toLocaleDateString() : 'Demo',
    ].forEach((text, i) => {
      const td = document.createElement('td');
      if (i === 2) {
        const span = document.createElement('span');
        span.className = `badge badge-${roleClass}`;
        span.textContent = u.role;
        td.appendChild(span);
      } else {
        td.textContent = text;
      }
      tr.appendChild(td);
    });

    const actionTd = document.createElement('td');
    const suspendBtn = document.createElement('button');
    suspendBtn.className = 'btn btn-outline btn--xs';
    suspendBtn.textContent = u.suspended ? 'Unsuspend' : 'Suspend';
    suspendBtn.setAttribute('aria-label', `${u.suspended ? 'Unsuspend' : 'Suspend'} ${u.email}`);
    suspendBtn.addEventListener('click', () => {
      const updatedUsers = users.map(uu => uu.id === u.id ? { ...uu, suspended: !uu.suspended } : uu);
      window.OfferVaultState.set('users', updatedUsers);
      window.OfferVaultUI.toast(`User ${u.email} ${u.suspended ? 'unsuspended' : 'suspended'}.`, 'warning');
      suspendBtn.textContent = u.suspended ? 'Suspend' : 'Unsuspend';
      u.suspended = !u.suspended;
    });
    actionTd.appendChild(suspendBtn);
    tr.appendChild(actionTd);
    usersTbody.appendChild(tr);
  });

  // Fraud reports
  const fraudList = document.getElementById('fraud-list');
  const fraudEmpty = document.getElementById('fraud-empty');
  fraudEmpty.hidden = fraudReports.length > 0;

  fraudReports.forEach(report => {
    const card = document.createElement('div');
    card.className = 'card card--bordered';
    card.style.marginBottom = '1rem';
    card.style.padding = '1rem';

    const header = document.createElement('div');
    header.className = 'card__header';
    const company = document.createElement('strong');
    company.textContent = report.company || report.companyName || (offers.find(o => o.id === report.offerId) || {}).companyName || 'Unknown Company';
    const statusBadge = document.createElement('span');
    statusBadge.className = `badge badge-${report.status === 'pending' ? 'warning' : report.status === 'confirmed' ? 'danger' : 'success'}`;
    statusBadge.textContent = report.status || 'pending';
    header.appendChild(company);
    header.appendChild(statusBadge);

    const body = document.createElement('div');
    body.className = 'card__body';
    const desc = document.createElement('p');
    desc.textContent = report.description || 'No description provided.';
    const orn = document.createElement('code');
    orn.textContent = report.orn || 'ORN not provided';
    body.appendChild(desc);
    if (report.evidence) { const ev = document.createElement('p'); ev.textContent = `Evidence: ${report.evidence}`; body.appendChild(ev); }
    if (report.evidenceFileHash) { const fh = document.createElement('p'); const c = document.createElement('code'); c.textContent = `${report.evidenceFileName || 'file'} · SHA-256 ${report.evidenceFileHash.slice(0, 16)}…`; fh.appendChild(c); body.appendChild(fh); }
    body.appendChild(orn);

    const actions = document.createElement('div');
    actions.className = 'card__actions';
    actions.style.marginTop = '0.75rem';
    actions.style.display = 'flex';
    actions.style.gap = '0.5rem';

    ['Confirm Fraud', 'Dismiss', 'Add to Blacklist'].forEach((label, i) => {
      const btn = document.createElement('button');
      btn.className = `btn btn--xs ${i === 0 ? 'btn-danger' : i === 1 ? 'btn-ghost' : 'btn-primary'}`;
      btn.textContent = label;
      btn.addEventListener('click', () => {
        if (i === 2) {
          const bl = window.OfferVaultState.get('blacklist') || [];
          bl.push({ companyName: company.textContent, reportCount: 1, orn: report.orn, reason: report.description, addedAt: new Date().toISOString(), addedBy: user.id });
          window.OfferVaultState.set('blacklist', bl.slice());
        }
        const updated = (window.OfferVaultState.get('fraudReports') || []).map(r => r.id === report.id ? { ...r, status: i === 1 ? 'dismissed' : 'confirmed' } : r);
        window.OfferVaultState.set('fraudReports', updated);
        window.OfferVaultUI.toast(`Report ${i === 1 ? 'dismissed' : 'confirmed'}${i === 2 ? ' and blacklisted' : ''}.`, i === 1 ? 'info' : 'warning');
        card.style.opacity = '0.5';
        actions.querySelectorAll('button').forEach(b => b.disabled = true);
      });
      actions.appendChild(btn);
    });

    card.appendChild(header);
    card.appendChild(body);
    card.appendChild(actions);
    fraudList.appendChild(card);
  });

  // Audit log
  const auditTbody = document.getElementById('audit-tbody');
  const auditEmpty = document.getElementById('audit-empty');
  auditEmpty.hidden = auditLogs.length > 0;

  auditLogs.slice(0, 100).forEach(log => {
    const tr = document.createElement('tr');
    [
      new Date(log.timestamp).toLocaleString(),
      log.action || log.event || '—',
      (users.find(u => u.id === log.userId) || {}).email || log.actor || log.userId || '—',
      log.detail || log.target || log.orn || log.note || '—'
    ].forEach(text => {
      const td = document.createElement('td');
      td.textContent = text;
      tr.appendChild(td);
    });
    auditTbody.appendChild(tr);
  });

  // Settings
  const settingsPanel = document.getElementById('settings-panel');
  document.getElementById('settings-open-btn')?.addEventListener('click', () => { settingsPanel.hidden = false; });
  document.getElementById('settings-close')?.addEventListener('click', () => { settingsPanel.hidden = true; });
  window.OfferVaultA11y.wireSettingsPanel();
  window.OfferVaultA11y.wireResetButton();
  document.getElementById('logout-btn')?.addEventListener('click', () => window.OfferVaultAuth.logout());
});
  

document.addEventListener("DOMContentLoaded",()=>window.OfferVaultAppeals.mountAdmin(document.getElementById("appeals-list"),document.getElementById("appeals-count")));

document.addEventListener('DOMContentLoaded', () => window.OfferVaultHR && window.OfferVaultHR.mountAdmin(document.getElementById('hrv-list'), document.getElementById('hrv-count')));
