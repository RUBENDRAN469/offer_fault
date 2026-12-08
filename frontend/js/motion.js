/**
 * @fileoverview Site motion layer for the public pages, built on GSAP + ScrollTrigger and
 * Lenis smooth scrolling (all three are served from /js/vendor, so the strict CSP still applies).
 *
 *  - Page-load intro: navbar drops in, hero eyebrow / headline (word by word) / text / buttons rise.
 *  - Hero: the SVG wave morphs and its dotted line draws in; doodles float on a loop.
 *  - [data-animate="fade-up"]: fade-up on scroll.  [data-stagger]: children reveal one after another.
 *  - [data-parallax="0.2"]: element drifts with scroll (blobs, illustration).
 *  - [data-count="550"]: number counts up when it enters the screen.
 *  - Lenis smooth scrolling on pages with <body data-smooth>.
 *
 * Everything is visible without JavaScript and the whole layer switches off for
 * prefers-reduced-motion or the site's own "Reduce motion" setting.
 */
(function () {
  'use strict';

  const root = document.documentElement;
  const reduced = () => root.getAttribute('data-reduce-motion') === 'true'
    || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  /** Wrap each word of an element's text in spans so it can be revealed word by word (keeps inner markup). */
  function splitWords(el) {
    if (!el) return [];
    if (el.dataset.split === 'done') return Array.prototype.slice.call(el.querySelectorAll('.sa-word__in')); // pre-split at build time
    el.dataset.split = 'done';
    const inners = [];
    const walk = node => {
      Array.prototype.slice.call(node.childNodes).forEach(child => {
        if (child.nodeType === 3) {
          const parts = child.textContent.split(/(\s+)/);
          const frag = document.createDocumentFragment();
          parts.forEach(part => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
            const outer = document.createElement('span');
            outer.className = 'sa-word';
            const inner = document.createElement('span');
            inner.className = 'sa-word__in';
            inner.textContent = part;
            outer.appendChild(inner);
            frag.appendChild(outer);
            inners.push(inner);
          });
          child.replaceWith(frag);
        } else if (child.nodeType === 1 && child.tagName !== 'BR') {
          walk(child);
        }
      });
    };
    walk(el);
    return inners;
  }

  function smoothScroll(gsap, ScrollTrigger) {
    if (!window.Lenis || !document.body.hasAttribute('data-smooth')) return null;
    const lenis = new window.Lenis({ duration: 1.1, allowNestedScroll: true, anchors: { offset: -96 } });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add(time => lenis.raf(time * 1000));
    gsap.ticker.lagSmoothing(0);
    return lenis;
  }

  function intro(gsap) {
    const hero = document.querySelector('[data-hero]');
    const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
    const nav = document.querySelector('.sa-nav');
    if (nav) tl.from(nav, { y: -40, opacity: 0, duration: 0.7 }, 0);
    if (!hero) return;
    const words = splitWords(hero.querySelector('[data-words]'));
    const q = sel => hero.querySelectorAll(sel);
    // Hero copy never starts fully transparent (opacity 0.01), so the browser counts the headline as
    // painted straight away and Largest Contentful Paint is not delayed by the intro animation.
    tl.from(q('[data-intro="eyebrow"]'), { y: 16, opacity: 0.01, duration: 0.5 }, 0.1)
      .from(words, { y: 28, rotationX: -40, opacity: 0.01, duration: 0.6, stagger: 0.05 }, 0.1)
      .from(q('[data-intro="text"]'), { y: 20, duration: 0.6, stagger: 0.1 }, '-=0.5')
      .from(q('[data-intro="visual"]'), { scale: 0.94, opacity: 0.01, duration: 0.9 }, 0.25)
      .from(q('.sa-doodle'), { scale: 0, opacity: 0, duration: 0.5, stagger: 0.07, ease: 'back.out(2)' }, '-=0.5');

    // Endless loops (wave morph, floating doodles) start once the page has loaded and gone quiet,
    // so they never compete with the first paint or with user input.
    const later = fn => {
      const go = () => setTimeout(() => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 1500 }) : fn()), 600);
      if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
    };
    // Wave: morph between two organic shapes; the dotted line draws itself in
    const fill = hero.querySelector('.sa-wave__fill');
    const line = hero.querySelector('.sa-wave__line');
    if (fill && fill.dataset.morph) {
      later(() => gsap.to(fill, { attr: { d: fill.dataset.morph }, duration: 6, ease: 'sine.inOut', repeat: -1, yoyo: true }));
    }
    if (line) {
      if (line.dataset.morph) later(() => gsap.to(line, { attr: { d: line.dataset.morph }, duration: 6, ease: 'sine.inOut', repeat: -1, yoyo: true }));
      const len = typeof line.getTotalLength === 'function' ? line.getTotalLength() : 1600;
      gsap.fromTo(line, { strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, {
        strokeDashoffset: 0, duration: 1.8, ease: 'power2.inOut', delay: 0.4,
        onComplete: () => { line.style.strokeDasharray = ''; line.style.strokeDashoffset = ''; },
      });
    }

    // Doodles float gently on their own rhythm
    later(() => {
      q('.sa-doodle').forEach((d, i) => {
        gsap.to(d, { y: i % 2 ? 14 : -14, rotation: i % 2 ? 6 : -6, duration: 2.6 + i * 0.45, ease: 'sine.inOut', repeat: -1, yoyo: true, delay: i * 0.2 });
      });
      q('.sa-chip').forEach((c, i) => {
        gsap.to(c, { y: i % 2 ? 10 : -10, duration: 3 + i * 0.5, ease: 'sine.inOut', repeat: -1, yoyo: true });
      });
    });
  }

  function onScroll(gsap, ScrollTrigger) {
    gsap.utils.toArray('[data-animate="fade-up"]').forEach(el => {
      gsap.from(el, { y: 36, opacity: 0, duration: 0.9, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 88%', once: true } });
    });
    gsap.utils.toArray('[data-stagger]').forEach(group => {
      gsap.from(group.children, {
        y: 40, opacity: 0, duration: 0.8, ease: 'power3.out', stagger: 0.12,
        scrollTrigger: { trigger: group, start: 'top 85%', once: true },
      });
    });
    gsap.utils.toArray('[data-parallax]').forEach(el => {
      const speed = parseFloat(el.getAttribute('data-parallax')) || 0.2;
      gsap.to(el, { yPercent: speed * -60, ease: 'none', scrollTrigger: { trigger: el.closest('section') || el, start: 'top bottom', end: 'bottom top', scrub: true } });
    });
    gsap.utils.toArray('[data-count]').forEach(el => {
      const end = parseFloat(el.getAttribute('data-count'));
      if (!Number.isFinite(end)) return;
      const suffix = el.getAttribute('data-suffix') || '';
      const obj = { v: 0 };
      el.textContent = `0${suffix}`;
      ScrollTrigger.create({
        trigger: el, start: 'top 90%', once: true,
        onEnter: () => gsap.to(obj, { v: end, duration: 1.6, ease: 'power2.out', onUpdate: () => { el.textContent = `${Math.round(obj.v)}${suffix}`; } }),
      });
    });
  }

  /** Section headings reveal word by word as they scroll into view. */
  function titles(gsap) {
    gsap.utils.toArray('.sa-title').forEach(h => {
      if (h.closest('[data-hero]')) return;
      const words = splitWords(h);
      if (!words.length) return;
      gsap.from(words, {
        yPercent: 60, opacity: 0, rotationX: -50, duration: 0.7, ease: 'power3.out', stagger: 0.045,
        scrollTrigger: { trigger: h, start: 'top 88%', once: true },
      });
    });
  }

  /** The chrome sphere leans towards the pointer (desktop pointers only). */
  function sphereTilt() {
    if (!window.matchMedia || !window.matchMedia('(pointer: fine)').matches) return;
    document.querySelectorAll('.sa-sphere-wrap').forEach(wrap => {
      const zone = wrap.closest('section') || wrap;
      let frame = 0;
      zone.addEventListener('pointermove', e => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          const r = wrap.getBoundingClientRect();
          const x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / r.width));
          const y = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / r.height));
          wrap.style.setProperty('--sa-tilt-x', `${(x * 16).toFixed(1)}deg`);
          wrap.style.setProperty('--sa-tilt-y', `${(-y * 12).toFixed(1)}deg`);
        });
      });
      zone.addEventListener('pointerleave', () => { wrap.style.setProperty('--sa-tilt-x', '0deg'); wrap.style.setProperty('--sa-tilt-y', '0deg'); });
    });
  }

  function start() {
    const gsap = window.gsap;
    const ScrollTrigger = window.ScrollTrigger;
    if (!gsap || !ScrollTrigger || reduced()) { root.classList.add('motion-off'); return; }
    gsap.registerPlugin(ScrollTrigger);
    root.classList.add('motion-on');
    const lenis = smoothScroll(gsap, ScrollTrigger);
    intro(gsap);
    onScroll(gsap, ScrollTrigger);
    // Heading reveals, the shimmer on coloured words and the sphere tilt start once the page is idle,
    // so they never add to first paint or blocking time.
    const idle = fn => {
      const go = () => setTimeout(() => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 1500 }) : fn()), 300);
      if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
    };
    idle(() => { titles(gsap); ScrollTrigger.refresh(); sphereTilt(); root.classList.add('sa-live'); });
    window.OfferVaultMotion = { lenis, splitWords };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.OfferVaultMotionUtils = { splitWords };
})();
