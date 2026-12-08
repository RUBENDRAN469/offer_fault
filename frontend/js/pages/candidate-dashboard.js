/**
 * @fileoverview Candidate portal: offers with salary bands, offer details, consent requests and fraud reports.
 * Classic script loaded after the shared modules (state, auth, ui, api …).
 */
'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  window.OfferVaultA11y.applyStoredPreferences();
  window.OfferVaultAuth.requireAuth('candidate');
  window.OfferVaultUI.initPage();

  const user = window.OfferVaultState.get('currentUser');
  if (!user) return;

  // Load offers
  const offers = await window.OfferVaultAPI.getOffers();
  const myOffers = (offers || []).filter(o => o.candidateId === user.id);

  // Update stats
  document.getElementById('stat-total').textContent = myOffers.length;
  document.getElementById('stat-verified').textContent = myOffers.filter(o => o.status === 'verified' || o.status === 'accepted' || o.verificationStatus === 'verified').length;
  document.getElementById('stat-pending').textContent = myOffers.filter(o => o.status === 'pending' || o.status === 'submitted').length;

  // Load consent requests
  const consentRequests = window.OfferVaultState.get('consentRequests') || [];
  const myConsent = consentRequests.filter(r => r.candidateId === user.id && r.status === 'pending');
  document.getElementById('stat-consent').textContent = myConsent.length;
  document.getElementById('consent-badge').textContent = myConsent.length;

  const badge = document.getElementById('consent-count-badge');
  window.OfferVaultUI.setText(badge, myConsent.length + ' pending');


  const offerModal = document.getElementById('offer-modal');
  function showOfferDetails(offer, flags) {
    const body = document.getElementById('offer-modal-body');
    body.innerHTML = '';
    const rows = [
      ['ORN', offer.orn || 'Pending'],
      ['Company', offer.companyName || '—'],
      ['Role', offer.role || '—'],
      ['Salary band', window.OfferVaultVerification.salaryBandLabel(offer)],
      ['Status', offer.status || '—'],
      ['Joining date', offer.joiningDate ? new Date(offer.joiningDate).toLocaleDateString() : '—'],
      ['Probation', offer.probationMonths ? offer.probationMonths + ' months' : '—'],
      ['Location', offer.location || offer.workLocation || '—'],
      ['SHA-256 fingerprint', offer.fingerprint || '—'],
    ];
    const dl = document.createElement('dl');
    dl.style.cssText = 'display:grid;grid-template-columns:150px 1fr;gap:.6rem 1rem;margin:0;';
    rows.forEach(([k, v]) => {
      const dt = document.createElement('dt'); dt.textContent = k; dt.style.opacity = '.7';
      const dd = document.createElement('dd'); dd.textContent = v; dd.style.cssText = 'margin:0;word-break:break-all;';
      dl.appendChild(dt); dl.appendChild(dd);
    });
    body.appendChild(dl);
    const h = document.createElement('h3');
    h.textContent = flags.length ? 'Risk flags (' + flags.length + ')' : 'Risk flags';
    h.style.marginTop = '1.25rem';
    body.appendChild(h);
    if (!flags.length) {
      const p = document.createElement('p'); p.textContent = '✅ No risk flags detected.'; body.appendChild(p);
    }
    flags.forEach(f => {
      const d = document.createElement('div');
      d.style.cssText = 'padding:.6rem .8rem;margin-top:.5rem;border-radius:10px;background:rgba(251,191,36,.1);border:1px solid rgba(251,191,36,.3);';
      const t = document.createElement('strong'); t.textContent = f.title || f.code;
      const x = document.createElement('p'); x.textContent = f.description; x.style.margin = '.25rem 0 0';
      d.appendChild(t); d.appendChild(x); body.appendChild(d);
    });
    window.OfferVaultUI.openModal(offerModal);
  }
  document.getElementById('offer-modal-close')?.addEventListener('click', () => window.OfferVaultUI.closeModal(offerModal));
  offerModal?.querySelector('.modal__backdrop')?.addEventListener('click', () => window.OfferVaultUI.closeModal(offerModal));

  // Render offers table
  document.getElementById('offers-loading').hidden = true;
  const container = document.getElementById('offers-container');
  const tbody = document.getElementById('offers-tbody');
  const empty = document.getElementById('offers-empty');

  if (myOffers.length === 0) {
    empty.hidden = false;
  } else {
    container.hidden = false;
    myOffers.forEach(offer => {
      const tr = document.createElement('tr');
      const statusClass = window.OfferVaultUI.statusBadgeClass(offer.status);
      const flags = window.OfferVaultVerification.naiteiDiffScan(offer);
      const flagText = flags.length > 0 ? `⚠️ ${flags.length} flag${flags.length > 1 ? 's' : ''}` : '✅ Clear';

      // Build cells safely using textContent
      const cells = [
        { text: offer.orn || 'Pending', cls: 'orn-badge' },
        { text: offer.companyName },
        { text: offer.role },
        { text: window.OfferVaultVerification.salaryBandLabel(offer) },
        { text: offer.status, badge: statusClass },
        { text: flagText },
      ];

      cells.forEach(cell => {
        const td = document.createElement('td');
        if (cell.badge) {
          const span = document.createElement('span');
          span.className = `badge badge-${cell.badge}`;
          span.textContent = cell.text;
          td.appendChild(span);
        } else if (cell.cls) {
          const code = document.createElement('code');
          code.className = cell.cls;
          code.textContent = cell.text;
          td.appendChild(code);
        } else {
          td.textContent = cell.text;
        }
        tr.appendChild(td);
      });

      // Actions
      const actionTd = document.createElement('td');
      const viewBtn = document.createElement('button');
      viewBtn.className = 'btn btn-ghost btn--xs';
      viewBtn.textContent = 'View';
      viewBtn.addEventListener('click', () => showOfferDetails(offer, flags));
      actionTd.appendChild(viewBtn);
      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    });
  }

  // Render consent requests
  const consentList = document.getElementById('consent-list');
  const consentEmpty = document.getElementById('consent-empty');
  if (myConsent.length === 0) {
    consentEmpty.hidden = false;
  } else {
    myConsent.forEach(req => {
      window.OfferVaultConsent.renderConsentFields(consentList, req.requestedFields, (decisions) => {
        window.OfferVaultConsent.respondToConsent(req.id, decisions);
        window.OfferVaultUI.toast('Consent response saved.', 'success');
      });
    });
  }

  // Render lifecycle
  const lifecycleContainer = document.getElementById('lifecycle-container');
  const logs = window.OfferVaultState.get('lifecycleLogs') || [];
  const myLogs = logs.filter(l => myOffers.some(o => o.id === l.offerId));

  if (myLogs.length === 0) {
    const p = document.createElement('p');
    p.className = 'empty-state';
    p.textContent = 'No lifecycle events yet.';
    lifecycleContainer.appendChild(p);
  } else {
    const timeline = document.createElement('div');
    timeline.className = 'timeline';
    myLogs.slice().reverse().forEach(log => {
      const item = document.createElement('div');
      item.className = 'timeline__item';
      const dot = document.createElement('div');
      dot.className = 'timeline__dot';
      dot.setAttribute('aria-hidden', 'true');
      const content = document.createElement('div');
      content.className = 'timeline__content';
      const title = document.createElement('strong');
      title.textContent = log.event;
      const time = document.createElement('time');
      time.textContent = new Date(log.timestamp).toLocaleString();
      time.setAttribute('datetime', log.timestamp);
      content.appendChild(title);
      content.appendChild(document.createElement('br'));
      content.appendChild(time);
      if (log.note) {
        const note = document.createElement('p');
        note.textContent = log.note;
        content.appendChild(note);
      }
      item.appendChild(dot);
      item.appendChild(content);
      timeline.appendChild(item);
    });
    lifecycleContainer.appendChild(timeline);
  }

  // Report fraud modal
  const fraudModal = document.getElementById('fraud-modal');
  document.getElementById('report-fraud-btn')?.addEventListener('click', () => {
    window.OfferVaultUI.openModal(fraudModal);
  });
  document.querySelectorAll('.modal__close, .modal__close-btn').forEach(btn => {
    btn.addEventListener('click', () => window.OfferVaultUI.closeModal(fraudModal));
  });
  fraudModal.querySelector('.modal__backdrop')?.addEventListener('click', () => {
    window.OfferVaultUI.closeModal(fraudModal);
  });

  document.getElementById('fraud-form')?.addEventListener('submit', e => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    window.OfferVaultUI.withBusy(submitBtn, async () => {
    const company = document.getElementById('fraud-company').value.trim();
    const orn = document.getElementById('fraud-orn').value.trim();
    const desc = document.getElementById('fraud-desc').value.trim();
    const evidence = document.getElementById('fraud-evidence').value.trim();
    const file = document.getElementById('fraud-file').files[0];
    if (!company || !desc) { window.OfferVaultUI.toast('Please fill required fields.', 'error'); return; }
    if (evidence.length < 20) { window.OfferVaultUI.toast('Please describe your evidence (at least 20 characters).', 'error'); return; }
    if (orn && !/^ORN-\d{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(orn)) { window.OfferVaultUI.toast('ORN format looks wrong (ORN-YYYY-XXXX-XXXX-XXXX).', 'error'); return; }
    let evidenceFileHash = null, evidenceFileName = null;
    if (file) {
      const fileErr = await window.OfferVaultAppeals.validateFile(file);
      if (fileErr) { window.OfferVaultUI.toast(fileErr, 'error'); return; }
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      evidenceFileHash = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
      evidenceFileName = file.name.slice(0, 120);
    }
    const sent = await window.OfferVaultAPI.submitFraudReport({ company, reportedCompany: company, orn: orn.toUpperCase(), description: desc, evidence, evidenceFileHash, evidenceFileName, reporterId: user.id });
    if (!sent || !sent.success) { window.OfferVaultUI.toast((sent && sent.error) || 'Could not submit the report.', 'error'); return; }
    window.OfferVaultUI.closeModal(fraudModal);
    window.OfferVaultUI.toast('Fraud report submitted. Thank you.', 'success');
    e.target.reset();
    }, 'Submitting…');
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
  document.getElementById('settings-open-btn')?.addEventListener('click', () => {
    settingsPanel.hidden = false;
    settingsPanel.querySelector('.settings-panel__close')?.focus();
  });
  document.getElementById('settings-close')?.addEventListener('click', () => {
    settingsPanel.hidden = true;
  });
  window.OfferVaultA11y.wireSettingsPanel();
  window.OfferVaultA11y.wireResetButton();

  // Logout
  document.getElementById('logout-btn')?.addEventListener('click', () => {
    window.OfferVaultAuth.logout();
  });
});
