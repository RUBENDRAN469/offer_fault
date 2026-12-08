/**
 * @fileoverview OfferVault — UI Helper Module
 * XSS-safe DOM manipulation, toast notifications, modal management,
 * skeleton loaders, scroll-reveal, ripple effects, number counters.
 * @module ui
 */

'use strict';

/* =========================================================
   SAFE TEXT HELPERS (XSS prevention)
   ALWAYS use these instead of innerHTML for user-supplied strings
   ========================================================= */

/**
 * Sets the textContent of an element safely (no XSS).
 * @param {string|HTMLElement} target - Selector string or element
 * @param {string} text
 */
function setText(target, text) {
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (el) el.textContent = String(text ?? '');
}

/**
 * Creates a DOM element with safe textContent and optional classes.
 * @param {string} tag
 * @param {string} [text]
 * @param {string|string[]} [classes]
 * @returns {HTMLElement}
 */
function createElement(tag, text, classes) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = String(text);
  if (classes) {
    const cls = Array.isArray(classes) ? classes : classes.split(' ');
    el.classList.add(...cls.filter(Boolean));
  }
  return el;
}

/* =========================================================
   TOAST NOTIFICATIONS
   ========================================================= */

/** @type {HTMLElement|null} Toast container */
let _toastContainer = null;

/**
 * Gets or creates the toast container.
 * @returns {HTMLElement}
 */
function getToastContainer() {
  if (!_toastContainer) {
    _toastContainer = document.getElementById('toast-container');
    if (!_toastContainer) {
      _toastContainer = document.createElement('div');
      _toastContainer.id = 'toast-container';
      _toastContainer.className = 'toast-container';
      _toastContainer.setAttribute('role', 'region');
      _toastContainer.setAttribute('aria-label', 'Notifications');
      _toastContainer.setAttribute('aria-live', 'polite');
      document.body.appendChild(_toastContainer);
    }
  }
  return _toastContainer;
}

/**
 * Shows a toast notification.
 * @param {string} message - Text to display (safe, uses textContent)
 * @param {'success'|'error'|'warning'|'info'} [type='info']
 * @param {number} [duration=4000] - Auto-dismiss ms (0 = persistent)
 */
function toast(message, type = 'info', duration = 4000) {
  const container = getToastContainer();

  const toastEl = document.createElement('div');
  toastEl.className = `toast toast--${type}`;
  toastEl.setAttribute('role', type === 'error' ? 'alert' : 'status');

  const icon = { success: '✓', error: '✕', warning: '⚠', info: 'ℹ' }[type] || 'ℹ';
  const iconEl = createElement('span', icon, 'toast__icon');
  iconEl.setAttribute('aria-hidden', 'true');

  const msgEl = createElement('span', message, 'toast__message');  // XSS-safe

  const closeBtn = document.createElement('button');
  closeBtn.className = 'toast__close';
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => dismissToast(toastEl));

  toastEl.appendChild(iconEl);
  toastEl.appendChild(msgEl);
  toastEl.appendChild(closeBtn);
  container.appendChild(toastEl);

  // Animate in
  requestAnimationFrame(() => toastEl.classList.add('toast--visible'));

  if (duration > 0) {
    setTimeout(() => dismissToast(toastEl), duration);
  }

  return toastEl;
}

/**
 * Dismisses a toast element with animation.
 * @param {HTMLElement} toastEl
 */
function dismissToast(toastEl) {
  if (!toastEl || !toastEl.isConnected) return;
  toastEl.classList.remove('toast--visible');
  // Remove after the fade — and always within 250 ms, even when there is no CSS transition
  // (reduced motion / theme without transition), so the ✕ button can never appear to do nothing.
  const remove = () => toastEl.remove();
  toastEl.addEventListener('transitionend', remove, { once: true });
  setTimeout(remove, 250);
}

/* =========================================================
   MODAL MANAGEMENT
   ========================================================= */

/** @type {HTMLElement|null} Currently open modal */
let _activeModal = null;

/**
 * Opens a modal by ID or element.
 * Traps focus inside; restores on close.
 * @param {string|HTMLElement} modal
 */
function openModal(modal) {
  const el = typeof modal === 'string' ? document.getElementById(modal) : modal;
  if (!el) return;

  _activeModal = el;
  el.removeAttribute('hidden');
  el.setAttribute('aria-modal', 'true');

  // Animate
  requestAnimationFrame(() => {
    el.classList.add('modal--open');
    const backdrop = el.querySelector('.modal-backdrop') || el.parentElement?.querySelector('.modal-backdrop');
    backdrop?.classList.add('modal-backdrop--visible');
  });

  // Focus first focusable element
  const focusable = el.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
  focusable?.focus();

  // Trap focus
  el.addEventListener('keydown', trapFocus);

  // Close on backdrop click
  el.addEventListener('click', (e) => {
    if (e.target === el || e.target.classList.contains('modal-backdrop')) closeModal(el);
  }, { once: true });
}

