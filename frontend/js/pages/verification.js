/**
 * @fileoverview Public verification page: ORN lookup, file / text SHA-256 fingerprinting and risk scan.
 * Classic script loaded after the shared modules (state, auth, ui, api …).
 */
'use strict';

document.addEventListener('DOMContentLoaded', () => {
  window.OfferVaultHR?.mountPublic(document.getElementById('recruiter-email'), document.getElementById('recruiter-result'));
  window.OfferVaultA11y.applyStoredPreferences();
  window.OfferVaultUI.initPage();

  const user = window.OfferVaultState.get('currentUser');
  if (user) {
    const loginBtn = document.getElementById('nav-login');
    if (loginBtn) { loginBtn.textContent = 'Dashboard'; loginBtn.href = `../${user.role}/dashboard.html`; }
  }

  // ORN Lookup
  document.getElementById('orn-form')?.addEventListener('submit', e => {
    e.preventDefault();
    window.OfferVaultUI.withBusy(e.target.querySelector('button[type="submit"]'), async () => {
    const orn = document.getElementById('orn-input').value.trim().toUpperCase();
    const resultEl = document.getElementById('orn-result');
    resultEl.hidden = false;
    resultEl.innerHTML = '';

    const spinner = document.createElement('div');
    spinner.className = 'spinner';
    spinner.setAttribute('role', 'status');
    spinner.setAttribute('aria-label', 'Searching…');
    resultEl.appendChild(spinner);

    await new Promise(r => setTimeout(r, 600)); // UX pause

    const offers = window.OfferVaultState.get('offers') || [];
    const found = offers.find(o => o.orn === orn);
    resultEl.innerHTML = '';

    if (found) {
      const div = document.createElement('div');
      div.className = 'verification-result verification-result--success';
      const icon = document.createElement('div');
      icon.className = 'verify-icon verify-icon--success';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = '✓';
      const content = document.createElement('div');
      const title = document.createElement('h3');
      title.textContent = 'ORN Verified';
      const fields = [
        ['ORN', found.orn],
        ['Company', found.companyName],
        ['Role', found.role],
        ['CTC Band', window.OfferVaultVerification.salaryBandLabel(found)],
        ['Status', found.status],
        ['Issued At', found.issuedAt ? new Date(found.issuedAt).toLocaleDateString() : 'Demo'],
        ['Issued by', window.OfferVaultHR ? window.OfferVaultHR.issuerLine(found) : '—'],
      ];
      content.appendChild(title);
      const dl = document.createElement('dl');
      dl.className = 'verify-details';
      fields.forEach(([k, v]) => {
        const dt = document.createElement('dt');
        dt.textContent = k;
        const dd = document.createElement('dd');
        dd.textContent = v || '—';
        dl.appendChild(dt);
        dl.appendChild(dd);
      });
      content.appendChild(dl);
      div.appendChild(icon);
      div.appendChild(content);
      resultEl.appendChild(div);
    } else {
      const div = document.createElement('div');
      div.className = 'verification-result verification-result--error';
      const icon = document.createElement('div');
      icon.className = 'verify-icon verify-icon--error';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = '✗';
      const content = document.createElement('div');
      const title = document.createElement('h3');
      title.textContent = 'ORN Not Found';
      const p = document.createElement('p');
      p.textContent = `No offer registered under ORN "${orn}". This may indicate a fraudulent offer letter. Please report it.`;
      content.appendChild(title);
      content.appendChild(p);
      div.appendChild(icon);
      div.appendChild(content);
      resultEl.appendChild(div);
    }
    }, 'Verifying…');
  });

  // File drop zone
  const dropZone = document.getElementById('file-drop-zone');
  const fileInput = document.getElementById('fp-file');

  fileInput?.addEventListener('focus', () => dropZone.classList.add('focus'));
  fileInput?.addEventListener('blur', () => dropZone.classList.remove('focus'));
  dropZone?.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragover'); });
  dropZone?.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
  dropZone?.addEventListener('drop', e => { e.preventDefault(); dropZone.classList.remove('dragover'); handleFile(e.dataTransfer.files[0]); });
  fileInput?.addEventListener('change', e => handleFile(e.target.files[0]));

  async function handleFile(file) {
    if (!file) return;
    const resultEl = document.getElementById('fp-result');
    const okType = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(file.type);
    if (!okType || file.size > 10 * 1024 * 1024) {
      resultEl.hidden = false; resultEl.textContent = '';
      const e = document.createElement('p'); e.className = 'form-error';
      e.textContent = !okType ? 'Only PDF, PNG, JPG or WEBP files are accepted.' : 'File is larger than 10 MB.';
      resultEl.appendChild(e); fileInput.value = ''; return;
    }
    resultEl.hidden = false;
    resultEl.innerHTML = '';
    const info = document.createElement('p');
    info.textContent = `Computing SHA-256 of ${file.name}…`;
    resultEl.appendChild(info);

    const buf = await file.arrayBuffer();
    const hashBuf = await crypto.subtle.digest('SHA-256', buf);
    const hashArray = Array.from(new Uint8Array(hashBuf));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');

    resultEl.innerHTML = '';
    const offers = window.OfferVaultState.get('offers') || [];
    const duplicate = offers.find(o => o.fingerprint === hashHex);

    const div = document.createElement('div');
    div.className = `verification-result verification-result--${duplicate ? 'warning' : 'success'}`;
    const title = document.createElement('h3');
    title.textContent = duplicate ? '⚠️ Duplicate Detected' : '✅ Unique Document';
    const fpLine = document.createElement('p');
    const code = document.createElement('code');
    code.style.wordBreak = 'break-all';
    code.textContent = `SHA-256: ${hashHex}`;
    fpLine.appendChild(code);
    div.appendChild(title);
    div.appendChild(fpLine);
    if (duplicate) {
      const warn = document.createElement('p');
      warn.textContent = `This document matches ORN ${duplicate.orn}. It may be a duplicate or resubmission.`;
      div.appendChild(warn);
    }
    resultEl.appendChild(div);
  }

  // Text fingerprint
  document.getElementById('text-fp-btn')?.addEventListener('click', async () => {
    const text = document.getElementById('fp-text').value.trim();
    const resultEl = document.getElementById('text-fp-result');
    resultEl.hidden = false;
    if (!text) { resultEl.textContent = 'Please paste some text first.'; return; }

    const enc = new TextEncoder();
    const buf = enc.encode(text);
    const hashBuf = await crypto.subtle.digest('SHA-256', buf);
    const hashHex = Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2,'0')).join('');

    resultEl.innerHTML = '';
    const div = document.createElement('div');
    div.className = 'verification-result verification-result--info';
    const title = document.createElement('h3');
    title.textContent = 'SHA-256 Fingerprint';
    const code = document.createElement('code');
    code.style.wordBreak = 'break-all';
    code.style.display = 'block';
    code.style.padding = '0.5rem';
    code.style.background = 'var(--surface-2)';
    code.style.borderRadius = '4px';
    code.style.marginTop = '0.5rem';
    code.textContent = hashHex;
    const hint = document.createElement('p');
    hint.style.marginTop = '0.5rem';
    hint.style.fontSize = '0.85em';
    hint.style.color = 'var(--text-secondary)';
    hint.textContent = 'Share this fingerprint with the issuing HR to verify document integrity.';
    div.appendChild(title);
    div.appendChild(code);
    div.appendChild(hint);
    resultEl.appendChild(div);
  });

  // Offer Gap scan
  document.getElementById('naitei-scan-btn')?.addEventListener('click', () => {
    const text = document.getElementById('naitei-scan-text').value.trim();
    const resultEl = document.getElementById('naitei-scan-result');
    if (!text) { window.OfferVaultUI.toast('Please paste offer text first.', 'error'); return; }

    const mockOffer = window.OfferVaultVerification.parseOfferText(text);

    const flags = window.OfferVaultVerification.naiteiDiffScan(mockOffer);
    resultEl.innerHTML = '';
    resultEl.style.marginTop = '1.5rem';

    if (flags.length === 0) {
      const div = document.createElement('div');
      div.className = 'verification-result verification-result--success';
      const title = document.createElement('h3');
      title.textContent = '✅ No Risk Flags Detected';
      const p = document.createElement('p');
      p.textContent = 'The scanned text shows no significant gaps between informal offer and written terms.';
      div.appendChild(title);
      div.appendChild(p);
      resultEl.appendChild(div);
    } else {
      const summary = document.createElement('div');
      summary.className = 'verification-result verification-result--warning';
      const title = document.createElement('h3');
      title.textContent = `⚠️ ${flags.length} Risk Flag${flags.length > 1 ? 's' : ''} Found`;
      const p = document.createElement('p');
      p.textContent = 'Review these potential gaps between verbal offer and written terms:';
      summary.appendChild(title);
      summary.appendChild(p);
      resultEl.appendChild(summary);

      flags.forEach(flag => {
        const card = document.createElement('div');
        card.className = 'naitei-flag-card';
        card.style.border = '1px solid var(--warning)';
        card.style.borderLeft = '4px solid var(--warning)';
        card.style.borderRadius = '8px';
        card.style.padding = '1rem';
        card.style.marginTop = '0.75rem';
        card.style.background = 'var(--surface-2)';
        const code = document.createElement('code');
        code.className = 'badge badge-warning';
        code.textContent = flag.code;
        const desc = document.createElement('p');
        desc.style.marginTop = '0.5rem';
        desc.textContent = flag.description;
        card.appendChild(code);
        card.appendChild(desc);
        resultEl.appendChild(card);
      });
    }
  });

  /* ── Automatic mode: no button needed ─────────────────────────── */
  const ORN_RE = /^ORN-\d{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
  const ornInput = document.getElementById('orn-input');
  const ornForm = document.getElementById('orn-form');
  let lastOrn = '';
  /** Verify as soon as a complete ORN has been typed or pasted. */
  const checkOrnNow = () => {
    const v = ornInput.value.toUpperCase().replace(/\s+/g, '');
    if (v !== ornInput.value) ornInput.value = v;
    if (ORN_RE.test(v) && v !== lastOrn) { lastOrn = v; ornForm.requestSubmit(); }
  };
  window.OfferVaultUI.autoRun(ornInput, checkOrnNow, 250);
  const ornFromUrl = new URLSearchParams(location.search).get('orn');
  if (ornFromUrl) { ornInput.value = ornFromUrl; checkOrnNow(); }

  // Fingerprint + risk scan start by themselves once there is enough text
  window.OfferVaultUI.autoRun(document.getElementById('fp-text'), text => {
    if (text.trim().length >= 30) document.getElementById('text-fp-btn').click();
  }, 600);
  window.OfferVaultUI.autoRun(document.getElementById('naitei-scan-text'), text => {
    if (text.trim().length >= 30) document.getElementById('naitei-scan-btn').click();
  }, 600);
});
