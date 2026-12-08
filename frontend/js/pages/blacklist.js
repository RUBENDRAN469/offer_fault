/**
 * @fileoverview Public blacklist page: search, render, fraud-report form and appeal form mounting.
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

  let allBlacklist = window.OfferVaultState.get('blacklist') || [];

  /**
   * Renders the blacklist table with given entries.
   * @param {Array} entries - Blacklist entries to display
   */
  function renderBlacklist(entries) {
    const appeals = window.OfferVaultAppeals ? window.OfferVaultAppeals.list().map(a => a.id + a.status) : [];
    window.OfferVaultUI.renderIfChanged(document.getElementById('blacklist-tbody'), { entries, appeals }, () => drawBlacklist(entries));
  }

  /**
   * Draws the blacklist table rows (all user text via textContent).
   * @param {Array} entries - Blacklist entries to display
   */
  function drawBlacklist(entries) {
    const tbody = document.getElementById('blacklist-tbody');
    const countEl = document.getElementById('blacklist-count');
    tbody.innerHTML = '';
    countEl.textContent = `${entries.length} Entr${entries.length === 1 ? 'y' : 'ies'}`;

    if (entries.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.className = 'table-empty';
      td.textContent = 'No blacklisted companies found.';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    entries.forEach(entry => {
      const tr = document.createElement('tr');
      tr.style.borderLeft = '3px solid var(--danger)';

      const compTd = document.createElement('td');
      const compStrong = document.createElement('strong');
      compStrong.textContent = entry.companyName;
      compTd.appendChild(compStrong);

      const reasonTd = document.createElement('td');
      reasonTd.textContent = entry.reason || (Array.isArray(entry.reasons) ? entry.reasons.map(r => r.replace(/_/g, ' ').toLowerCase()).join(', ') : '') || 'Fraudulent offer letter';

      const reportsTd = document.createElement('td');
      const reportsEl = document.createElement('span');
      reportsEl.className = 'badge badge-danger';
      reportsEl.textContent = entry.reportCount || 1;
      reportsTd.appendChild(reportsEl);

      const dateTd = document.createElement('td');
      const when = entry.addedAt || entry.confirmedAt;
      dateTd.textContent = when ? new Date(when).toLocaleDateString() : 'Demo';

      const statusTd = document.createElement('td');
      const statusBadge = document.createElement('span');
      const appealed = window.OfferVaultAppeals && window.OfferVaultAppeals.isUnderAppeal(entry.companyName);
      statusBadge.className = appealed ? 'badge badge-warning' : 'badge badge-danger';
      statusBadge.textContent = appealed ? 'Under appeal' : 'Blacklisted';
      statusTd.appendChild(statusBadge);

      tr.appendChild(compTd);
      tr.appendChild(reasonTd);
      tr.appendChild(reportsTd);
      tr.appendChild(dateTd);
      tr.appendChild(statusTd);
      tbody.appendChild(tr);
    });
  }

  renderBlacklist(allBlacklist);
  window.OfferVaultAppeals?.mountForm(document.getElementById('appeal-form-container'));
  document.addEventListener('ov:appeals-changed', () => { allBlacklist = window.OfferVaultState.get('blacklist') || []; renderBlacklist(allBlacklist); });

  // If no demo blacklist entries, add some
  if (allBlacklist.length === 0) {
    const demoEntries = [
      { companyName: 'FakeHire Solutions Pvt Ltd', reason: 'Issued multiple fake offer letters with forged CTC', reportCount: 7, addedAt: new Date('2026-09-15').toISOString() },
      { companyName: 'GlobalRecruit Scam Co', reason: 'Collected joining fee from candidates before revoking offers', reportCount: 3, addedAt: new Date('2026-10-02').toISOString() },
    ];
    allBlacklist = demoEntries;
    window.OfferVaultState.set('blacklist', demoEntries);
    renderBlacklist(demoEntries);
  }

  // Search
  document.getElementById('search-btn')?.addEventListener('click', () => {
    const query = document.getElementById('blacklist-search').value.trim().toLowerCase();
    const resultEl = document.getElementById('search-result');
    if (!query) { renderBlacklist(allBlacklist); resultEl.innerHTML = ''; return; }

    const matches = allBlacklist.filter(e =>
      (e.companyName || '').toLowerCase().includes(query) ||
      (e.domain || '').toLowerCase().includes(query)
    );
    renderBlacklist(matches);

    resultEl.innerHTML = '';
    const info = document.createElement('p');
    info.style.marginTop = '0.5rem';
    info.style.color = matches.length ? 'var(--danger)' : 'var(--success)';
    info.textContent = matches.length
      ? `⚠️ "${query}" matches ${matches.length} blacklisted entr${matches.length === 1 ? 'y' : 'ies'}. Exercise caution.`
      : `✅ "${query}" is not in the blacklist. This does not guarantee legitimacy — always verify ORNs.`;
    resultEl.appendChild(info);
  });

  // Search filters as you type (Enter still works)
  window.OfferVaultUI.autoRun(document.getElementById('blacklist-search'), () => document.getElementById('search-btn')?.click(), 300);
  document.getElementById('blacklist-search')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('search-btn')?.click();
  });

  // Report form
  const container = document.getElementById('report-form-container');
  if (user && (user.role === 'candidate' || user.role === 'hr')) {
    container.innerHTML = `
      <form id="blacklist-report-form" novalidate>
        <div class="form-group">
          <label for="report-company" class="form-label">Company Name *</label>
          <input type="text" id="report-company" class="form-input" required placeholder="Exact company name">
        </div>
        <div class="form-group">
          <label for="report-orn" class="form-label">ORN (if known)</label>
          <input type="text" id="report-orn" class="form-input" placeholder="ORN-2026-XXXX-XXXX-XXXX">
        </div>
        <div class="form-group">
          <label for="report-reason" class="form-label">Description of Fraudulent Activity *</label>
          <textarea id="report-reason" class="form-textarea" rows="4" required placeholder="Describe the fraudulent activity in detail…"></textarea>
        </div>
        <button type="submit" class="btn btn-danger">Submit Fraud Report</button>
      </form>
    `;
    document.getElementById('blacklist-report-form')?.addEventListener('submit', e => {
      e.preventDefault();
      const company = document.getElementById('report-company').value.trim();
      const orn = document.getElementById('report-orn').value.trim();
      const reason = document.getElementById('report-reason').value.trim();
      if (!company || !reason) { window.OfferVaultUI.toast('Please fill in all required fields.', 'error'); return; }

      const reports = window.OfferVaultState.get('fraudReports') || [];
      const newReport = {
        id: `FR-${Date.now()}`,
        companyName: company,
        orn: orn || null,
        description: reason,
        reportedBy: user.email,
        status: 'pending',
        createdAt: new Date().toISOString(),
      };
      reports.push(newReport);
      window.OfferVaultState.set('fraudReports', reports);
      window.OfferVaultUI.toast('Fraud report submitted. Our team will review within 72 hours.', 'success');
      e.target.reset();
    });
  } else if (user) {
    const p = document.createElement('p');
    p.className = 'section-desc';
    p.textContent = 'Only candidate and HR accounts can submit fraud reports.';
    container.appendChild(p);
  } else {
    const div = document.createElement('div');
    div.style.textAlign = 'center';
    div.style.padding = '2rem';
    const p = document.createElement('p');
    p.textContent = 'You must be logged in as a candidate or HR to submit a fraud report.';
    const a = document.createElement('a');
    a.href = 'login.html';
    a.className = 'btn btn-primary';
    a.style.marginTop = '1rem';
    a.textContent = 'Login to Report';
    div.appendChild(p);
    div.appendChild(a);
    container.appendChild(div);
  }
});