/**
 * Closes the active modal or a specific one.
 * @param {string|HTMLElement} [modal]
 */
function closeModal(modal) {
  const el = modal
    ? (typeof modal === 'string' ? document.getElementById(modal) : modal)
    : _activeModal;
  if (!el) return;

  el.classList.remove('modal--open');
  el.removeEventListener('keydown', trapFocus);

  el.addEventListener('transitionend', () => {
    el.setAttribute('hidden', '');
    el.removeAttribute('aria-modal');
  }, { once: true });

  _activeModal = null;
}

/**
 * Traps keyboard focus within a modal.
 * @param {KeyboardEvent} e
 */
function trapFocus(e) {
  if (e.key !== 'Tab') {
    if (e.key === 'Escape') closeModal();
    return;
  }
  const modal = e.currentTarget;
  const focusable = [...modal.querySelectorAll(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )];
  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  if (e.shiftKey ? document.activeElement === first : document.activeElement === last) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
}

/* =========================================================
   BUSY STATE + RENDER CACHE
   ========================================================= */

/**
 * Runs an async action with the button disabled and a visible busy label,
 * so a slow network can never leave the user clicking a frozen control.
 * @template T
 * @param {HTMLButtonElement|null} button - Control to lock while working
 * @param {() => Promise<T>} action - Work to perform
 * @param {string} [busyLabel='Working…'] - Text shown while busy
 * @returns {Promise<T|undefined>}
 */
async function withBusy(button, action, busyLabel = 'Working…') {
  if (button && button.dataset.busy === 'true') return undefined; // ignore double clicks
  const original = button ? button.textContent : '';
  if (button) {
    button.dataset.busy = 'true';
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = busyLabel;
  }
  try {
    return await action();
  } finally {
    if (button) {
      button.textContent = original;
      button.disabled = false;
      button.removeAttribute('aria-busy');
      delete button.dataset.busy;
    }
  }
}

/** Badge colour for every offer / verification status, shared by all dashboards. */
const STATUS_BADGE = {
  verified: 'success', accepted: 'success', joined: 'success',
  pending: 'warning', submitted: 'info', offered: 'info', 'pre-joining': 'info', pre_joining: 'info',
  delayed: 'warning', withdrawn: 'secondary', expired: 'secondary',
  declined: 'danger', rejected: 'danger', revoked: 'danger',
};

/**
 * Badge modifier for a lifecycle status (falls back to a neutral badge).
 * @param {string} status
 * @returns {string} e.g. 'success', 'warning', 'danger'
 */
function statusBadgeClass(status) {
  return STATUS_BADGE[status] || 'secondary';
}

/**
 * Run `action` automatically while the user types or pastes (debounced), so scanners
 * work without pressing a button.
 * @param {HTMLElement|null} field - input / textarea / form to watch
 * @param {(value: string) => void} action - called with the field's current value
 * @param {number} [delay=450] - pause (ms) after the last keystroke
 * @returns {() => void} trigger that runs the action immediately
 */
function autoRun(field, action, delay = 450) {
  if (!field) return () => {};
  let timer = null;
  const run = () => { clearTimeout(timer); action(field.value === undefined ? '' : field.value); };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(run, delay); };
  field.addEventListener('input', schedule);
  field.addEventListener('change', schedule);
  field.addEventListener('paste', () => setTimeout(run, 0));
  return run;
}

/** @type {WeakMap<HTMLElement, string>} last rendered signature per container */
const _renderSignatures = new WeakMap();

/**
 * Re-renders a container only when its data actually changed.
 * @param {HTMLElement|null} container
 * @param {*} data - Serialisable data the render depends on
 * @param {(data: *) => void} render - Renders `data` into the container
 * @returns {boolean} true if a render happened
 */
function renderIfChanged(container, data, render) {
  if (!container) return false;
  const signature = JSON.stringify(data);
  if (_renderSignatures.get(container) === signature) return false;
  _renderSignatures.set(container, signature);
  render(data);
  return true;
}

/* =========================================================
   SCROLL REVEAL (data-reveal / data-stagger)
   ========================================================= */

/** @type {IntersectionObserver|null} */
let _revealObserver = null;

/**
 * Initializes scroll-triggered reveal animations.
 * Respects prefers-reduced-motion.
 */
function initScrollReveal() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) {
    // Instantly reveal everything
    document.querySelectorAll('[data-reveal]').forEach(el => el.classList.add('revealed'));
    return;
  }

  _revealObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('revealed');
        _revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.15, rootMargin: '0px 0px -48px 0px' });

  document.querySelectorAll('[data-reveal]').forEach(el => _revealObserver.observe(el));
}

/* =========================================================
   RIPPLE EFFECT
   ========================================================= */

/**
 * Adds a ripple effect to all buttons with class .btn.
 */
