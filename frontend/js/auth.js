/**
 * @fileoverview OfferVault — Authentication Module
 * Handles sign-up, login, logout, session management, and RBAC redirects.
 * Browser demo store: salted PBKDF2-SHA256 (Web Crypto). The server API uses Argon2id (m=64 MiB, t=3, p=4).
 * for demo mode — real deployments use backend Argon2id.
 * @module auth
 */

'use strict';

const { get, set, addAuditEntry, findUserByEmail } = window.OfferVaultState;

/**
 * Dashboard routes by role.
 * @type {Record<string, string>}
 */
const ROLE_DASHBOARDS = {
  candidate: '/candidate/dashboard.html',
  hr:        '/hr/dashboard.html',
  company:   '/company/dashboard.html',
  admin:     '/admin/dashboard.html',
};

/* =========================================================
   PASSWORD HASHING (Demo — PBKDF2-SHA256)
   Real backend uses Argon2id via backend/utils/hash.js
   ========================================================= */

/**
 * Derives a key from a password using PBKDF2-SHA256.
 * @param {string} password
 * @param {string} salt - Hex-encoded 16-byte salt
 * @returns {Promise<string>} Hex-encoded derived key
 */
async function deriveKey(password, salt) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: hexToBytes(salt), iterations: 210_000 },
    keyMaterial, 256
  );
  return bytesToHex(new Uint8Array(bits));
}

/**
 * Hashes a password with a fresh random salt.
 * @param {string} password
 * @returns {Promise<string>} "salt:hash" string
 */
async function hashPassword(password) {
  const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await deriveKey(password, salt);
  return `${salt}:${hash}`;
}

/**
 * Verifies a password against a stored hash string.
 * Demo accounts use literal string 'demo' as placeholder.
 * @param {string} password
 * @param {string} stored - "salt:hash" or 'demo'
 * @returns {Promise<boolean>}
 */
async function verifyPassword(password, stored) {
  if (stored === 'demo') return password === 'demo123';
  const [salt, expected] = stored.split(':');
  if (!salt || !expected) return false;
  const derived = await deriveKey(password, salt);
  return timingSafeEqual(derived, expected);
}

/** @param {string} a @param {string} b @returns {boolean} */
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** @param {string} hex @returns {Uint8Array} */
function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  return bytes;
}

/** @param {Uint8Array} bytes @returns {string} */
function bytesToHex(bytes) {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

/* =========================================================
   VALIDATION
   ========================================================= */

/**
 * Validates an email address format.
 * @param {string} email
 * @returns {boolean}
 */
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/**
 * Validates password strength.
 * @param {string} pw
 * @returns {{ valid: boolean, message: string }}
 */
function validatePassword(pw) {
  if (pw.length < 8) return { valid: false, message: 'Password must be at least 8 characters.' };
  if (!/[A-Z]/.test(pw)) return { valid: false, message: 'Include at least one uppercase letter.' };
  if (!/[0-9]/.test(pw)) return { valid: false, message: 'Include at least one number.' };
  return { valid: true, message: '' };
}

/**
 * Sanitizes a string for safe textContent usage (XSS prevention).
 * @param {string} str
 * @returns {string}
 */
function sanitize(str) {
  return String(str ?? '').trim();
}

/* =========================================================
   SESSION MANAGEMENT
   ========================================================= */

/**
 * Checks whether a user is currently logged in.
 * @returns {boolean}
 */
function isLoggedIn() {
  return get('currentUser') !== null;
}

/**
 * Returns the current user object.
 * @returns {Object|null}
 */
function getCurrentUser() {
  return get('currentUser');
}

/**
 * Guards a page — redirects to login if not authenticated.
 * Optionally restricts by role(s).
 * @param {string|string[]} [requiredRole]
 */
function requireAuth(requiredRole) {
  const user = getCurrentUser();
  if (!user) {
    sessionStorage.setItem('ovault_redirect', window.location.pathname);
    window.location.href = '/pages/login.html';
    return;
  }
  if (requiredRole) {
    const allowed = Array.isArray(requiredRole) ? requiredRole : [requiredRole];
    if (!allowed.includes(user.role)) {
      window.location.href = ROLE_DASHBOARDS[user.role] || '/index.html';
    }
  }
}

/**
 * Redirects an already-logged-in user to their dashboard.
 */
function redirectIfLoggedIn() {
  const user = getCurrentUser();
  if (user) {
    const dest = sessionStorage.getItem('ovault_redirect') || ROLE_DASHBOARDS[user.role];
    sessionStorage.removeItem('ovault_redirect');
    window.location.href = dest || '/index.html';
  }
}

/* =========================================================
   LOGIN
   ========================================================= */

/**
 * Attempts to log in a user with email and password.
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{ success: boolean, error?: string, user?: Object }>}
 */
async function login(email, password) {
  const cleanEmail = sanitize(email);
  if (!isValidEmail(cleanEmail)) return { success: false, error: 'Enter a valid email address.' };
  if (!password) return { success: false, error: 'Password is required.' };

  const user = findUserByEmail(cleanEmail);
  if (!user) return { success: false, error: 'No account found with that email.' };

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    addAuditEntry('LOGIN_FAILED', 'auth', `Failed login attempt for ${cleanEmail}`);
    return { success: false, error: 'Incorrect password.' };
  }

  // Strip password from session object
  const { passwordHash: _, ...safeUser } = user;
  set('currentUser', safeUser);
  addAuditEntry('LOGIN', 'auth', `Logged in as ${user.role}`);

  return { success: true, user: safeUser };
}

