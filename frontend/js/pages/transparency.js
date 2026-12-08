/**
 * @fileoverview Transparency dashboard: anonymised offer, risk-flag, salary-band and fraud statistics.
 * Classic script loaded after the shared modules (state, auth, ui, api …).
 */
'use strict';

document.addEventListener('DOMContentLoaded', () => {
  window.OfferVaultA11y.applyStoredPreferences();
  window.OfferVaultUI.initPage();

  const user = window.OfferVaultState.get('currentUser');
  if (user) {
    const loginBtn = document.getElementById('nav-login');
    if (loginBtn) { loginBtn.textContent = 'Dashboard'; loginBtn.href = `../${user.role}/dashboard.html`; }
  }

  const offers = window.OfferVaultState.get('offers') || [];
  const users = window.OfferVaultState.get('users') || [];
  const fraudReports = window.OfferVaultState.get('fraudReports') || [];
  const blacklist = window.OfferVaultState.get('blacklist') || [];

  // System stats
  const stats = [
    { label: 'Total Offers', value: offers.length, icon: '📋' },
    { label: 'Verified Offers', value: offers.filter(o => o.fingerprint).length, icon: '✅' },
    { label: 'Companies', value: new Set(offers.map(o => o.companyName)).size, icon: '🏢' },
    { label: 'Candidates', value: users.filter(u => u.role === 'candidate').length, icon: '👤' },
    { label: 'Fraud Reports', value: fraudReports.length, icon: '⚠️' },
    { label: 'Blacklisted', value: blacklist.length, icon: '🚫' },
  ];

  const sysGrid = document.getElementById('sys-stats-grid');
  sysGrid.innerHTML = '';
  stats.forEach(s => {
    const card = document.createElement('div');
    card.className = 'stat-card';
    card.setAttribute('role', 'listitem');
    const iconEl = document.createElement('div');
    iconEl.className = 'stat-card__icon';
    iconEl.setAttribute('aria-hidden', 'true');
    iconEl.textContent = s.icon;
    const val = document.createElement('div');
    val.className = 'stat-card__value';
    val.textContent = s.value;
    const lbl = document.createElement('div');
    lbl.className = 'stat-card__label';
    lbl.textContent = s.label;
    card.appendChild(iconEl);
    card.appendChild(val);
    card.appendChild(lbl);
    sysGrid.appendChild(card);
  });

  // Status distribution chart
  const statusCounts = {};
  offers.forEach(o => { statusCounts[o.status] = (statusCounts[o.status] || 0) + 1; });
  renderBarChart('status-chart', statusCounts, {
    'offered': { label: 'Offered', color: 'var(--trust-blue)' },
    'accepted': { label: 'Accepted', color: 'var(--success)' },
    'pre-joining': { label: 'Pre-Joining', color: 'var(--warning)' },
    'joined': { label: 'Joined', color: 'var(--gold)' },
    'revoked': { label: 'Revoked', color: 'var(--danger)' },
    'delayed': { label: 'Delayed', color: 'var(--text-secondary)' },
  });

  // Offer Gap flag frequency (simulated from demo data)
  const naiteiCounts = {
    'LONG_PROBATION': 4,
    'JOINING_BONUS_CLAWBACK': 3,
    'VARIABLE_DISCREPANCY': 5,
    'HIDDEN_OFFICE_CLAUSE': 2,
    'LOW_FIXED_RATIO': 6,
  };
  renderBarChart('naitei-chart', naiteiCounts, {
    'LONG_PROBATION': { label: 'Long Probation', color: 'var(--warning)' },
    'JOINING_BONUS_CLAWBACK': { label: 'Bonus Clawback', color: 'var(--danger)' },
    'VARIABLE_DISCREPANCY': { label: 'Variable Pay Gap', color: 'var(--trust-blue)' },
    'HIDDEN_OFFICE_CLAUSE': { label: 'Hidden Office', color: 'var(--gold)' },
    'LOW_FIXED_RATIO': { label: 'Low Fixed Ratio', color: 'var(--text-secondary)' },
  });

  // CTC band distribution
  const ctcBands = { '3–6 LPA': 0, '6–10 LPA': 0, '10–15 LPA': 0, '15–25 LPA': 0, '25+ LPA': 0 };
  offers.forEach(o => {
    const ctc = o.ctcLpa || 0;
    if (ctc < 6) ctcBands['3–6 LPA']++;
    else if (ctc < 10) ctcBands['6–10 LPA']++;
    else if (ctc < 15) ctcBands['10–15 LPA']++;
    else if (ctc < 25) ctcBands['15–25 LPA']++;
    else ctcBands['25+ LPA']++;
  });
  // Pad with demo data if sparse
  if (Object.values(ctcBands).every(v => v === 0)) {
    Object.assign(ctcBands, { '3–6 LPA': 2, '6–10 LPA': 5, '10–15 LPA': 4, '15–25 LPA': 2, '25+ LPA': 1 });
  }
  const ctcConfig = {};
  Object.keys(ctcBands).forEach((k, i) => {
    const colors = ['var(--trust-blue)','var(--success)','var(--gold)','var(--warning)','var(--danger)'];
    ctcConfig[k] = { label: k, color: colors[i] };
  });
  renderBarChart('ctc-chart', ctcBands, ctcConfig);

  // Fraud stats
  const fraudGrid = document.getElementById('fraud-stats-grid');
  const fStats = [
    { label: 'Total Reports', value: fraudReports.length, icon: '📊' },
    { label: 'Confirmed Fraud', value: fraudReports.filter(r => r.status === 'confirmed').length, icon: '✅' },
    { label: 'Under Review', value: fraudReports.filter(r => r.status === 'pending').length, icon: '🔎' },
    { label: 'Blacklisted', value: blacklist.length, icon: '🚫' },
  ];
  fStats.forEach(s => {
    const card = document.createElement('div');
    card.className = 'stat-card';
    card.setAttribute('role', 'listitem');
    const iconEl = document.createElement('div');
    iconEl.className = 'stat-card__icon';
    iconEl.setAttribute('aria-hidden', 'true');
    iconEl.textContent = s.icon;
    const val = document.createElement('div');
    val.className = 'stat-card__value';
    val.textContent = s.value;
    const lbl = document.createElement('div');
    lbl.className = 'stat-card__label';
    lbl.textContent = s.label;
    card.appendChild(iconEl);
    card.appendChild(val);
    card.appendChild(lbl);
    fraudGrid.appendChild(card);
  });

  // Recent registrations table
  const tbody = document.getElementById('recent-reg-tbody');
  tbody.innerHTML = '';
  const recent = [...offers].reverse().slice(0, 10);
  if (recent.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 6;
    td.className = 'table-empty';
    td.textContent = 'No offers registered yet.';
    tr.appendChild(td);
    tbody.appendChild(tr);
  } else {
    recent.forEach(o => {
      const tr = document.createElement('tr');
      const fields = [
        o.orn,
        o.companyName,
        o.role,
        window.OfferVaultVerification.salaryBandLabel(o),
        o.status,
        o.issuedAt ? new Date(o.issuedAt).toLocaleDateString() : 'Demo',
      ];
      fields.forEach((val, i) => {
        const td = document.createElement('td');
        if (i === 0) {
          const code = document.createElement('code');
          code.style.fontSize = '0.8em';
          code.textContent = val;
          td.appendChild(code);
        } else if (i === 4) {
          const badge = document.createElement('span');
          badge.className = `badge badge-${val === 'revoked' ? 'danger' : val === 'joined' ? 'success' : val === 'accepted' ? 'info' : 'secondary'}`;
          badge.textContent = val;
          td.appendChild(badge);
        } else {
          td.textContent = val || '—';
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }

  /**
   * Renders a horizontal bar chart into a container element.
   * @param {string} containerId - The id of the chart container
   * @param {Object} data - Key→count object
   * @param {Object} config - Key→{label, color} config
   */
  function renderBarChart(containerId, data, config) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = '';
    const max = Math.max(...Object.values(data), 1);
    Object.entries(data).forEach(([key, count]) => {
      const cfg = config[key] || { label: key, color: 'var(--trust-blue)' };
      const row = document.createElement('div');
      row.className = 'bar-chart__row';
      const lbl = document.createElement('div');
      lbl.className = 'bar-chart__label';
      lbl.textContent = cfg.label;
      const track = document.createElement('div');
      track.className = 'bar-chart__track';
      const bar = document.createElement('div');
      bar.className = 'bar-chart__bar';
      bar.style.width = `${(count / max) * 100}%`;
      bar.style.background = cfg.color;
      bar.setAttribute('role', 'meter');
      bar.setAttribute('aria-valuenow', count);
      bar.setAttribute('aria-valuemin', 0);
      bar.setAttribute('aria-valuemax', max);
      bar.setAttribute('aria-label', `${cfg.label}: ${count}`);
      const countEl = document.createElement('span');
      countEl.className = 'bar-chart__count';
      countEl.textContent = count;
      track.appendChild(bar);
      row.appendChild(lbl);
      row.appendChild(track);
      row.appendChild(countEl);
      el.appendChild(row);
    });
  }
});