function initRipple() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn');
    if (!btn) return;

    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const x = e.clientX - rect.left - size / 2;
    const y = e.clientY - rect.top - size / 2;

    const ripple = document.createElement('span');
    ripple.className = 'ripple';
    ripple.style.cssText = `width:${size}px;height:${size}px;left:${x}px;top:${y}px`;
    btn.appendChild(ripple);

    ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
    setTimeout(() => ripple.remove(), 700); // safety: never leave a ripple behind
  });
}

/* =========================================================
   NUMBER COUNTER ANIMATION
   ========================================================= */

/**
 * Animates a number counter from 0 to target.
 * @param {HTMLElement} el
 * @param {number} target
 * @param {number} [duration=1500]
 * @param {string} [suffix='']
 */
function animateCounter(el, target, duration = 1500, suffix = '') {
  if (!el) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) { el.textContent = target + suffix; return; }

  const start = performance.now();
  const update = (now) => {
    const progress = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
    const current = Math.round(eased * target);
    el.textContent = current.toLocaleString() + suffix;  // XSS-safe
    if (progress < 1) requestAnimationFrame(update);
  };
  requestAnimationFrame(update);
}

/**
 * Initializes all [data-counter] elements on the page.
 */
function initCounters() {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        const el = entry.target;
        const target = parseInt(el.dataset.counter, 10);
        const suffix = el.dataset.counterSuffix || '';
        animateCounter(el, target, 1500, suffix);
        observer.unobserve(el);
      }
    });
  }, { threshold: 0.5 });

  document.querySelectorAll('[data-counter]').forEach(el => observer.observe(el));
}

/* =========================================================
   NAVIGATION ACTIVE STATE
   ========================================================= */

/**
 * Marks the current page's nav link as active.
 */
function highlightActiveNav() {
  const path = window.location.pathname;
  document.querySelectorAll('.sidebar__link, .nav__link').forEach(link => {
    const href = link.getAttribute('href');
    if (href && path.includes(href) && href !== '/') {
      link.classList.add('active');
      link.setAttribute('aria-current', 'page');
    }
  });
}

/* =========================================================
   USER AVATAR DISPLAY
   ========================================================= */

/**
 * Populates user info in nav/sidebar from current session.
 */
function populateUserInfo() {
  const user = window.OfferVaultState?.get('currentUser');
  if (!user) return;

  document.querySelectorAll('[data-user-name]').forEach(el => {
    el.textContent = user.name;  // XSS-safe
  });
  document.querySelectorAll('[data-user-email]').forEach(el => {
    el.textContent = user.email;  // XSS-safe
  });
  document.querySelectorAll('[data-user-avatar]').forEach(el => {
    el.textContent = user.avatar;  // XSS-safe
  });
  document.querySelectorAll('[data-user-role]').forEach(el => {
    el.textContent = user.role;  // XSS-safe
  });
}

/* =========================================================
   COOKIE CONSENT BANNER
   ========================================================= */

/**
 * Shows the cookie consent banner if no decision has been made.
 */
function initCookieBanner() {
  const consent = window.OfferVaultState?.get('cookieConsent');
  if (consent) return;

  const banner = document.getElementById('cookie-banner');
  if (!banner) return;

  banner.removeAttribute('hidden');
  requestAnimationFrame(() => banner.classList.add('cookie-banner--visible'));

  document.getElementById('cookie-accept')?.addEventListener('click', () => {
    window.OfferVaultState?.set('cookieConsent', 'accepted');
    banner.classList.remove('cookie-banner--visible');
    banner.addEventListener('transitionend', () => banner.setAttribute('hidden', ''), { once: true });
    toast('Cookies accepted. Only essential cookies are used.', 'success', 3000);
  });

  document.getElementById('cookie-decline')?.addEventListener('click', () => {
    window.OfferVaultState?.set('cookieConsent', 'declined');
    banner.classList.remove('cookie-banner--visible');
    banner.addEventListener('transitionend', () => banner.setAttribute('hidden', ''), { once: true });
  });
}

/* =========================================================
   PAGE INITIALIZATION
   ========================================================= */

/**
 * Runs all standard UI initializations on DOMContentLoaded.
 * Call this once from each page's script.
 */
function initPage() {
  initScrollReveal();
  initRipple();
  initCounters();
  highlightActiveNav();
  populateUserInfo();
  initCookieBanner();
}

// Convenience wrappers for modals wired via HTML attributes
document.addEventListener('click', (e) => {
  const trigger = e.target.closest('[data-modal-open]');
  if (trigger) openModal(trigger.dataset.modalOpen);

  const closeBtn = e.target.closest('[data-modal-close]');
  if (closeBtn) closeModal(closeBtn.closest('.modal'));
});

// Export public API
window.OfferVaultUI = {
  setText,
  createElement,
  toast,
  openModal,
  closeModal,
  withBusy,
  renderIfChanged,
  statusBadgeClass,
  autoRun,
  initScrollReveal,
  initRipple,
  initCounters,
  animateCounter,
  highlightActiveNav,
  populateUserInfo,
  initCookieBanner,
  initPage,
};
