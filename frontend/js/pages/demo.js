/**
 * @fileoverview Live Demo page: one-click role sign-in, copy-to-clipboard helpers and demo video fallback.
 * Classic script loaded after the shared modules (state, auth, ui, api …).
 */
'use strict';

(function () {
  const ACCOUNTS = {
    candidate: { email: 'candidate@demo.com', to: '../candidate/dashboard.html' },
    hr:        { email: 'hr@demo.com',        to: '../hr/dashboard.html' },
    company:   { email: 'company@demo.com',   to: '../company/dashboard.html' },
    admin:     { email: 'admin@demo.com',     to: '../admin/dashboard.html' }
  };

  /** Dashboard path for each role. */
  const HOME = { candidate: '../candidate/dashboard.html', hr: '../hr/dashboard.html', company: '../company/dashboard.html', admin: '../admin/dashboard.html' };

  /**
   * Sign in to a demo account and open its dashboard.
   * @param {string} role - candidate | hr | company | admin
   * @param {string} [email] - a specific demo account (defaults to the role's main account)
   */
  async function enter(role, email) {
    const acc = email ? { email, to: HOME[role] } : ACCOUNTS[role];
    if (!acc || !acc.to) return;
    const status = document.getElementById('demo-status');
    status.textContent = 'Opening ' + role + ' dashboard…';
    status.classList.add('show');
    try {
      const res = await window.OfferVaultAuth.login(acc.email, 'demo123');
      if (res && res.success) { window.location.href = acc.to; return; }
      status.textContent = 'Could not open the demo: ' + ((res && res.error) || 'unknown error');
    } catch (e) {
      status.textContent = 'Could not open the demo. Please try the Login page.';
    }
    setTimeout(function () { status.classList.remove('show'); }, 2500);
  }

  document.addEventListener('click', function (e) {
    const roleBtn = e.target.closest('[data-demo-role]');
    if (roleBtn) { e.preventDefault(); enter(roleBtn.getAttribute('data-demo-role'), roleBtn.getAttribute('data-demo-email') || undefined); return; }

    const copyBtn = e.target.closest('[data-copy],[data-copy-el]');
    if (copyBtn) {
      const text = copyBtn.hasAttribute('data-copy')
        ? copyBtn.getAttribute('data-copy')
        : document.getElementById(copyBtn.getAttribute('data-copy-el')).textContent.trim();
      const done = function () { const old = copyBtn.textContent; copyBtn.textContent = 'Copied ✓'; setTimeout(function () { copyBtn.textContent = old; }, 1500); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, done); else done();
    }
  });

  /* ?role=hr&go=1 → straight into that dashboard (used by the home page role cards) */
  const params = new URLSearchParams(window.location.search);
  if (params.get('go') === '1' && ACCOUNTS[params.get('role')]) enter(params.get('role'));

  /* Hide video box message only if the video really cannot load */
  const v = document.getElementById('demo-video');
  v.addEventListener('error', function () {}, true);
  const sources = v.querySelectorAll('source'); let failed = 0;
  sources.forEach(function (s) { s.addEventListener('error', function () { failed++; if (failed === sources.length) { v.hidden = true; document.getElementById('video-missing').hidden = false; } }); });
})();
