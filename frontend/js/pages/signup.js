/**
 * @fileoverview Sign-up page: role selection, password strength meter, validation and account creation.
 * Classic script loaded after the shared modules (state, auth, ui, api …).
 */
'use strict';

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else { init(); }

function init() {
  window.OfferVaultAccessibility?.applyStoredPreferences?.();

  /* Redirect if already logged in */
  const session = window.OfferVaultAuth?.getSession?.();
  if (session) redirectByRole(session.role);

  /* Password visibility toggle */
  const pwInput    = document.getElementById('password');
  const togglePw   = document.getElementById('toggle-pw');
  const toggleIcon = document.getElementById('toggle-pw-icon');
  togglePw.addEventListener('click', () => {
    const show = pwInput.type === 'password';
    pwInput.type = show ? 'text' : 'password';
    toggleIcon.classList.toggle('is-visible', show);
    togglePw.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });

  /* Password strength meter */
  pwInput.addEventListener('input', updateStrength);
  function updateStrength() {
    const v = pwInput.value;
    let score = 0;
    if (v.length >= 8)  score++;
    if (v.length >= 12) score++;
    if (/[A-Z]/.test(v)) score++;
    if (/[0-9]/.test(v)) score++;
    if (/[^A-Za-z0-9]/.test(v)) score++;
    const bar    = document.getElementById('pw-bar');
    const label  = document.getElementById('pw-strength-label');
    const levels = ['', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong'];
    const colors = ['', '#dc2626', '#d97706', '#2563eb', '#059669', '#059669'];
    const pct    = Math.round((score / 5) * 100);
    bar.style.width     = pct + '%';
    bar.style.background = colors[score] || 'transparent';
    label.textContent   = v.length ? levels[score] || 'Very strong' : '';
  }

  /* Show/hide company field based on role */
  const roleInputs    = document.querySelectorAll('input[name="role"]');
  const companyField  = document.getElementById('company-field');
  const companyInput  = document.getElementById('company-name');
  roleInputs.forEach(r => {
    r.addEventListener('change', () => {
      const needsCompany = ['hr', 'company', 'admin'].includes(r.value);
      companyField.hidden = !needsCompany;
      companyInput.required = needsCompany;
      const isHr = r.value === 'hr';
      const hrFields = document.getElementById('hr-fields');
      if (hrFields) {
        hrFields.hidden = !isHr;
        ['hr-work-email', 'hr-designation', 'hr-cin'].forEach(id => { document.getElementById(id).required = isHr; });
      }
    });
  });

  /* Form submission */
  document.getElementById('signup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn     = document.getElementById('signup-btn');
    const btnText = document.getElementById('signup-btn-text');
    const errBox  = document.getElementById('auth-error');
    const sucBox  = document.getElementById('auth-success');

    const name     = document.getElementById('name').value.trim();
    const email    = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const confirm  = document.getElementById('confirm-password').value;
    const role     = document.querySelector('input[name="role"]:checked')?.value;
    const company  = document.getElementById('company-name').value.trim();

    errBox.style.display = 'none';
    sucBox.style.display = 'none';

    /* Validations */
    if (!name || !email || !password || !confirm) {
      return showError('Please fill in all required fields.');
    }
    if (password !== confirm) {
      return showError('Passwords do not match.');
    }
    if (password.length < 8) {
      return showError('Password must be at least 8 characters.');
    }
    if (!role) {
      return showError('Please select an account type.');
    }
    let hr;
    if (role === 'hr') {
      hr = {
        workEmail: document.getElementById('hr-work-email').value.trim(),
        designation: document.getElementById('hr-designation').value.trim(),
        cin: document.getElementById('hr-cin').value.trim().toUpperCase(),
        gstin: document.getElementById('hr-gstin').value.trim().toUpperCase(),
      };
      if (!company || !hr.workEmail || !hr.designation || !hr.cin) {
        return showError('HR accounts need a company name, work email, designation and CIN.');
      }
    }

    btn.disabled = true;
    btnText.textContent = 'Creating account…';

    try {
      const result = await window.OfferVaultAuth.signup({
        name, email, password, role,
        company: company || undefined,
        hr,
      });

      if (result.success) {
        sucBox.textContent = role === 'hr'
          ? '✓ Account created. Your recruiter verification is pending — you can explore the dashboard now.'
          : '✓ Account created! Signing you in…';
        sucBox.style.display = 'block';
        setTimeout(() => redirectByRole(role), 1200);
      } else {
        showError(result.error || result.message || 'Registration failed. Please try again.');
      }
    } catch (err) {
      showError('Unable to create account. Please try again.');
    } finally {
      btn.disabled = false;
      btnText.textContent = 'Create Account';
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
