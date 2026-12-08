/**
 * @fileoverview Privacy & Data page: tabs, DPDP consent toggles, cookie preferences, data export and erasure.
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

  // Cookie banner
  const cookieConsent = localStorage.getItem('ov_cookie_consent');
  if (!cookieConsent) {
    document.getElementById('cookie-banner').hidden = false;
  }
  document.getElementById('cookie-accept')?.addEventListener('click', () => {
    localStorage.setItem('ov_cookie_consent', 'necessary_only');
    document.getElementById('cookie-banner').hidden = true;
    window.OfferVaultUI.toast('Cookie preferences saved.', 'success');
  });
  document.getElementById('cookie-decline')?.addEventListener('click', () => {
    localStorage.setItem('ov_cookie_consent', 'declined');
    document.getElementById('cookie-banner').hidden = true;
  });
  document.getElementById('reset-cookie-btn')?.addEventListener('click', () => {
    localStorage.removeItem('ov_cookie_consent');
    document.getElementById('cookie-banner').hidden = false;
    window.OfferVaultUI.toast('Cookie consent reset. Banner will reappear.', 'info');
  });

  // Tab switching
  const tabBtns = document.querySelectorAll('.tab-btn[role="tab"]');
  const tabPanels = document.querySelectorAll('.tab-panel[role="tabpanel"]');
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); b.setAttribute('tabindex', '-1'); });
      tabPanels.forEach(p => { p.classList.remove('active'); p.hidden = true; });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      btn.removeAttribute('tabindex');
      const panel = document.getElementById(`tab-${btn.dataset.tab}`);
      if (panel) { panel.classList.add('active'); panel.hidden = false; }
    });
    btn.addEventListener('keydown', e => {
      const idx = Array.from(tabBtns).indexOf(btn);
      if (e.key === 'ArrowRight') { e.preventDefault(); tabBtns[(idx + 1) % tabBtns.length]?.click(); tabBtns[(idx + 1) % tabBtns.length]?.focus(); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); tabBtns[(idx - 1 + tabBtns.length) % tabBtns.length]?.click(); tabBtns[(idx - 1 + tabBtns.length) % tabBtns.length]?.focus(); }
    });
  });

  // Deep links: privacy.html#tab-cookies (or #cookies) opens that tab
  const openTab = name => {
    const btn = document.querySelector(`.tab-btn[data-tab="${CSS.escape(name)}"]`);
    if (!btn) return;
    btn.click();
    document.getElementById(`tab-${name}`)?.scrollIntoView({ block: 'start' });
  };
  const fromHash = () => { const h = decodeURIComponent(location.hash.slice(1)).replace(/^tab-/, ''); if (h) openTab(h); };
  fromHash();
  window.addEventListener('hashchange', fromHash);
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-open-tab]');
    if (a) { e.preventDefault(); history.replaceState(null, '', `#tab-${a.dataset.openTab}`); openTab(a.dataset.openTab); }
  });

  // Consent fields (DPDP Consent selective disclosure)
  const consentContainer = document.getElementById('consent-fields-container');
  if (consentContainer && window.OfferVaultConsent) {
    const fields = window.OfferVaultConsent.DISCLOSABLE_FIELDS || [];
    const currentConsent = window.OfferVaultState.get('userConsent') || {};
    const togglesWrapper = document.createElement('div');
    togglesWrapper.className = 'consent-toggles';
    fields.forEach(f => {
      const label = document.createElement('label');
      label.className = 'consent-toggle';
      const name = document.createElement('span');
      name.textContent = f.label;
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = currentConsent[f.key] !== false;
      input.dataset.field = f.key;
      const track = document.createElement('span');
      track.className = 'toggle-track';
      track.setAttribute('aria-hidden', 'true');
      label.appendChild(name);
      label.appendChild(input);
      label.appendChild(track);
      togglesWrapper.appendChild(label);
      input.addEventListener('change', () => {
        const consent = window.OfferVaultState.get('userConsent') || {};
        consent[f.key] = input.checked;
        window.OfferVaultState.set('userConsent', consent);
        window.OfferVaultUI.toast(`${f.label} sharing ${input.checked ? 'enabled' : 'disabled'}.`, 'success');
      });
    });
    consentContainer.appendChild(togglesWrapper);
  } else {
    const p = document.createElement('p');
    p.textContent = 'Log in as a candidate to manage your selective disclosure consent settings.';
    p.className = 'section-desc';
    consentContainer?.appendChild(p);
  }

  // Save communication preferences
  document.getElementById('save-prefs-btn')?.addEventListener('click', () => {
    const prefs = {
      system: document.getElementById('notif-system')?.checked,
      digest: document.getElementById('notif-digest')?.checked,
      product: document.getElementById('notif-product')?.checked,
    };
    localStorage.setItem('ov_comm_prefs', JSON.stringify(prefs));
    window.OfferVaultUI.toast('Communication preferences saved.', 'success');
  });

  // Load saved communication preferences
  const savedPrefs = localStorage.getItem('ov_comm_prefs');
  if (savedPrefs) {
    try {
      const prefs = JSON.parse(savedPrefs);
      if (document.getElementById('notif-system')) document.getElementById('notif-system').checked = prefs.system ?? true;
      if (document.getElementById('notif-digest')) document.getElementById('notif-digest').checked = prefs.digest ?? false;
      if (document.getElementById('notif-product')) document.getElementById('notif-product').checked = prefs.product ?? false;
    } catch { /* corrupt saved preferences: keep the defaults */ }
  }

  // Data rights actions
  document.getElementById('export-btn')?.addEventListener('click', () => {
    if (!user) { window.OfferVaultUI.toast('Please log in to export your data.', 'error'); return; }
    const exportData = {
      profile: { email: user.email, role: user.role, name: user.name },
      offers: (window.OfferVaultState.get('offers') || []).filter(o => o.candidateEmail === user.email),
      consentSettings: window.OfferVaultState.get('userConsent') || {},
      exportedAt: new Date().toISOString(),
      notice: 'This export is provided under India DPDP Act 2023 (right to access and correct your data).',
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `offervault-data-export-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    window.OfferVaultUI.toast('Data export downloaded.', 'success');
  });

  document.getElementById('right-access-btn')?.addEventListener('click', () => {
    if (!user) { window.OfferVaultUI.toast('Please log in first.', 'error'); return; }
    const resultEl = document.getElementById('rights-action-result');
    const div = document.createElement('div');
    div.className = 'verification-result verification-result--info';
    const p = document.createElement('p');
    p.textContent = `Access request submitted for ${user.email}. In a production environment, you would receive a full data report within 30 days per DPDP Act 2023 §11.`;
    div.appendChild(p);
    resultEl.innerHTML = '';
    resultEl.appendChild(div);
  });

  document.getElementById('right-erasure-btn')?.addEventListener('click', () => {
    if (!user) { window.OfferVaultUI.toast('Please log in first.', 'error'); return; }
    if (confirm('This will permanently delete your account and all associated data. Continue?')) {
      window.OfferVaultUI.toast('Erasure request submitted. Account will be deleted within 30 days per DPDP Act 2023 §12.', 'success');
    }
  });

  document.getElementById('right-restrict-btn')?.addEventListener('click', () => {
    if (!user) { window.OfferVaultUI.toast('Please log in first.', 'error'); return; }
    window.OfferVaultUI.toast('Processing restriction request submitted. We will halt non-essential processing within 72 hours.', 'info');
  });

  document.getElementById('object-btn')?.addEventListener('click', () => {
    if (!user) { window.OfferVaultUI.toast('Please log in first.', 'error'); return; }
    window.OfferVaultUI.toast('Objection noted. Our Data Protection Officer will review within 30 days.', 'info');
  });

  // My Data tab
  const myDataContainer = document.getElementById('my-data-container');
  if (myDataContainer) {
    if (user) {
      const dl = document.createElement('dl');
      dl.className = 'verify-details';
      const fields = [
        ['Name', user.name],
        ['Email', user.email],
        ['Role', user.role],
        ['Company', user.companyName || '—'],
        ['Account Created', 'Demo account'],
        ['Data Location', 'Browser localStorage (demo mode)'],
        ['Encryption', 'Argon2id (password) + SHA-256 (fingerprints)'],
      ];
      fields.forEach(([k, v]) => {
        const dt = document.createElement('dt');
        dt.textContent = k;
        const dd = document.createElement('dd');
        dd.textContent = v;
        dl.appendChild(dt);
        dl.appendChild(dd);
      });
      myDataContainer.appendChild(dl);
    } else {
      const p = document.createElement('p');
      p.className = 'section-desc';
      p.textContent = 'Log in to view your personal data summary.';
      myDataContainer.appendChild(p);
      const a = document.createElement('a');
      a.href = 'login.html';
      a.className = 'btn btn-primary';
      a.style.marginTop = '1rem';
      a.textContent = 'Login';
      myDataContainer.appendChild(a);
    }
  }

  document.getElementById('unsubscribe-btn')?.addEventListener('click', () => {
    const prefs = { system: false, digest: false, product: false };
    localStorage.setItem('ov_comm_prefs', JSON.stringify(prefs));
    ['notif-system','notif-digest','notif-product'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    });
    window.OfferVaultUI.toast('Unsubscribed from all communications.', 'success');
  });

  document.getElementById('delete-account-btn')?.addEventListener('click', () => {
    if (!user) { window.OfferVaultUI.toast('Please log in first.', 'error'); return; }
    if (confirm('Delete your account permanently? This cannot be undone.')) {
      const St = window.OfferVaultState;
      const alias = 'erased-' + Date.now().toString(36) + '@redacted.invalid';
      St.set('users', (St.get('users') || []).filter(u => u.id !== user.id && u.email !== user.email));
      St.set('offers', (St.get('offers') || []).map(o => (o.candidateId === user.id || o.candidateEmail === user.email)
        ? { ...o, candidateId: null, candidateEmail: alias, candidateName: 'Erased (DPDP §12)', notes: null } : o));
      St.set('consentRequests', (St.get('consentRequests') || []).filter(c => c.candidateId !== user.id));
      const log = St.get('auditLog') || [];
      log.unshift({ id: 'al-' + Date.now(), action: 'DATA_ERASED', actor: alias, detail: 'Account erased; offers pseudonymised to keep ORN registry intact', timestamp: new Date().toISOString() });
      St.set('auditLog', log);
      St.set('currentUser', null);
      window.OfferVaultUI.toast('Your account and personal data were erased. Offers are pseudonymised so ORNs stay verifiable.', 'success');
      setTimeout(() => { window.location.href = '../index.html'; }, 2000);
    }
  });
});