/* =========================================================
   SIGN-UP
   ========================================================= */

/**
 * Registers a new user account.
 * @param {Object} data
 * @param {string} data.name
 * @param {string} data.email
 * @param {string} data.password
 * @param {string} data.role
 * @param {string} [data.company]
 * @param {{workEmail:string,designation:string,cin:string,gstin?:string}} [data.hr] recruiter details (HR only)
 * @returns {Promise<{ success: boolean, error?: string }>}
 */
async function signup({ name, email, password, role, company, hr }) {
  const cleanEmail = sanitize(email);
  const cleanName  = sanitize(name);

  if (!cleanName) return { success: false, error: 'Full name is required.' };
  if (!isValidEmail(cleanEmail)) return { success: false, error: 'Enter a valid email address.' };

  const pwCheck = validatePassword(password);
  if (!pwCheck.valid) return { success: false, error: pwCheck.message };

  const existing = findUserByEmail(cleanEmail);
  if (existing) return { success: false, error: 'An account with this email already exists.' };

  if (!['candidate', 'hr', 'company'].includes(role)) {
    return { success: false, error: 'Select a valid account type.' };
  }

  const hash = await hashPassword(password);
  const initials = cleanName.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
  const newUser = {
    id: 'u' + Date.now(),
    name: cleanName,
    email: cleanEmail,
    role,
    passwordHash: hash,
    avatar: initials,
    company: sanitize(company || ''),
    createdAt: new Date().toISOString(),
  };
  if (role === 'hr') {
    const d = hr || {};
    newUser.companyName = newUser.company;
    const details = { workEmail: sanitize(d.workEmail || cleanEmail), designation: sanitize(d.designation || 'HR'), cin: sanitize(d.cin || ''), gstin: sanitize(d.gstin || ''), companyName: newUser.company };
    newUser.hrVerification = window.OfferVaultHR ? window.OfferVaultHR.newRecord(details) : Object.assign({ status: 'pending', submittedAt: newUser.createdAt }, details);
  }

  const { set: stateSet } = window.OfferVaultState;
  stateSet('users', prev => [...(prev || []), newUser]);
  addAuditEntry('SIGNUP', 'auth', `New ${role} account: ${cleanEmail}`);

  // Sign the new user in immediately so the dashboard redirect works
  const { passwordHash: _ph, ...safeNewUser } = newUser;
  stateSet('currentUser', safeNewUser);

  return { success: true, user: safeNewUser };
}

/* =========================================================
   LOGOUT
   ========================================================= */

/**
 * Logs out the current user and redirects to the home page.
 */
function logout() {
  const user = getCurrentUser();
  if (user) addAuditEntry('LOGOUT', 'auth', `Logged out: ${user.email}`);
  set('currentUser', null);
  window.location.href = '/index.html';
}

