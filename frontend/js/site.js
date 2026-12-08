/**
 * @fileoverview Small interactions shared by the marketing pages (Home, About, Services,
 * Prices, Contact): hero visual switch, monthly/annual price toggle, the product-tour video
 * and the contact form. Each block only runs when its markup is on the page.
 */
(function () {
  'use strict';

  const VARIANT_KEY = 'ov_hero_variant';

  /** Line-art illustration ↔ glossy chrome sphere hero (remembered per browser). */
  function initHeroVariant() {
    const hero = document.querySelector('[data-hero][data-variant]');
    const buttons = document.querySelectorAll('[data-variant-btn]');
    if (!hero || !buttons.length) return;
    const apply = v => {
      hero.setAttribute('data-variant', v);
      buttons.forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute('data-variant-btn') === v)));
    };
    let saved = null;
    try { saved = localStorage.getItem(VARIANT_KEY); } catch (e) { /* storage blocked */ }
    if (saved === 'sphere' || saved === 'lineart') apply(saved);
    buttons.forEach(b => b.addEventListener('click', () => {
      const v = b.getAttribute('data-variant-btn');
      apply(v);
      try { localStorage.setItem(VARIANT_KEY, v); } catch (e) { /* storage blocked */ }
    }));
  }

  /** Monthly / annual billing switch for the pricing cards. */
  function initBilling() {
    const buttons = document.querySelectorAll('[data-billing]');
    if (!buttons.length) return;
    const apply = mode => {
      buttons.forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute('data-billing') === mode)));
      document.querySelectorAll('[data-price-monthly]').forEach(el => {
        el.textContent = el.getAttribute(mode === 'annual' ? 'data-price-annual' : 'data-price-monthly');
      });
      document.querySelectorAll('[data-note-monthly]').forEach(el => {
        el.textContent = el.getAttribute(mode === 'annual' ? 'data-note-annual' : 'data-note-monthly');
      });
    };
    buttons.forEach(b => b.addEventListener('click', () => apply(b.getAttribute('data-billing'))));
  }

  /** Big play button over the product tour video. */
  function initVideo() {
    document.querySelectorAll('.sa-media').forEach(media => {
      const video = media.querySelector('video');
      const play = media.querySelector('.sa-play');
      if (!video || !play) return;
      play.addEventListener('click', () => {
        video.controls = true;
        media.classList.add('is-playing');
        const p = video.play();
        if (p && typeof p.catch === 'function') p.catch(() => { media.classList.remove('is-playing'); });
        video.focus();
      });
    });
  }

  /** Contact form: validates in the browser and keeps the message in this demo's local store. */
  function initContact() {
    const form = document.getElementById('contact-form');
    if (!form) return;
    const status = document.getElementById('contact-status');
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      const data = Object.fromEntries(new FormData(form).entries());
      const entry = {
        name: String(data.name || '').slice(0, 80),
        email: String(data.email || '').slice(0, 120),
        topic: String(data.topic || '').slice(0, 40),
        message: String(data.message || '').slice(0, 2000),
        at: new Date().toISOString(),
      };
      try {
        const list = JSON.parse(localStorage.getItem('ov_contact') || '[]');
        list.unshift(entry);
        localStorage.setItem('ov_contact', JSON.stringify(list.slice(0, 20)));
      } catch (err) { /* storage blocked */ }
      form.reset();
      if (status) status.textContent = `Thanks, ${entry.name || 'there'}! Your message is saved in this demo. We reply to real enquiries on GitHub.`;
    });
  }

  function init() { initHeroVariant(); initBilling(); initVideo(); initContact(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
