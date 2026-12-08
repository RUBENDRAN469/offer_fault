/**
 * @fileoverview Scroll-reveal for [data-reveal] elements.
 * Content is only hidden once this script has run, and a timeout reveals
 * everything so no page can ever be left blank.
 */
(function () {
  'use strict';
  const root = document.documentElement;
  const els = Array.prototype.slice.call(document.querySelectorAll('[data-reveal]'));
  if (!els.length) return;

  function show(el) { el.classList.add('revealed'); }
  function revealAll() { els.forEach(show); }

  if (!('IntersectionObserver' in window)) { revealAll(); return; }

  root.classList.add('reveal-ready');
  const obs = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        const delay = (parseInt(entry.target.getAttribute('data-stagger'), 10) || 0) * 80;
        setTimeout(function () { show(entry.target); }, delay);
        obs.unobserve(entry.target);
      }
    });
  }, { threshold: 0.05, rootMargin: '0px 0px -30px 0px' });
  els.forEach(function (el) { obs.observe(el); });

  // Safety net: never leave content hidden
  setTimeout(revealAll, 1500);
})();
