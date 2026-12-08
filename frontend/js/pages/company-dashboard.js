/**
 * @fileoverview Company portal: offer pipeline with lifecycle filters, SHA-256 fingerprints and audit log.
 * Classic script loaded after the shared modules (state, auth, ui, api …).
 */
'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  window.OfferVaultA11y.applyStoredPreferences();
  window.OfferVaultAuth.requireAuth('company');
  window.OfferVaultUI.initPage();

  const user = window.OfferVaultState.get('currentUser');
  if (!user) return;

  const nameEl = document.querySelector('[data-user-name]');
  const avatarEl = document.querySelector('[data-user-avatar]');
  if (nameEl) nameEl.textContent = user.companyName || user.name || user.email;
  if (avatarEl) avatarEl.textContent = (user.companyName || user.name || 'C')[0].toUpperCase();
  const badge = document.getElementById('company-badge');
  if (badge) badge.textContent = user.companyName || 'Company';
  const subtitle = document.getElementById('company-subtitle');
  if (subtitle) subtitle.textContent = `Manage offer pipeline for ${user.companyName || 'your company'}.`;

  const offers = await window.OfferVaultAPI.getOffers();
  const myOffers = (offers || []).filter(o => o.companyId === user.id || o.companyId === user.companyId);

  const uniqueCandidates = new Set(myOffers.map(o => o.candidateId || o.candidateEmail));
  document.getElementById('stat-candidates').textContent = uniqueCandidates.size;
  document.getElementById('stat-joined').textContent = myOffers.filter(o => o.status === 'joined').length;
  document.getElementById('stat-prejoin').textContent = myOffers.filter(o => o.status === 'pre-joining' || o.status === 'accepted').length;
  document.getElementById('stat-revoked').textContent = myOffers.filter(o => o.status === 'revoked').length;

  let currentFilter = 'all';
  const tbody = document.getElementById('pipeline-tbody');
  const pipelineEmpty = document.getElementById('pipeline-empty');

  function renderPipeline(filter) {
    tbody.innerHTML = '';
    /** Pipeline tab → the stored statuses it groups. */
    const STATUS_GROUPS = { offered: ['offered', 'pending', 'submitted'], 'pre-joining': ['pre-joining', 'pre_joining', 'delayed'] };
    const filtered = filter === 'all' ? myOffers : myOffers.filter(o => (STATUS_GROUPS[filter] || [filter]).includes(o.status));
    pipelineEmpty.hidden = filtered.length > 0;

    filtered.forEach(async offer => {
      const tr = document.createElement('tr');
      const statusClass = window.OfferVaultUI.statusBadgeClass(offer.status);
      const fingerprint = offer.fingerprint || (offer.orn ? await window.OfferVaultVerification.generateFingerprint(JSON.stringify(offer)).then(f => f.substring(0,12) + '…') : '—');

      const cells = [
        { code: offer.orn || 'Pending' },
        { text: offer.candidateName || (window.OfferVaultState.get('users') || []).find(u => u.id === offer.candidateId)?.name || offer.candidateEmail || offer.candidateId || '—' },
        { text: offer.role },
        { badge: offer.status, cls: statusClass },
        { text: offer.joiningDate ? new Date(offer.joiningDate).toLocaleDateString() : '—' },
        { mono: fingerprint },
      ];

      cells.forEach(cell => {
        const td = document.createElement('td');
        if (cell.code) {
          const code = document.createElement('code');
          code.className = 'orn-badge';
          code.textContent = cell.code;
          td.appendChild(code);
        } else if (cell.badge) {
          const span = document.createElement('span');
          span.className = `badge badge-${cell.cls}`;
          span.textContent = cell.badge;
          td.appendChild(span);
        } else if (cell.mono) {
          const code = document.createElement('code');
          code.style.fontSize = '0.75rem';
          code.textContent = cell.mono;
          td.appendChild(code);
        } else {
          td.textContent = cell.text;
        }
        tr.appendChild(td);
      });

      const actionTd = document.createElement('td');
      const viewBtn = document.createElement('button');
      viewBtn.className = 'btn btn-ghost btn--xs';
      viewBtn.textContent = 'Details';
      viewBtn.addEventListener('click', () => window.OfferVaultUI.toast(`ORN: ${offer.orn || 'pending'} | CTC band: ${window.OfferVaultVerification.salaryBandLabel(offer)}`, 'info'));
      actionTd.appendChild(viewBtn);
      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    });
  }

  renderPipeline('all');

  document.querySelectorAll('.pipeline-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.pipeline-tab').forEach(t => { t.classList.remove('pipeline-tab--active'); t.setAttribute('aria-selected','false'); });
      tab.classList.add('pipeline-tab--active');
      tab.setAttribute('aria-selected','true');
      currentFilter = tab.dataset.filter;
      renderPipeline(currentFilter);
    });
  });

  // Audit log
  const auditLogs = window.OfferVaultState.get('auditLog') || [];
  const allUsers = window.OfferVaultState.get('users') || [];
  const companyLogs = auditLogs.filter(l => l.companyId === user.id || l.companyId === user.companyId || !l.companyId);
  const auditTbody = document.getElementById('audit-tbody');
  const auditEmpty = document.getElementById('audit-empty');
  auditEmpty.hidden = companyLogs.length > 0;

  companyLogs.slice(0, 50).forEach(log => {
    const tr = document.createElement('tr');
    [
      new Date(log.timestamp).toLocaleString(),
      log.action || log.event,
      (allUsers.find(u => u.id === log.userId) || {}).email || log.actor || log.userId || '—',
      log.resource || log.target || '—',
      log.orn || log.detail || '—'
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

document.addEventListener('DOMContentLoaded', () => window.OfferVaultHR && window.OfferVaultState.get('currentUser') && window.OfferVaultHR.mountCompany(document.getElementById('hr-team-list'), document.getElementById('hr-team-count')));
