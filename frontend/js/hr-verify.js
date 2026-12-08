/* global module */
/**
 * @fileoverview HR (recruiter) verification — stops scammers posing as HR.
 *
 * Every HR account starts as "pending". It can issue offers only after its company or a
 * platform admin approves it. Automatic checks help them decide:
 *   1. Work email — not a free webmail address (gmail, yahoo, outlook …)
 *   2. Domain match — the email domain belongs to the company named
 *   3. CIN — a valid Corporate Identification Number format (MCA)
 *   4. GSTIN — valid format when given (optional)
 *   5. Not on the Scam Alerts blacklist
 * Anyone can check a recruiter's email on Check an Offer before replying to them.
 *
 * The `checkRecruiter` engine is pure and shared with the server API (module.exports).
 * The browser part (demo store + screens) runs only when `window` exists. All user text is
 * written with textContent.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.OfferVaultHR = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FREE_MAIL = new Set([
    'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'yahoo.in', 'ymail.com', 'rocketmail.com', 'outlook.com', 'outlook.in',
    'hotmail.com', 'live.com', 'live.in', 'msn.com', 'aol.com', 'icloud.com', 'me.com', 'mac.com', 'proton.me', 'protonmail.com',
    'pm.me', 'zohomail.com', 'zohomail.in', 'rediffmail.com', 'rediff.com', 'gmx.com', 'gmx.net', 'mail.com', 'yandex.com',
    'yandex.ru', 'tutanota.com', 'inbox.com', 'hushmail.com', 'fastmail.com',
  ]);
  /** MCA Corporate Identification Number: L/U · 5-digit industry · state · year · ownership · 6-digit number. */
  const CIN_RE = /^[LU]\d{5}[A-Z]{2}\d{4}(PLC|PTC|OPC|FTC|GOI|SGC|GAP|GAT|NPL|ULL|ULT|FLC)\d{6}$/;
  const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
  const LEGAL_WORDS = /\b(private|pvt|limited|ltd|llp|inc|corp|corporation|co|company|india|technologies|technology|tech|solutions|services|group|the|and)\b/g;
  const STATUS = { verified: 'Verified recruiter', pending: 'Waiting for verification', rejected: 'Verification refused', unknown: 'Not a registered recruiter' };

  const domainOf = email => String(email || '').toLowerCase().trim().split('@')[1] || '';
  const isFreeMail = email => FREE_MAIL.has(domainOf(email));
  const coreName = name => String(name || '').toLowerCase().replace(LEGAL_WORDS, ' ').replace(/[^a-z0-9]/g, '');
  const domainLabel = host => String(host || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/:]/)[0].split('.')[0].replace(/[^a-z0-9]/g, '');

  /**
   * Run the automatic recruiter checks.
   * @param {{ workEmail: string, companyName: string, cin?: string, gstin?: string, website?: string, blacklist?: string[] }} r
   * @returns {{ checks: Array<{id:string,label:string,ok:boolean|null,detail:string}>, score: number, risk: 'low'|'medium'|'high', recommendation: string }}
   */
  function checkRecruiter(r) {
    const email = String(r.workEmail || '').trim().toLowerCase();
    const domain = domainOf(email);
    const company = String(r.companyName || '').trim();
    const cin = String(r.cin || '').trim().toUpperCase();
    const gstin = String(r.gstin || '').trim().toUpperCase();
    const free = isFreeMail(email);
    const coreCompany = coreName(company);
    const label = domainLabel(domain);
    const site = domainLabel(r.website);
    const domainOk = Boolean(domain) && !free && (
      (label.length >= 3 && coreCompany.length >= 3 && (coreCompany.includes(label) || label.includes(coreCompany)))
      || (site && site === label));
    const listed = (r.blacklist || []).some(b => coreName(b) && coreName(b) === coreCompany);
    const checks = [
      { id: 'work-email', label: 'Work email, not free webmail', ok: Boolean(domain) && !free, detail: !domain ? 'No email given' : free ? `${domain} is a free email service — real HR teams write from the company domain` : `Company domain ${domain}` },
      { id: 'domain-match', label: 'Email domain belongs to the company', ok: domainOk, detail: domainOk ? `${domain} matches ${company}` : `${domain || 'This address'} does not match ${company || 'the company named'}` },
      { id: 'cin', label: 'Valid CIN (Corporate Identification Number)', ok: CIN_RE.test(cin), detail: cin ? (CIN_RE.test(cin) ? `${cin} has the MCA format` : `${cin} is not a valid 21-character CIN`) : 'No CIN given' },
      { id: 'gstin', label: 'Valid GSTIN (optional)', ok: gstin ? GSTIN_RE.test(gstin) : null, detail: gstin ? (GSTIN_RE.test(gstin) ? `${gstin} has the GSTIN format` : `${gstin} is not a valid 15-character GSTIN`) : 'Not provided' },
      { id: 'blacklist', label: 'Company is not on Scam Alerts', ok: !listed, detail: listed ? `${company} is on the Scam Alerts list` : 'No Scam Alert for this company' },
    ];
    const weights = { 'work-email': 30, 'domain-match': 25, cin: 30, gstin: 5, blacklist: 10 };
    let total = 0; let got = 0;
    checks.forEach(c => { if (c.ok === null) return; total += weights[c.id]; if (c.ok) got += weights[c.id]; });
    const score = total ? Math.round((100 * got) / total) : 0;
    const risk = listed || score < 50 ? 'high' : score < 80 ? 'medium' : 'low';
    const recommendation = risk === 'low' ? 'Checks pass. Approve after confirming the person works there.'
      : risk === 'medium' ? 'Some checks fail. Ask for proof (company ID, official letterhead) before approving.'
        : 'Likely impersonation. Reject unless the company confirms this person.';
    return { checks, score, risk, recommendation };
  }

  const api = { checkRecruiter, isFreeMail, domainOf, CIN_RE, GSTIN_RE, FREE_MAIL, STATUS };
  if (typeof window === 'undefined' || typeof document === 'undefined') return api;

  /* ───────────────────────── Browser: demo store ───────────────────────── */
  const S = () => window.OfferVaultState;
  const users = () => (S() && S().get('users')) || [];
  const blacklistNames = () => ((S() && S().get('blacklist')) || []).map(b => b.companyName || b.company || b.name).filter(Boolean);
  const freshUser = u => (u ? users().find(x => x.id === u.id || x.email === u.email) || u : null);
  /** Verification record with the automatic checks filled in (demo seeds may predate them). */
  function recordOf(u) {
    const v = Object.assign({}, (u && u.hrVerification) || {});
    if (!v.checks && u) Object.assign(v, checkRecruiter({ workEmail: v.workEmail || u.email, companyName: u.companyName || u.company, cin: v.cin, gstin: v.gstin, website: v.website, blacklist: blacklistNames() }));
    return v;
  }

  /** Status of an HR account: verified | pending | rejected (non-HR roles count as verified). */
  function statusOf(u) {
    const user = freshUser(u);
    if (!user) return 'unknown';
    if (user.role !== 'hr') return 'verified';
    return (user.hrVerification && user.hrVerification.status) || 'pending';
  }
  const canIssue = u => statusOf(u) === 'verified';

  /** Build the verification record for a new HR account. */
  function newRecord(details) {
    const result = checkRecruiter(Object.assign({}, details, { blacklist: blacklistNames() }));
    return Object.assign({ status: 'pending', submittedAt: new Date().toISOString() }, details, result);
  }

  /** Public lookup by login email or work email. */
  function lookup(email) {
    const e = String(email || '').trim().toLowerCase();
    if (!e) return null;
    const u = users().find(x => x.role === 'hr' && (x.email.toLowerCase() === e || (x.hrVerification && String(x.hrVerification.workEmail || '').toLowerCase() === e)));
    if (!u) return { status: 'unknown', webmail: isFreeMail(e), email: e };
    const v = u.hrVerification || {};
    return { status: v.status || 'pending', name: u.name, designation: v.designation || 'HR', companyName: u.companyName || u.company, decidedBy: v.decidedBy, decidedAt: v.decidedAt, webmail: isFreeMail(v.workEmail || e), email: e };
  }

  /**
   * Approve or reject an HR account.
   * @param {string} userId
   * @param {'approve'|'reject'} decision
   * @param {{ name: string, role: string, email: string }} actor
   * @param {string} note
   */
  function decide(userId, decision, actor, note) {
    const status = decision === 'approve' ? 'verified' : 'rejected';
    S().set('users', list => (list || []).map(u => (u.id !== userId ? u : Object.assign({}, u, {
      hrVerification: Object.assign({}, u.hrVerification, { status, decidedAt: new Date().toISOString(), decidedBy: `${actor.name} (${actor.role === 'admin' ? 'Platform admin' : 'Company'})`, note: String(note || '').slice(0, 300) }),
    }))));
    const target = users().find(u => u.id === userId);
    if (window.OfferVaultState.addAuditEntry) window.OfferVaultState.addAuditEntry(status === 'verified' ? 'HR_VERIFIED' : 'HR_REJECTED', 'recruiter', `${target ? target.email : userId} by ${actor.email}${note ? `: ${note}` : ''}`);
  }

  /* ───────────────────────── Browser: screens ───────────────────────── */
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const fmt = iso => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const toast = (m, t) => window.OfferVaultUI && window.OfferVaultUI.toast && window.OfferVaultUI.toast(m, t || 'success');

  function statusChip(status) {
    const chip = el('span', `hrv-chip hrv-chip--${status}`, STATUS[status] || status);
    return chip;
  }

  function checksList(v) {
    const ul = el('ul', 'hrv-checks');
    (v.checks || []).forEach(c => {
      const li = el('li', c.ok === true ? 'is-ok' : c.ok === false ? 'is-bad' : 'is-na');
      li.append(el('span', 'hrv-checks__mark', c.ok === true ? '✓' : c.ok === false ? '✗' : '–'), el('span', 'hrv-checks__label', c.label), el('span', 'hrv-checks__detail', c.detail));
      ul.appendChild(li);
    });
    return ul;
  }

  /** One recruiter card with checks and (optionally) approve / reject controls. */
  function card(u, actor, onDone) {
    const v = recordOf(u);
    const status = v.status || 'pending';
    const box = el('article', `hrv-card hrv-card--${status}`);
    const head = el('div', 'hrv-card__head');
    const who = el('div');
    who.append(el('h3', 'hrv-card__name', u.name), el('p', 'hrv-card__meta', `${v.designation || 'HR'} · ${u.companyName || u.company || 'No company'}`));
    head.append(who, statusChip(status));
    box.appendChild(head);
    const facts = el('dl', 'hrv-facts');
    [['Work email', v.workEmail || u.email], ['CIN', v.cin || '—'], ['Signed up', fmt(v.submittedAt)], ['Risk', v.risk ? `${v.risk.toUpperCase()} · ${v.score}/100` : '—']].forEach(([k, val]) => {
      const pair = el('div');
      pair.append(el('dt', '', k), el('dd', k === 'Risk' ? `hrv-risk hrv-risk--${v.risk}` : '', val));
      facts.appendChild(pair);
    });
    box.append(facts, checksList(v));
    if (v.recommendation && status === 'pending') box.appendChild(el('p', 'hrv-rec', v.recommendation));
    if (status !== 'pending') {
      box.appendChild(el('p', 'hrv-decided', `${status === 'verified' ? 'Approved' : 'Rejected'} by ${v.decidedBy || '—'} on ${fmt(v.decidedAt)}${v.note ? ` — “${v.note}”` : ''}`));
    } else if (actor) {
      const row = el('div', 'hrv-actions');
      const id = `hrv-note-${u.id}`;
      const lab = el('label', 'sr-only', `Note for ${u.name}`); lab.htmlFor = id;
      const note = el('input', 'form-input hrv-note'); note.id = id; note.type = 'text'; note.maxLength = 300; note.placeholder = 'Note (e.g. confirmed with company HR head)';
      const ok = el('button', 'btn btn--primary btn--sm', 'Approve'); ok.type = 'button';
      const no = el('button', 'btn btn--ghost btn--sm hrv-reject', 'Reject'); no.type = 'button';
      ok.setAttribute('aria-label', `Approve ${u.name}`); no.setAttribute('aria-label', `Reject ${u.name}`);
      const act = d => { decide(u.id, d, actor, note.value.trim()); toast(d === 'approve' ? `${u.name} can now issue offers` : `${u.name} was rejected`, d === 'approve' ? 'success' : 'warning'); onDone(); };
      ok.addEventListener('click', () => act('approve'));
      no.addEventListener('click', () => act('reject'));
      row.append(lab, note, ok, no);
      box.appendChild(row);
    }
    return box;
  }

  function renderList(container, list, actor, empty, countEl) {
    const draw = () => {
      const fresh = list();
      container.textContent = '';
      const pending = fresh.filter(u => statusOf(u) === 'pending');
      if (countEl) countEl.textContent = String(pending.length);
      if (!fresh.length) { container.appendChild(el('p', 'empty-state', empty)); return; }
      pending.concat(fresh.filter(u => statusOf(u) !== 'pending')).forEach(u => container.appendChild(card(u, actor, draw)));
    };
    draw();
    return draw;
  }

  /** Admin: every HR account on the platform, pending first. */
  function mountAdmin(container, countEl) {
    if (!container) return null;
    const actor = S().get('currentUser');
    return renderList(container, () => users().filter(u => u.role === 'hr'), actor, 'No HR accounts yet.', countEl);
  }

  /** Company: HR accounts that claim to work for this company. */
  function mountCompany(container, countEl) {
    if (!container) return null;
    const actor = S().get('currentUser');
    const mine = coreName(actor.companyName || actor.company);
    return renderList(container, () => users().filter(u => u.role === 'hr' && coreName(u.companyName || u.company) === mine), actor, 'No HR accounts have named your company yet.', countEl);
  }

  /** HR: show the account's status; keep the issue form locked until verified. */
  function mountHr(container, form) {
    if (!container) return;
    const me = freshUser(S().get('currentUser'));
    const v = recordOf(me);
    const status = statusOf(me);
    container.textContent = '';
    container.className = `hrv-banner hrv-banner--${status}`;
    const title = el('p', 'hrv-banner__title');
    title.append(statusChip(status));
    container.appendChild(title);
    if (status === 'verified') {
      container.appendChild(el('p', '', `You can issue offers for ${me.companyName || me.company}. Candidates see “Issued by a verified recruiter” on every ORN you create. Approved by ${v.decidedBy || 'OfferVault'} on ${fmt(v.decidedAt)}.`));
      return;
    }
    container.appendChild(el('p', '', status === 'rejected'
      ? `Your HR account was not verified${v.note ? `: “${v.note}”` : ''}. Offers cannot be issued. Contact your company or OfferVault support.`
      : 'Your company or an OfferVault admin must confirm that you work there before you can issue offers. This stops scammers from posing as HR. Here is what we checked:'));
    container.appendChild(checksList(v));
    if (form) {
      form.querySelectorAll('input, select, textarea, button').forEach(n => { n.disabled = true; });
      form.setAttribute('aria-disabled', 'true');
      form.classList.add('hrv-locked');
    }
  }

  /** Public: check a recruiter's email as you type. */
  function mountPublic(input, out) {
    if (!input || !out) return;
    const show = () => {
      const value = input.value.trim();
      out.textContent = '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) { out.hidden = true; return; }
      const r = lookup(value);
      out.hidden = false;
      const ok = r.status === 'verified';
      const box = el('div', `verification-result verification-result--${ok ? 'success' : 'error'}`);
      const icon = el('div', `verify-icon verify-icon--${ok ? 'success' : 'error'}`, ok ? '✓' : '!');
      icon.setAttribute('aria-hidden', 'true');
      const body = el('div');
      body.appendChild(el('h3', '', STATUS[r.status]));
      if (r.status === 'unknown') {
        body.appendChild(el('p', '', r.webmail
          ? `${r.email} is a free email address and is not registered as a recruiter. Real HR teams write from their company domain. Do not pay anything or share documents.`
          : `${r.email} is not a registered OfferVault recruiter. Ask them for the offer's ORN and check it above before you reply.`));
      } else {
        const dl = el('dl', 'verify-details');
        [['Name', r.name], ['Role', r.designation], ['Company', r.companyName], ['Status', STATUS[r.status]], [r.status === 'verified' ? 'Verified by' : 'Decision', r.decidedBy ? `${r.decidedBy}, ${fmt(r.decidedAt)}` : 'Not decided yet']].forEach(([k, val]) => dl.append(el('dt', '', k), el('dd', '', val || '—')));
        body.appendChild(dl);
        if (r.status !== 'verified') body.appendChild(el('p', 'hrv-warn', 'This person cannot issue OfferVault offers yet. Be careful with any offer they send.'));
      }
      box.append(icon, body);
      out.appendChild(box);
    };
    let t = null;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(show, 350); });
    input.addEventListener('paste', () => setTimeout(show, 0));
    const form = input.closest('form');
    if (form) form.addEventListener('submit', e => { e.preventDefault(); show(); });
    if (input.value) show();
  }

  /** "Issued by" line for an offer (public ORN result). */
  function issuerLine(offer) {
    const hr = users().find(u => u.id === offer.hrId || u.email === offer.issuedBy);
    if (!hr) return 'Issued directly by the company';
    return statusOf(hr) === 'verified' ? `${hr.name} · verified recruiter` : `${hr.name} · NOT a verified recruiter`;
  }

  return Object.assign(api, { statusOf, canIssue, newRecord, lookup, decide, mountAdmin, mountCompany, mountHr, mountPublic, issuerLine, checksList });
});
