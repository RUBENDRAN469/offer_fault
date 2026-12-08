/**
 * @fileoverview Sign-in page: password visibility toggle, demo-account buttons and login submission.
 * Classic script loaded after the shared modules (state, auth, ui, api …).
 */
'use strict';

/* ── Init ── */
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else { init(); }

function init() {
  window.OfferVaultAccessibility?.applyStoredPreferences?.();

  /* Redirect if already logged in */
  const session = window.OfferVaultAuth?.getCurrentUser?.();
  if (session) redirectByRole(session.role);

  /* Password toggle */
  const pwInput  = document.getElementById('password');
  const togglePw = document.getElementById('toggle-pw');
  const toggleIcon = document.getElementById('toggle-pw-icon');
  togglePw.addEventListener('click', () => {
    const show = pwInput.type === 'password';
    pwInput.type = show ? 'text' : 'password';
    toggleIcon.classList.toggle('is-visible', show);
    togglePw.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });

  /* Demo account buttons — fill form */
  document.querySelectorAll('.demo-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.getElementById('email').value = btn.dataset.email;
      document.getElementById('password').value = 'demo123';
      document.getElementById('login-form').requestSubmit();
    });
  });

  /* Login form submission */
  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn     = document.getElementById('login-btn');
    const btnText = document.getElementById('login-btn-text');
    const errBox  = document.getElementById('auth-error');

    const email    = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    /* Clear previous error */
    errBox.style.display = 'none';
    errBox.textContent = '';

    /* Basic client validation */
    if (!email || !password) {
      showError('Please enter your email and password.');
      return;
    }

    /* Loading state */
    btn.disabled = true;
    btnText.textContent = 'Signing in…';

    try {
      const result = await window.OfferVaultAuth.login(email, password);
      if (result.success) {
        redirectByRole(result.user.role);
      } else {
        showError(result.error || 'Invalid credentials. Please try again.');
      }
    } catch (err) {
      showError('Unable to sign in. Please try again.');
    } finally {
      btn.disabled = false;
      btnText.textContent = 'Sign In';
    }
  });

}

function showError(msg) {
  const errBox = document.getElementById('auth-error');
  errBox.textContent = msg;
  errBox.style.display = 'block';
  errBox.focus();
}

function redirectByRole(role) {
  const map = {
    candidate : '../candidate/dashboard.html',
    hr        : '../hr/dashboard.html',
    company   : '../company/dashboard.html',
    admin     : '../admin/dashboard.html',
  };
  window.location.href = map[role] || '../index.html';
}
