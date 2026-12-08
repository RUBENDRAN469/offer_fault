/**
 * @fileoverview OfferVault display controls — theme (dark / light / system)
 * and text size (A+). Dependency-free; loaded in <head> on every page so the
 * saved look is applied before first paint. Controls are wired by event
 * delegation, so navbar buttons and the settings panel work on every page.
 */
(function () {
  'use strict';

  /* Non-blocking web fonts: links start as media="print" and switch to "all" once loaded
     (done here instead of an inline onload="" so the CSP can forbid inline scripts). */
  document.querySelectorAll('link[data-async-css]').forEach(function (link) {
    const enable = function () { link.media = 'all'; };
    if (link.sheet) enable(); else link.addEventListener('load', enable, { once: true });
  });
  const KEY = 'offervault_display';
  const SIZES = ['default', 'large', 'larger'];
  const root = document.documentElement;

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
  }
  const prefs = load();
  if (!prefs.theme) prefs.theme = 'light';
  if (SIZES.indexOf(prefs.fontSize) < 0) prefs.fontSize = 'default';

  function save() { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* storage blocked */ } }

  function resolveTheme() {
    if (prefs.theme === 'system') {
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    return prefs.theme === 'light' ? 'light' : 'dark';
  }

  function syncControls() {
    const theme = resolveTheme();
    document.querySelectorAll('#theme-toggle').forEach(function (b) {
      b.setAttribute('data-mode', theme);
      b.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
      b.title = b.getAttribute('aria-label');
    });
    document.querySelectorAll('.theme-btn').forEach(function (b) {
      const on = b.getAttribute('data-theme') === prefs.theme;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const label = { 'default': 'A+', large: 'A++', larger: 'A−' }[prefs.fontSize];
    document.querySelectorAll('#font-size-toggle').forEach(function (b) {
      b.textContent = label;
      b.setAttribute('aria-label', label + ' text size (' + prefs.fontSize + ')');
      b.title = b.getAttribute('aria-label');
    });
    document.querySelectorAll('.font-size-btn').forEach(function (b) {
      const on = b.getAttribute('data-size') === prefs.fontSize;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  function apply() {
    const theme = resolveTheme();
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    root.setAttribute('data-font-size', prefs.fontSize);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b0717' : '#f6f3ff');
    syncControls();
  }

  function setTheme(t) { prefs.theme = t; save(); apply(); }
  function setFontSize(s) { prefs.fontSize = SIZES.indexOf(s) < 0 ? 'default' : s; save(); apply(); }
  function toggleTheme() { setTheme(resolveTheme() === 'dark' ? 'light' : 'dark'); }
  function cycleFontSize() { setFontSize(SIZES[(SIZES.indexOf(prefs.fontSize) + 1) % SIZES.length]); }

  apply(); // before first paint

  document.addEventListener('click', function (e) {
    const t = e.target;
    if (!t || !t.closest) return;
    let el;
    if ((el = t.closest('#theme-toggle'))) { e.preventDefault(); toggleTheme(); }
    else if ((el = t.closest('#font-size-toggle'))) { e.preventDefault(); cycleFontSize(); }
    else if ((el = t.closest('.theme-btn'))) { setTheme(el.getAttribute('data-theme')); }
    else if ((el = t.closest('.font-size-btn'))) { setFontSize(el.getAttribute('data-size')); }
  });

  document.addEventListener('DOMContentLoaded', syncControls);
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = function () { if (prefs.theme === 'system') apply(); };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
  }

  window.OfferVaultDisplay = {
    getTheme: function () { return prefs.theme; },
    getFontSize: function () { return prefs.fontSize; },
    setTheme: setTheme, setFontSize: setFontSize,
    toggleTheme: toggleTheme, cycleFontSize: cycleFontSize, apply: apply,
  };
})();
