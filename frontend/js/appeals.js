/**
 * @fileoverview Evidence-backed appeals for blacklisted companies (client demo store).
 * Companies/HR file an appeal with a statement + evidence; an optional evidence file is
 * validated (type, size) and fingerprinted with SHA-256 in the browser — the file itself
 * never leaves the device. Admins uphold (delist) or reject.
 * All user text is rendered with textContent (no innerHTML for user data).
 */
(function () {
  'use strict';

  const MAX_FILE = 2 * 1024 * 1024;
  const ALLOWED = ['application/pdf', 'image/png', 'image/jpeg'];
  const S = () => window.OfferVaultState;

  function list() { return S().get('appeals') || []; }
  function save(a) { S().set('appeals', a); }

  async function sha256File(file) {
    const buf = await file.arrayBuffer();
    const h = await crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  /**
   * Validate an evidence file: PDF/PNG/JPEG only, ≤ 2 MB, magic bytes must match type.
   * @param {File} file
   * @returns {Promise<string|null>} error message or null
   */
  async function validateFile(file) {
    if (!file) return null;
    if (!ALLOWED.includes(file.type)) return 'Evidence file must be a PDF, PNG or JPEG.';
    if (file.size > MAX_FILE) return 'Evidence file must be 2 MB or smaller.';
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    const sig = [...head].map(b => b.toString(16).padStart(2, '0')).join('');
    const ok = (file.type === 'application/pdf' && sig === '25504446')
      || (file.type === 'image/png' && sig === '89504e47')
      || (file.type === 'image/jpeg' && sig.startsWith('ffd8ff'));
    return ok ? null : 'File contents do not match its type.';
  }

  function audit(action, detail) {
    const log = S().get('auditLog') || [];
    const u = S().get('currentUser');
    log.unshift({ id: `al-${Date.now()}`, action, actor: u ? u.email : 'public', detail, timestamp: new Date().toISOString() });
    S().set('auditLog', log.slice(0, 500));
  }

  /** Render the appeal form into a container on the Blacklist page. */
  function mountForm(container) {
    if (!container) return;
    const user = S().get('currentUser');
    container.textContent = '';
    if (!user || !['company', 'hr'].includes(user.role)) {
      const p = document.createElement('p');
      p.textContent = 'Appeals are filed by the listed company. Sign in with a company or HR account (demo: company@demo.com / demo123) to file one.';
      const a = document.createElement('a');
      a.href = 'login.html'; a.className = 'btn btn-primary btn--sm'; a.textContent = 'Sign in as company';
      container.append(p, a);
      return;
    }
    const bl = S().get('blacklist') || [];
    const form = document.createElement('form');
    form.id = 'appeal-form'; form.noValidate = true;
    form.innerHTML = `
      <div class="form-group"><label for="appeal-company" class="form-label">Listed company *</label>
        <select id="appeal-company" class="form-select" required></select></div>
      <div class="form-group"><label for="appeal-statement" class="form-label">Your statement * (min 20 characters)</label>
        <textarea id="appeal-statement" class="form-textarea" rows="3" required maxlength="2000"></textarea></div>
      <div class="form-group"><label for="appeal-evidence" class="form-label">Evidence description * (min 20 characters)</label>
        <textarea id="appeal-evidence" class="form-textarea" rows="2" required maxlength="2000" placeholder="e.g. WHOIS shows the scam domain is not ours; our official HR policy forbids deposits."></textarea></div>
      <div class="form-group"><label for="appeal-file" class="form-label">Evidence file (optional · PDF/PNG/JPEG · max 2 MB)</label>
        <input type="file" id="appeal-file" class="form-input" accept="application/pdf,image/png,image/jpeg">
        <span class="form-hint">Only a SHA-256 fingerprint of the file is stored — the file stays on your device.</span></div>
      <p id="appeal-error" class="form-error" role="alert" hidden></p>
      <button type="submit" class="btn btn-primary">Submit appeal</button>`;
    const sel = form.querySelector('#appeal-company');
    bl.forEach(e => { const o = document.createElement('option'); o.value = e.companyName; o.textContent = e.companyName; sel.appendChild(o); });
    container.appendChild(form);

    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      const err = form.querySelector('#appeal-error');
      const show = m => { err.textContent = m; err.hidden = !m; };
      const company = sel.value;
      const statement = form.querySelector('#appeal-statement').value.trim();
      const evidence = form.querySelector('#appeal-evidence').value.trim();
      const file = form.querySelector('#appeal-file').files[0];
      if (!company) return show('Choose the listed company.');
      if (statement.length < 20) return show('Statement must be at least 20 characters.');
      if (evidence.length < 20) return show('Evidence description must be at least 20 characters.');
      if (list().some(a => a.companyName === company && a.status === 'pending')) return show('An appeal for this company is already under review.');
      const fileErr = await validateFile(file);
      if (fileErr) return show(fileErr);
      show('');
      const appeal = {
        id: `AP-${Date.now().toString(36).toUpperCase()}`,
        companyName: company, statement, evidence,
        fileName: file ? file.name.slice(0, 120) : null,
        fileHash: file ? await sha256File(file) : null,
        by: user.email, submittedAt: new Date().toISOString(), status: 'pending', decisionNote: null,
      };
      save([appeal, ...list()]);
      audit('APPEAL_FILED', `${company} (${appeal.id})`);
      form.reset();
      window.OfferVaultUI?.toast?.(`Appeal ${appeal.id} submitted for admin review.`, 'success');
      document.dispatchEvent(new CustomEvent('ov:appeals-changed'));
    });
  }

  /** Render the admin appeals queue. */
  function mountAdmin(container, countEl) {
    if (!container) return;
    const render = () => {
      const items = list();
      container.textContent = '';
      const pending = items.filter(a => a.status === 'pending').length;
      if (countEl) countEl.textContent = `${pending} pending`;
      if (!items.length) {
        const p = document.createElement('p'); p.className = 'empty-state'; p.textContent = 'No appeals filed yet.';
        container.appendChild(p); return;
      }
      items.forEach(a => {
        const card = document.createElement('div');
        card.className = 'fraud-card';
        const h = document.createElement('h3'); h.className = 'fraud-card__title'; h.textContent = `${a.companyName} · ${a.id}`;
        const badge = document.createElement('span');
        badge.className = `badge ${a.status === 'pending' ? 'badge-warning' : a.status === 'upheld' ? 'badge-success' : 'badge-danger'}`;
        badge.textContent = a.status === 'pending' ? 'Pending' : a.status === 'upheld' ? 'Upheld — delisted' : 'Rejected';
        const st = document.createElement('p'); st.textContent = `Statement: ${a.statement}`;
        const ev = document.createElement('p'); ev.textContent = `Evidence: ${a.evidence}`;
        card.append(h, badge, st, ev);
        if (a.fileHash) { const f = document.createElement('p'); const c = document.createElement('code'); c.textContent = `${a.fileName} · SHA-256 ${a.fileHash.slice(0, 16)}…`; f.appendChild(c); card.appendChild(f); }
        const meta = document.createElement('p'); meta.className = 'form-hint'; meta.textContent = `Filed by ${a.by} on ${new Date(a.submittedAt).toLocaleString()}`;
        card.appendChild(meta);
        if (a.status === 'pending') {
          const row = document.createElement('div'); row.className = 'form-actions';
          [['Uphold & delist', 'btn btn-success btn--sm', 'upheld'], ['Reject appeal', 'btn btn-danger btn--sm', 'rejected']].forEach(([label, cls, decision]) => {
            const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = label;
            b.addEventListener('click', () => decide(a.id, decision));
            row.appendChild(b);
          });
          card.appendChild(row);
        } else if (a.decisionNote) {
          const n = document.createElement('p'); n.textContent = `Decision: ${a.decisionNote}`; card.appendChild(n);
        }
        container.appendChild(card);
      });
    };
    const decide = (id, decision) => {
      const items = list();
      const a = items.find(x => x.id === id);
      if (!a) return;
      a.status = decision;
      a.decidedAt = new Date().toISOString();
      a.decisionNote = decision === 'upheld' ? 'Evidence accepted — company removed from the public blacklist.' : 'Evidence insufficient — listing stays.';
      if (decision === 'upheld') S().set('blacklist', (S().get('blacklist') || []).filter(e => e.companyName !== a.companyName));
      save(items);
      audit(decision === 'upheld' ? 'APPEAL_UPHELD' : 'APPEAL_REJECTED', `${a.companyName} (${a.id})`);
      window.OfferVaultUI?.toast?.(decision === 'upheld' ? `${a.companyName} delisted.` : 'Appeal rejected.', decision === 'upheld' ? 'success' : 'info');
      render();
      document.dispatchEvent(new CustomEvent('ov:appeals-changed'));
    };
    render();
  }

  function isUnderAppeal(companyName) { return list().some(a => a.companyName === companyName && a.status === 'pending'); }

  window.OfferVaultAppeals = { list, mountForm, mountAdmin, isUnderAppeal, validateFile };
})();
