/**
 * @fileoverview OfferVault Help — a 24/7 virtual assistant available on every page.
 *
 * Answers come from a curated knowledge base about OfferVault (intents with example phrases,
 * keywords and synonyms) using a lightweight retrieval model: the question is normalised,
 * expanded with synonyms and scored against every intent (keyword weight + phrase overlap).
 * Live skills:
 *   - paste an ORN → the assistant checks it against the registry, blacklist and risk flags
 *   - "demo login" → lists the demo accounts
 * No network calls, no API keys; every message is rendered with textContent.
 */
(function () {
  'use strict';

  const ORN_RE = /\bORN-\d{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/i;
  const STOP = new Set('a an the is are am was were be to of in on for and or my me i you your it this that how what why when where who can do does did please with about from tell show explain any there here need want'.split(' '));
  const SYN = {
    fake: ['scam', 'fraud', 'fraudulent', 'forged', 'bogus'], scam: ['fake', 'fraud'], fraud: ['scam', 'fake'],
    verify: ['check', 'validate', 'confirm', 'genuine', 'real', 'authentic'], check: ['verify'], real: ['genuine', 'verify'],
    salary: ['ctc', 'pay', 'compensation', 'package', 'lpa'], ctc: ['salary'], pay: ['salary', 'fee'],
    fee: ['deposit', 'payment', 'money', 'charge'], deposit: ['fee'], money: ['fee'],
    delete: ['erase', 'remove', 'erasure'], erase: ['delete'], data: ['information', 'personal'],
    login: ['signin', 'sign', 'password', 'credentials'], password: ['login'],
    hr: ['recruiter', 'employer'], company: ['employer', 'organisation', 'organization'],
    blacklist: ['scam', 'alerts', 'banned'], appeal: ['dispute', 'contest', 'wrong', 'mistake'],
    agent: ['agents', 'ai', 'assistant', 'bot'], stats: ['statistics', 'numbers', 'transparency'],
  };

  /** Knowledge base: id, keywords (weighted), example phrasings, answer, optional links. */
  const KB = [
    { id: 'what', k: ['offervault', 'what', 'about', 'platform', 'purpose'], q: ['what is offervault', 'what does this site do'],
      a: 'OfferVault helps job seekers in India check whether an offer letter is genuine. Every offer gets a unique ORN and a SHA-256 fingerprint, risky terms are flagged automatically, and scam companies are listed publicly.', l: [['How it works', 'index.html#features'], ['Try the demo', 'pages/demo.html']] },
    { id: 'orn', k: ['orn', 'number', 'registration', 'id'], q: ['what is an orn', 'what is offer registration number'],
      a: 'An ORN (Offer Registration Number) is a unique ID given to every offer issued on OfferVault — like a GST invoice number. Format: ORN-YYYY-XXXX-XXXX-XXXX. Paste one here and I will check it for you.' },
    { id: 'verify', k: ['verify', 'check', 'genuine', 'real', 'offer', 'letter'], q: ['how do i verify my offer', 'is my offer letter real', 'check offer letter'],
      a: 'Go to Check an Offer. Paste the ORN and it verifies automatically, or drop the PDF to compare its SHA-256 fingerprint. You can also paste the ORN right here in this chat.', l: [['Check an Offer', 'pages/verification.html']] },
    { id: 'fingerprint', k: ['fingerprint', 'sha', 'sha256', 'hash', 'tamper', 'changed', 'copy'], q: ['what is fingerprint', 'how do you detect a changed letter'],
      a: 'A SHA-256 fingerprint is a unique code calculated from the offer’s terms. If even one word or number changes, the fingerprint changes — so edited or copied letters are caught. Files are hashed in your browser and never uploaded.' },
    { id: 'duplicate', k: ['duplicate', 'same', 'twice', 'copy', 'reissue'], q: ['what if the same offer is issued twice'],
      a: 'If HR tries to issue an offer with exactly the same terms again, OfferVault blocks it and shows the existing ORN. That stops duplicate or recycled offer letters.' },
    { id: 'fee', k: ['fee', 'deposit', 'money', 'pay', 'training', 'payment', 'upi'], q: ['company asking for money', 'should i pay a training fee', 'they want a deposit'],
      a: 'Do not pay. Genuine employers in India never ask for a training fee, laptop deposit or processing charge before you join. This is the most common fake-offer scam. Check the company in Scam Alerts and report it with evidence.', l: [['Scam Alerts', 'pages/blacklist.html']] },
    { id: 'risk', k: ['risk', 'flag', 'flags', 'scanner', 'scan', 'warning', 'probation', 'clawback', 'variable'], q: ['what are risk flags', 'what does the scanner check'],
      a: 'The Offer Gap risk scanner flags: low fixed pay (LOW_FIXED_RATIO), probation over 6 months (LONG_PROBATION), joining-bonus clawback (JOINING_BONUS_CLAWBACK), missing work location (HIDDEN_OFFICE_CLAUSE), large variable pay (VARIABLE_DISCREPANCY) and any fee request (UPFRONT_FEE). It runs automatically as you type.' },
    { id: 'band', k: ['band', 'salary', 'ctc', 'exact', 'hidden', 'private'], q: ['why can i not see exact salary', 'what is salary band'],
      a: 'By default only a salary band (for example ₹10–15 LPA) is shown. The exact CTC is shared only if the candidate gives consent, and consent can be withdrawn any time — following India’s DPDP Act 2023.' },
    { id: 'consent', k: ['consent', 'share', 'permission', 'disclosure', 'see', 'access'], q: ['how does consent work', 'who can see my data', 'can company see my salary'],
      a: 'When a company asks for your offer details, you choose field by field what to share (salary band, exact CTC, role, joining date …). Nothing sensitive is shared without your consent. Manage it under Consent Requests in your dashboard.' },
    { id: 'report', k: ['report', 'complain', 'fraud', 'scam', 'fake'], q: ['how do i report a fake company', 'report fraud'],
      a: 'Sign in, open your dashboard and press Report Fraud. Add the company name, what happened and your evidence (at least 20 characters). You can attach a PDF or screenshot — only its SHA-256 fingerprint is stored. An admin reviews every report.', l: [['Sign in', 'pages/login.html']] },
    { id: 'blacklist', k: ['blacklist', 'alerts', 'listed', 'banned', 'scam', 'company'], q: ['is this company a scam', 'scam company list'],
      a: 'Scam Alerts lists companies confirmed for fake offers or fee scams, with the reason and number of reports. Search any company name before you reply to an offer.', l: [['Scam Alerts', 'pages/blacklist.html']] },
    { id: 'recruiter', k: ['recruiter', 'recruiters', 'hr', 'verified', 'verification', 'impersonation', 'impersonator', 'gmail', 'posing', 'caller'], q: ['is this hr real', 'how do i know the recruiter is genuine', 'someone called saying they are hr', 'verify a recruiter', 'how does hr verification work'],
      a: 'Every HR account on OfferVault must be verified by its company or an admin before it can issue offers. We check the work email (not Gmail or Yahoo), that the domain matches the company, the CIN format and Scam Alerts. To check someone who contacted you, open Check an Offer → Verify a Recruiter and type their email.', l: [['Verify a Recruiter', 'pages/verification.html#recruiter-heading']] },
    { id: 'appeal', k: ['appeal', 'wrong', 'wrongly', 'mistake', 'delist', 'dispute', 'blacklisted', 'unfair'], q: ['my company was blacklisted by mistake', 'how to appeal', 'company got blacklisted wrongly'],
      a: 'A listed company can appeal on the Scam Alerts page with a statement and evidence. The listing shows “Under appeal”, and an admin upholds (removes the listing) or rejects it. Every step is recorded in the audit log.', l: [['Appeal a listing', 'pages/blacklist.html']] },
    { id: 'agents', k: ['agent', 'agents', 'ai', 'automatic', 'triage'], q: ['what are the ai agents', 'what does the agent do'],
      a: 'OfferVault has two explainable agents. The Offer Check Agent checks an offer against the registry, duplicate fingerprints, the blacklist and risk flags, then says Safe, Review or High risk. The Fraud Triage Agent ranks fraud reports for admins. Both show every step, and a person makes the final decision.', l: [['AI Agents', 'pages/agents.html']] },
    { id: 'lens', k: ['lens', 'colour', 'color', 'contrast', 'blind', 'blindness', 'protanopia', 'deuteranopia', 'tritanopia', 'cataract', 'cataracts', 'dyslexia', 'wcag'], q: ['how do i check my website for colour blindness', 'is my site accessible', 'fix contrast'],
      a: 'A11y Lens shows any website as people with protanopia, deuteranopia, tritanopia, cataracts or dyslexia see it, side by side with the original. Paste a URL or your HTML and CSS: it grades every text colour against WCAG 4.5:1, scores the page out of 100 and writes fixed CSS you can copy, download or save.', l: [['A11y Lens', 'pages/a11y-lens.html']] },
    { id: 'pricing', k: ['price', 'prices', 'pricing', 'plan', 'plans', 'cost', 'subscription', 'pro', 'enterprise'], q: ['how much does it cost', 'what are the plans'],
      a: 'Candidates never pay. Planned team plans are HR Pro (₹4,999 a month, or ₹3,999 a month billed yearly) and Enterprise Shield (₹14,999 a month) with an API and SSO. Everything is free to try today in the live demo.', l: [['Prices', 'pages/pricing.html']] },
    { id: 'demo', k: ['demo', 'login', 'credentials', 'test', 'try', 'judge', 'judges'], q: ['demo login', 'what is the demo password', 'how can i try it'],
      a: 'All demo accounts use the password demo123: candidate@demo.com, meera@demo.com, rahul@demo.com, sneha@demo.com, karthik@demo.com (candidates) · hr@demo.com, hr2@demo.com (verified HR) · anita.hr@demo.com, kiran.hr@demo.com (HR waiting for verification) · company@demo.com, company2@demo.com (company) · admin@demo.com (admin). Or open Try Demo for one-click sign-in.', l: [['Try Demo', 'pages/demo.html']] },
    { id: 'signup', k: ['signup', 'register', 'create', 'account', 'join'], q: ['how do i create an account', 'sign up'],
      a: 'Click Get Started, enter your name, email and a strong password, pick Candidate, HR or Company, and accept the privacy notice. Admin accounts cannot be self-registered.', l: [['Create account', 'pages/signup.html']] },
    { id: 'roles', k: ['role', 'roles', 'candidate', 'hr', 'company', 'admin', 'dashboard'], q: ['what can each role do', 'which dashboard'],
      a: 'Candidate: see offers as salary bands, consent, lifecycle, report fraud. HR: issue offers with live risk pre-scan and ORN. Company: full pipeline, fingerprints, audit log. Admin: users, fraud queue, appeals, triage agent.' },
    { id: 'issue', k: ['issue', 'create', 'send', 'offer', 'hr'], q: ['how does hr issue an offer'],
      a: 'In the HR dashboard fill in Issue New Offer Letter. The risk scan updates live as you type; press Generate ORN & Issue and the offer gets its ORN and fingerprint. Duplicate offers and blacklisted companies are blocked.' },
    { id: 'status', k: ['status', 'lifecycle', 'stage', 'joined', 'revoked', 'delayed', 'pre', 'joining', 'declined', 'withdrawn', 'expired', 'mean'], q: ['what do the statuses mean', 'what does pre joining mean'],
      a: 'Offers move through offered → accepted → pre-joining → joined. They can also be declined or withdrawn by the candidate, delayed, expired or revoked (with a reason). Every change is timestamped with who made it.' },
    { id: 'privacy', k: ['privacy', 'delete', 'erase', 'export', 'download', 'data', 'dpdp', 'iso', 'deletion'], q: ['how do i delete my data', 'download my data', 'delete my account', 'remove my account'],
      a: 'On Privacy & Data you can download all your data as JSON or delete your account. Deletion removes your personal details; offers are anonymised so their ORNs stay verifiable. This follows DPDP Act 2023 and ISO/IEC 27701.', l: [['Privacy & Data', 'pages/privacy.html']] },
    { id: 'security', k: ['security', 'safe', 'secure', 'hack', 'encrypt', 'argon', 'stored', 'protected'], q: ['is my data safe', 'how are passwords stored', 'is my password safe', 'is it secure'],
      a: 'Passwords are hashed with Argon2id, sessions use signed tokens in HttpOnly cookies, every API has rate limits and role checks, and a strict Content Security Policy blocks injected scripts. See SECURITY.md for the full list.' },
    { id: 'stats', k: ['stats', 'statistics', 'transparency', 'numbers', 'public'], q: ['where are the statistics'],
      a: 'Public Stats shows anonymised numbers: offers by status, risk flags, salary bands and fraud reports — no personal data.', l: [['Public Stats', 'pages/transparency.html']] },
    { id: 'accessibility', k: ['accessibility', 'font', 'text', 'size', 'dark', 'light', 'contrast', 'motion'], q: ['make text bigger', 'dark mode'],
      a: 'Use the sun / moon button in the top bar to switch dark and light mode and A+ to enlarge text. In dashboards, Display & Accessibility also offers high contrast and reduced motion.' },
    { id: 'tech', k: ['tech', 'stack', 'built', 'technology', 'html', 'node', 'vercel'], q: ['how was this built', 'tech stack'],
      a: 'Plain HTML, CSS and JavaScript on the front end; Node.js serverless APIs on Vercel; Argon2id, signed tokens and a strict CSP for security; 500+ automated tests including browser and accessibility tests.' },
    { id: 'contact', k: ['contact', 'support', 'human', 'email', 'help'], q: ['talk to a human', 'contact support'],
      a: 'I am available 24/7 for common questions. For anything else, open an issue on the project’s GitHub page and the team will respond.', l: [['GitHub', 'https://github.com/G-Jayakiruthika/Offer_Vault']] },
    { id: 'hello', k: ['hi', 'hello', 'hey', 'namaste', 'vanakkam'], q: ['hello', 'hi there'], a: 'Hello! 👋 I can help you check an offer, spot a scam, understand risk flags or find the demo logins. What would you like to know?' },
    { id: 'thanks', k: ['thanks', 'thank', 'great', 'ok', 'cool'], q: ['thank you'], a: 'You’re welcome! Stay safe — never pay to get a job. 🙂' },
  ];

  const tokens = text => String(text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w && !STOP.has(w));
  const expand = words => { const out = new Set(words); words.forEach(w => (SYN[w] || []).forEach(s => out.add(s))); return out; };

  /** Pre-computed weighted vocabulary per intent (keywords count double). */
  const INDEX = KB.map(item => {
    const bag = new Map();
    item.k.forEach(w => bag.set(w, (bag.get(w) || 0) + 2));
    item.q.forEach(q => tokens(q).forEach(w => bag.set(w, (bag.get(w) || 0) + 1)));
    return { item, bag };
  });

  /**
   * Find the best knowledge-base answer for a question.
   * @param {string} question
   * @returns {{item: Object, score: number}|null}
   */
  function retrieve(question) {
    const words = expand(tokens(question));
    if (!words.size) return null;
    let best = null;
    INDEX.forEach(({ item, bag }) => {
      let score = 0;
      words.forEach(w => { score += bag.get(w) || 0; });
      const norm = score / Math.sqrt(words.size + 1);
      if (!best || norm > best.score) best = { item, score: norm };
    });
    return best && best.score >= 1.15 ? best : null;
  }

  /** Answer for a pasted ORN, using the live registry + the Offer Check Agent when present. */
  function ornAnswer(orn) {
    const S = typeof window !== 'undefined' ? window.OfferVaultState : null;
    const offers = (S && S.get('offers')) || [];
    const blacklist = (S && S.get('blacklist')) || [];
    const offer = offers.find(o => o.orn === orn);
    if (!offer) return { text: `${orn} is NOT in the OfferVault registry. Treat this offer with caution: ask the company for the registered ORN and never pay any fee.`, links: [['Report it', 'pages/blacklist.html']] };
    if (typeof window !== 'undefined' && window.OfferVaultAgents) {
      const r = window.OfferVaultAgents.offerCheck(offer, { offers, blacklist });
      const label = { SAFE: 'Safe', REVIEW: 'Needs review', HIGH_RISK: 'High risk' }[r.verdict];
      return { text: `${orn} — ${offer.companyName}, ${offer.role}. Verdict: ${label} (${r.score}/100). ${r.reasons.join(' ')}`, links: [['Full check', `pages/verification.html?orn=${orn}`]] };
    }
    return { text: `${orn} is registered to ${offer.companyName} (${offer.role}), status: ${offer.status}.`, links: [['Full check', `pages/verification.html?orn=${orn}`]] };
  }

  /**
   * Produce a reply for any user message.
   * @param {string} message
   * @returns {{text: string, links?: Array<[string, string]>}}
   */
  function reply(message) {
    const orn = (String(message).match(ORN_RE) || [])[0];
    if (orn) return ornAnswer(orn.toUpperCase());
    const hit = retrieve(message);
    if (hit) return { text: hit.item.a, links: hit.item.l };
    return { text: 'I’m not sure about that yet. Try asking about checking an offer, fee scams, risk flags, salary bands, reporting fraud, appeals, your data, or the demo logins.', links: [['Check an Offer', 'pages/verification.html'], ['Try Demo', 'pages/demo.html']] };
  }

  /* ---------------- UI ---------------- */
  const SUGGESTIONS = ['Is my offer letter real?', 'They are asking for a fee', 'What are risk flags?', 'Demo login'];
  const base = () => (/\/(pages|candidate|hr|company|admin)\//.test(location.pathname) ? '../' : '');

  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }

  function mount() {
    if (document.getElementById('ov-help')) return;
    const root = el('div', 'ov-help'); root.id = 'ov-help';
    const fab = el('button', 'ov-help__fab'); fab.type = 'button';
    fab.setAttribute('aria-expanded', 'false'); fab.setAttribute('aria-controls', 'ov-help-panel');
    fab.setAttribute('aria-label', 'Help 24/7 — open the OfferVault assistant');
    fab.append(el('span', 'ov-help__fab-icon', '?'), el('span', 'ov-help__fab-text', 'Help 24/7'));

    const panel = el('section', 'ov-help__panel'); panel.id = 'ov-help-panel'; panel.hidden = true;
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'OfferVault Help assistant');
    const head = el('header', 'ov-help__head');
    const title = el('div', 'ov-help__title');
    title.append(el('strong', '', 'OfferVault Help'), el('span', 'ov-help__status', 'Online · answers instantly'));
    const close = el('button', 'ov-help__close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close Help assistant');
    head.append(title, close);
    const log = el('div', 'ov-help__log'); log.setAttribute('aria-live', 'polite'); log.setAttribute('role', 'log'); log.tabIndex = 0;
    const chips = el('div', 'ov-help__chips');
    SUGGESTIONS.forEach(s => { const c = el('button', 'ov-help__chip', s); c.type = 'button'; c.addEventListener('click', () => ask(s)); chips.appendChild(c); });
    const form = el('form', 'ov-help__form');
    const label = el('label', 'sr-only', 'Type your question'); label.setAttribute('for', 'ov-help-input');
    const input = el('input', 'ov-help__input'); input.id = 'ov-help-input'; input.type = 'text'; input.maxLength = 300; input.autocomplete = 'off';
    input.placeholder = 'Ask a question or paste an ORN…';
    const send = el('button', 'ov-help__send', 'Send'); send.type = 'submit';
    form.append(label, input, send);
    panel.append(head, log, chips, form);
    root.append(panel, fab);
    document.body.appendChild(root);

    function add(who, text, links) {
      const msg = el('div', `ov-help__msg ov-help__msg--${who}`);
      msg.appendChild(el('p', '', text));
      if (links && links.length) {
        const row = el('div', 'ov-help__links');
        links.forEach(([t, href]) => { const a = el('a', '', t); a.href = /^https?:/.test(href) ? href : base() + href; if (/^https?:/.test(href)) a.rel = 'noopener'; row.appendChild(a); });
        msg.appendChild(row);
      }
      log.appendChild(msg);
      log.scrollTop = log.scrollHeight;
    }
    function ask(text) {
      const q = String(text || '').trim().slice(0, 300);
      if (!q) return;
      add('user', q);
      const r = reply(q);
      setTimeout(() => add('bot', r.text, r.links), 180);
    }
    function setOpen(open) {
      panel.hidden = !open;
      fab.setAttribute('aria-expanded', String(open));
      if (open) {
        if (!log.childElementCount) add('bot', 'Hi! I’m the OfferVault assistant. Ask me anything about checking offers, scams or your data — or paste an ORN and I’ll check it.');
        input.focus();
      } else fab.focus();
    }
    fab.addEventListener('click', () => setOpen(panel.hidden));
    close.addEventListener('click', () => setOpen(false));
    panel.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });
    form.addEventListener('submit', e => { e.preventDefault(); ask(input.value); input.value = ''; });
    document.addEventListener('click', e => { const t = e.target.closest('[data-open-help]'); if (t) { e.preventDefault(); setOpen(true); } });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  }
  const api = { reply, retrieve, KB };
  if (typeof window !== 'undefined') window.OfferVaultHelp = api;
  /* global module */
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