// Logout works from any page, regardless of page-specific wiring
document.addEventListener('click', (e) => {
  const btn = e.target.closest && e.target.closest('#logout-btn, [data-logout]');
  if (btn) { e.preventDefault(); logout(); }
});

/* =========================================================
   FORM WIRING HELPERS
   ========================================================= */

/**
 * Shows a field error message in the DOM.
 * Uses textContent (never innerHTML) to prevent XSS.
 * @param {string} fieldId
 * @param {string} message
 */
function showFieldError(fieldId, message) {
  const field = document.getElementById(fieldId);
  if (!field) return;
  field.setAttribute('aria-invalid', 'true');
  let errEl = document.getElementById(fieldId + '_error');
  if (!errEl) {
    errEl = document.createElement('p');
    errEl.id = fieldId + '_error';
    errEl.className = 'field-error';
    errEl.setAttribute('role', 'alert');
    field.parentNode.appendChild(errEl);
  }
  errEl.textContent = message;  // XSS-safe
}

/**
 * Clears a field error message.
 * @param {string} fieldId
 */
function clearFieldError(fieldId) {
  const field = document.getElementById(fieldId);
  if (field) field.removeAttribute('aria-invalid');
  const errEl = document.getElementById(fieldId + '_error');
  if (errEl) errEl.textContent = '';
}

/**
 * Wires up the login form on login.html.
 */
function wireLoginForm() {
  redirectIfLoggedIn();

  const form = document.getElementById('login-form');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type="submit"]');
    btn.classList.add('is-loading');
    btn.disabled = true;

    const email    = form.querySelector('#email').value;
    const password = form.querySelector('#password').value;

    const result = await login(email, password);

    if (result.success) {
      const dest = sessionStorage.getItem('ovault_redirect') || ROLE_DASHBOARDS[result.user.role];
      sessionStorage.removeItem('ovault_redirect');
      window.location.href = dest;
    } else {
      btn.classList.remove('is-loading');
      btn.disabled = false;
      showFieldError('password', result.error);
      window.OfferVaultUI?.toast(result.error, 'error');
    }
  });

  // Live validation
  form.querySelector('#email')?.addEventListener('blur', (e) => {
    if (!isValidEmail(e.target.value)) showFieldError('email', 'Enter a valid email address.');
    else clearFieldError('email');
  });
}

/**
 * Wires up the signup form on signup.html.
 */
function wireSignupForm() {
  redirectIfLoggedIn();

  const form = document.getElementById('signup-form');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type="submit"]');
    btn.classList.add('is-loading');
    btn.disabled = true;

    const data = {
      name:     form.querySelector('#name').value,
      email:    form.querySelector('#email').value,
      password: form.querySelector('#password').value,
      role:     form.querySelector('#role').value,
      company:  form.querySelector('#company')?.value || '',
    };

    if (data.password !== form.querySelector('#confirm_password').value) {
      showFieldError('confirm_password', 'Passwords do not match.');
      btn.classList.remove('is-loading');
      btn.disabled = false;
      return;
    }

    const result = await signup(data);

    if (result.success) {
      window.OfferVaultUI?.toast('Account created! Please log in.', 'success');
      setTimeout(() => { window.location.href = '/pages/login.html'; }, 1500);
    } else {
      btn.classList.remove('is-loading');
      btn.disabled = false;
      window.OfferVaultUI?.toast(result.error, 'error');
    }
  });

  // Show/hide company field based on role
  const roleSelect = form.querySelector('#role');
  const companyGroup = document.getElementById('company-group');
  roleSelect?.addEventListener('change', () => {
    if (companyGroup) companyGroup.style.display = ['hr','company'].includes(roleSelect.value) ? '' : 'none';
  });
}

// Export public API
window.OfferVaultAuth = {
  login,
  signup,
  logout,
  isLoggedIn,
  getCurrentUser,
  requireAuth,
  redirectIfLoggedIn,
  wireLoginForm,
  wireSignupForm,
  showFieldError,
  clearFieldError,
  validatePassword,
  isValidEmail,
};
