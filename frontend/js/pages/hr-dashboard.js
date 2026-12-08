/**
 * @fileoverview HR portal: issue offers with risk pre-scan, pipeline table, revoke actions and Offer Gap scanner.
 * Classic script loaded after the shared modules (state, auth, ui, api …).
 */
'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  window.OfferVaultA11y.applyStoredPreferences();
  window.OfferVaultAuth.requireAuth('hr');
  window.OfferVaultUI.initPage();

  const user = window.OfferVaultState.get('currentUser');
  if (!user) return;

  // Load user info
  const nameEl = document.querySelector('[data-user-name]');
  const avatarEl = document.querySelector('[data-user-avatar]');
  if (nameEl) nameEl.textContent = user.name || user.email;
  if (avatarEl) avatarEl.textContent = (user.name || user.email || 'H')[0].toUpperCase();

  // Recruiter verification: unverified HR accounts cannot issue offers
  const issueForm = document.getElementById('issue-offer-form');
  const verified = !window.OfferVaultHR || window.OfferVaultHR.canIssue(user);
  if (window.OfferVaultHR) window.OfferVaultHR.mountHr(document.getElementById('hr-verify-status'), issueForm);
  document.getElementById('open-issue-modal-btn')?.addEventListener('click', () => {
    document.getElementById('issue-offer')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => document.getElementById('candidate-email')?.focus({ preventScroll: true }), 400);
  });
  if (!verified) {
    const openBtn = document.getElementById('open-issue-modal-btn');
    if (openBtn) { openBtn.disabled = true; openBtn.title = 'Available once your HR account is verified'; }
  }

  // Load offers
  const offers = await window.OfferVaultAPI.getOffers();
  const myOffers = (offers || []).filter(o => o.hrId === user.id);

  document.getElementById('stat-issued').textContent = myOffers.length;
  document.getElementById('stat-accepted').textContent = myOffers.filter(o => ['accepted','joined'].includes(o.status)).length;
  document.getElementById('stat-pending').textContent = myOffers.filter(o => ['pending','submitted','offered'].includes(o.status)).length;
  document.getElementById('stat-revoked').textContent = myOffers.filter(o => o.status === 'revoked').length;

  const tbody = document.getElementById('offers-tbody');
  const emptyEl = document.getElementById('offers-empty');

  if (myOffers.length === 0) {
    emptyEl.hidden = false;
  } else {
    myOffers.forEach(offer => {
      const tr = document.createElement('tr');
      const statusClass = window.OfferVaultUI.statusBadgeClass(offer.status);
      const flags = window.OfferVaultVerification.naiteiDiffScan(offer);

      const cells = [
        { code: offer.orn || 'Pending' },
        { text: offer.candidateName || (window.OfferVaultState.get('users') || []).find(u => u.id === offer.candidateId)?.name || offer.candidateEmail || offer.candidateId || '—' },
        { text: offer.role },
        { text: window.OfferVaultVerification.salaryBandLabel(offer) },
        { text: offer.joiningDate ? new Date(offer.joiningDate).toLocaleDateString() : '—' },
        { badge: offer.status, cls: statusClass },
        { text: flags.length > 0 ? `⚠️ ${flags.length}` : '✅' },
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
        } else {
          td.textContent = cell.text;
        }
        tr.appendChild(td);
      });

      const actionTd = document.createElement('td');
      const revokeBtn = document.createElement('button');
      revokeBtn.className = 'btn btn-danger btn--xs';
      revokeBtn.textContent = 'Revoke';
      revokeBtn.setAttribute('aria-label', `Revoke offer for ${offer.candidateName || offer.candidateId}`);
      revokeBtn.addEventListener('click', async () => {
        if (!confirm('Revoke this offer? This cannot be undone.')) return;
        await window.OfferVaultAPI.updateOfferStatus(offer.id, 'revoked');
        window.OfferVaultUI.toast('Offer revoked.', 'warning');
        revokeBtn.disabled = true;
        revokeBtn.textContent = 'Revoked';
      });
      actionTd.appendChild(revokeBtn);
      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    });
  }

  // Issue offer form
  issueForm?.addEventListener('submit', e => {
    e.preventDefault();
    if (!verified) { window.OfferVaultUI.toast('Your HR account must be verified before you can issue offers.', 'warning'); return; }
    const submitBtn = e.target.querySelector('button[type="submit"]');
    window.OfferVaultUI.withBusy(submitBtn, async () => {
    const candidateEmail = document.getElementById('candidate-email').value.trim();
    const candidateName = document.getElementById('candidate-name').value.trim();
    const role = document.getElementById('role-title').value.trim();
    const department = document.getElementById('department').value.trim();
    const ctcLpa = parseFloat(document.getElementById('ctc-lpa').value);
    const joiningDate = document.getElementById('joining-date').value;
    const probationMonths = parseInt(document.getElementById('probation-months').value) || 6;
    const workLocation = document.getElementById('work-location').value.trim();
    const notes = document.getElementById('offer-notes').value.trim();
    const hasJoiningBonus = document.getElementById('has-joining-bonus').checked;
    const hasVariablePay = document.getElementById('has-variable-pay').checked;

    if (!candidateEmail || !candidateName || !role || !ctcLpa || !joiningDate) {
      window.OfferVaultUI.toast('Please fill all required fields.', 'error');
      return;
    }

    const orn = window.OfferVaultVerification.generateOrn(user.companyName || user.company || 'DEMO');
    const offerData = {
      orn, candidateEmail, candidateName, role, department, ctcLpa,
      joiningDate, probationMonths, workLocation, notes, hasJoiningBonus, hasVariablePay,
      hrId: user.id,
      companyId: user.companyId || ((window.OfferVaultState.get('users') || []).find(u => u.role === 'company' && u.company === user.company) || {}).id,
      companyName: user.companyName || user.company || 'Demo Corp',
      status: 'offered', issuedAt: new Date().toISOString()
    };

    const created = await window.OfferVaultAPI.createOffer(offerData);
    if (!created || !created.success) {
      window.OfferVaultUI.toast((created && created.error) || 'Could not issue the offer.', 'error');
      return;
    }
    window.OfferVaultUI.toast(`Offer issued! ORN: ${created.offer.orn || orn}`, 'success');
    e.target.reset();
    setTimeout(() => location.reload(), 700);
    }, 'Issuing…');
  });

  // Pre-scan
  document.getElementById('pre-scan-btn')?.addEventListener('click', () => {
    const ctcLpa = parseFloat(document.getElementById('ctc-lpa').value) || 0;
    const probation = parseInt(document.getElementById('probation-months').value) || 0;
    const hasJoining = document.getElementById('has-joining-bonus').checked;
    const hasVariable = document.getElementById('has-variable-pay').checked;
    const mockOffer = { ctcHeadline: ctcLpa, probationMonths: probation, hasJoiningBonus: hasJoining, hasVariablePay: hasVariable, officeLocation: (document.getElementById('work-location')?.value || '').trim() };
    const flags = window.OfferVaultVerification.naiteiDiffScan(mockOffer);
    const preview = document.getElementById('naitei-preview');
    preview.hidden = false;
    preview.innerHTML = '';
    if (flags.length === 0) {
      const p = document.createElement('p');
      p.textContent = '✅ No risk flags detected.';
      p.style.color = 'var(--success)';
      preview.appendChild(p);
    } else {
      flags.forEach(flag => {
        const div = document.createElement('div');
        div.className = 'naitei-flag naitei-flag--warning';
        const title = document.createElement('strong');
        title.textContent = flag.code;
        const desc = document.createElement('p');
        desc.textContent = flag.description;
        div.appendChild(title);
        div.appendChild(desc);
        preview.appendChild(div);
      });
    }
  });

  // Offer Gap scanner
  document.getElementById('run-naitei-btn')?.addEventListener('click', () => {
    const text = document.getElementById('naitei-text').value.trim();
    if (!text) { window.OfferVaultUI.toast('Please paste some text first.', 'error'); return; }
    const mockOffer = window.OfferVaultVerification.parseOfferText(text);
    const flags = window.OfferVaultVerification.naiteiDiffScan(mockOffer);
    const results = document.getElementById('naitei-results');
    results.innerHTML = '';
    if (flags.length === 0) {
      const p = document.createElement('p');
      p.textContent = '✅ No risk flags detected in the provided text.';
      results.appendChild(p);
    } else {
      const h4 = document.createElement('h4');
      h4.textContent = `Found ${flags.length} flag${flags.length > 1 ? 's' : ''}:`;
      results.appendChild(h4);
      flags.forEach(flag => {
        const div = document.createElement('div');
        div.className = 'naitei-flag naitei-flag--warning';
        const title = document.createElement('strong');
        title.textContent = flag.code;
        const desc = document.createElement('p');
        desc.textContent = flag.description;
        div.appendChild(title);
        div.appendChild(desc);
        results.appendChild(div);
      });
    }
  });

  // Offer search
  document.getElementById('offer-search')?.addEventListener('input', e => {
    const q = e.target.value.toLowerCase();
    document.querySelectorAll('#offers-tbody tr').forEach(row => {
      row.hidden = !row.textContent.toLowerCase().includes(q);
    });
  });

  // Settings
  const settingsPanel = document.getElementById('settings-panel');
  document.getElementById('settings-open-btn')?.addEventListener('click', () => { settingsPanel.hidden = false; });
  document.getElementById('settings-close')?.addEventListener('click', () => { settingsPanel.hidden = true; });
  window.OfferVaultA11y.wireSettingsPanel();
  window.OfferVaultA11y.wireResetButton();
  document.getElementById('logout-btn')?.addEventListener('click', () => window.OfferVaultAuth.logout());

  /* ── Automatic mode: risk flags update live, no button needed ─── */
  const form = document.getElementById('issue-offer-form');
  window.OfferVaultUI.autoRun(form, () => {
    if (document.getElementById('ctc-lpa').value) document.getElementById('pre-scan-btn').click();
  }, 400);
  window.OfferVaultUI.autoRun(document.getElementById('naitei-text'), text => {
    if (text.trim().length >= 30) document.getElementById('run-naitei-btn').click();
    else if (!text.trim()) document.getElementById('naitei-results').textContent = '';
  }, 600);
});
