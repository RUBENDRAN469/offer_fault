/**
 * @fileoverview Site navigation helpers shared by every page.
 *  - Dashboards: sidebar links scroll smoothly to their section, highlight the active item
 *    (scroll-spy) and briefly flash the section you land on.
 *  - Public pages: mobile menu, the "Pages" dropdown and the sticky navbar that shrinks on scroll.
 *  - Public pages: when signed in, a "Back to my dashboard" bar appears under the navbar,
 *    so leaving a dashboard for Scam Alerts / Public Stats is never a dead end.
 * Reads the signed-in user from the shared demo store key without depending on load order.
 */
(function () {
  'use strict';

  const ACTIVE = 'sidebar__link--active';
  const ROLE_LABEL = { candidate: 'Candidate', hr: 'HR', company: 'Company', admin: 'Admin' };
  const reduceMotion = () => document.documentElement.getAttribute('data-reduce-motion') === 'true'
    || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  /** Signed-in user from the shared store (null when signed out or storage is blocked). */
  function currentUser() {
    try {
      if (window.OfferVaultState) return window.OfferVaultState.get('currentUser');
      const raw = localStorage.getItem('offervault_v1');
      return raw ? JSON.parse(raw).currentUser || null : null;
    } catch (e) {
      return null;
    }
  }

  /** Mark one sidebar link as the current section. */
  function setActive(links, link) {
    links.forEach(a => {
      const on = a === link;
      a.classList.toggle(ACTIVE, on);
      a.classList.toggle('active', on); // the page link starts with .active in the HTML; only one item stays lit
      if (on) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current');
    });
  }

  /** Smooth-scroll to a section and flash it so the user sees where they landed. */
  function goTo(section) {
    section.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
    section.classList.remove('section-flash');
    void section.offsetWidth; // restart the animation
    section.classList.add('section-flash');
    if (!section.hasAttribute('tabindex')) section.setAttribute('tabindex', '-1');
    section.focus({ preventScroll: true });
  }

  /** Wire the dashboard sidebar: click-to-scroll + scroll-spy. */
  const FROM_DASH = 'ov_from_dashboard';

  function initSidebar() {
    const sidebar = document.querySelector('.sidebar');
    if (!sidebar) return;
    const links = [...sidebar.querySelectorAll('a.sidebar__link')];
    const overview = links.find(a => a.getAttribute('href') === 'dashboard.html');
    const inPage = links.filter(a => (a.getAttribute('href') || '').startsWith('#'));
    const targets = inPage.map(a => [a, document.querySelector(a.getAttribute('href'))]).filter(([, s]) => s);

    let spyPausedUntil = 0; // keep the clicked link highlighted while the smooth scroll runs
    targets.forEach(([a, section]) => a.addEventListener('click', e => {
      e.preventDefault();
      spyPausedUntil = Date.now() + 1200;
      setActive(links, a);
      history.replaceState(null, '', a.getAttribute('href'));
      goTo(section);
      document.querySelector('.layout, body').classList.remove('sidebar-open');
    }));
    if (overview) overview.addEventListener('click', e => {
      e.preventDefault();
      setActive(links, overview);
      history.replaceState(null, '', location.pathname);
      window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
    });

    // Public pages opened from the sidebar get a small "opens page" hint for clarity
    links.filter(a => /\.\.\/pages\//.test(a.getAttribute('href') || '')).forEach(a => {
      a.classList.add('sidebar__link--external');
      a.addEventListener('click', () => { try { sessionStorage.setItem(FROM_DASH, location.pathname); } catch (e) { /* storage blocked */ } });
    });

    if ('IntersectionObserver' in window && targets.length) {
      const visible = new Map();
      const io = new IntersectionObserver(entries => {
        entries.forEach(en => visible.set(en.target, en.isIntersecting ? en.intersectionRatio : 0));
        if (Date.now() < spyPausedUntil) return;
        const best = targets.filter(([, s]) => visible.get(s) > 0)
          .sort((x, y) => x[1].getBoundingClientRect().top - y[1].getBoundingClientRect().top)[0];
        if (best) setActive(links, best[0]);
        else if (window.scrollY < 120 && overview) setActive(links, overview);
      }, { rootMargin: '-20% 0px -55% 0px', threshold: [0, 0.01, 0.25] });
      targets.forEach(([, s]) => io.observe(s));
    }

    // Deep link (e.g. dashboard.html#appeals) lands on the right section
    const fromHash = targets.find(([a]) => a.getAttribute('href') === location.hash);
    if (fromHash) setTimeout(() => { setActive(links, fromHash[0]); goTo(fromHash[1]); }, 300);
  }

  /** Public pages: show "Back to my dashboard" when signed in. */
  function initBackBar() {
    if (document.querySelector('.sidebar')) return;
    let from = null;
    try { from = sessionStorage.getItem(FROM_DASH); } catch (e) { /* storage blocked */ }
    const isHome = !/\/pages\//.test(location.pathname);
    const user = currentUser();
    const nav = document.querySelector('.navbar');
    // Only when the page was opened from a dashboard sidebar — never on the home page
    if (!from || isHome || !user || !nav || !ROLE_LABEL[user.role]) {
      try { sessionStorage.removeItem(FROM_DASH); } catch (e) { /* storage blocked */ }
      return;
    }
    // Leaving through the top menu or footer ends the "came from dashboard" trip
    document.querySelectorAll('.navbar a, footer a').forEach(a => a.addEventListener('click', () => {
      try { sessionStorage.removeItem(FROM_DASH); } catch (e) { /* storage blocked */ }
    }));
    const prefix = /\/pages\//.test(location.pathname) ? '../' : '';
    const bar = document.createElement('div');
    bar.className = 'back-bar';
    const link = document.createElement('a');
    link.href = `${prefix}${user.role}/dashboard.html`;
    link.className = 'back-bar__link';
    link.textContent = `← Back to my ${ROLE_LABEL[user.role]} dashboard`;
    const who = document.createElement('span');
    who.className = 'back-bar__who';
    who.textContent = `Signed in as ${user.name || user.email}`;
    bar.append(link, who);
    nav.insertAdjacentElement('afterend', bar);
  }

  /** Mobile menu: the hamburger opens/closes the navbar links (Escape closes). */
  function initMenuToggle() {
    const btn = document.getElementById('nav-toggle');
    const menu = document.getElementById('nav-menu') || document.querySelector('.navbar__links');
    if (!btn || !menu) return;
    const set = open => {
      btn.setAttribute('aria-expanded', String(open));
      btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      menu.classList.toggle('navbar__menu--open', open);
    };
    btn.addEventListener('click', () => set(btn.getAttribute('aria-expanded') !== 'true'));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') set(false); });
    menu.addEventListener('click', e => { if (e.target.closest('a')) set(false); });
  }

  /** "Pages" dropdown: click / Enter / Space toggles, Escape or an outside click closes. */
  function initDropdown() {
    const btn = document.getElementById('nav-pages-btn');
    if (!btn) return;
    const item = btn.closest('.nav-dd');
    const set = open => { btn.setAttribute('aria-expanded', String(open)); item.classList.toggle('is-open', open); };
    btn.addEventListener('click', e => { e.stopPropagation(); set(btn.getAttribute('aria-expanded') !== 'true'); });
    document.addEventListener('click', e => { if (!item.contains(e.target)) set(false); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') { set(false); btn.focus(); }
    });
    item.addEventListener('focusout', e => { if (e.relatedTarget && !item.contains(e.relatedTarget)) set(false); });
  }

  /** Phosphor "sign-out" icon built with DOM calls (no innerHTML). */
  function signOutIcon() {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 256 256');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    [
      ['M224,56V200a16,16,0,0,1-16,16H48V40H208A16,16,0,0,1,224,56Z', '0.2'],
      ['M120,216a8,8,0,0,1-8,8H48a8,8,0,0,1-8-8V40a8,8,0,0,1,8-8h64a8,8,0,0,1,0,16H56V208h56A8,8,0,0,1,120,216Zm109.66-93.66-40-40a8,8,0,0,0-11.32,11.32L204.69,120H112a8,8,0,0,0,0,16h92.69l-26.35,26.34a8,8,0,0,0,11.32,11.32l40-40A8,8,0,0,0,229.66,122.34Z', null]
    ].forEach(([d, opacity]) => {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      if (opacity) path.setAttribute('opacity', opacity);
      svg.appendChild(path);
    });
    return svg;
  }

  /**
   * Signed in → the navbar's "Sign In" becomes a chip with the user's initials, name and role that
   * opens their dashboard, plus a sign-out button. Signed out → nothing changes.
   */
  function initAuthNav() {
    const user = currentUser();
    if (!user || !ROLE_LABEL[user.role]) return;
    const root = /\/(pages|candidate|hr|company|admin)\//.test(location.pathname) ? '../' : '';
    const dash = `${root}${user.role}/dashboard.html`;
    document.querySelectorAll('[data-nav-signin]').forEach(link => {
      link.href = dash;
      link.classList.add('sa-user');
      link.setAttribute('aria-label', `Open my ${ROLE_LABEL[user.role]} dashboard (signed in as ${user.name || user.email})`);
      link.textContent = '';
      const av = document.createElement('span');
      av.className = 'sa-user__avatar';
      av.textContent = String(user.avatar || (user.name || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2)).toUpperCase();
      const who = document.createElement('span');
      who.className = 'sa-user__who';
      const name = document.createElement('span');
      name.className = 'sa-user__name';
      name.textContent = (user.name || user.email).split(' ')[0];
      const role = document.createElement('span');
      role.className = 'sa-user__role';
      role.textContent = ROLE_LABEL[user.role];
      who.append(name, role);
      link.append(av, who);
      const out = document.createElement('button');
      out.type = 'button';
      out.className = 'sa-user__out';
      out.setAttribute('data-logout', '');
      out.setAttribute('aria-label', 'Sign out');
      out.title = 'Sign out';
      out.appendChild(signOutIcon());
      link.after(out);
    });
  }

  /** Sticky navbar shrinks slightly and gains a shadow once the page scrolls. */
  function initStickyHeader() {
    const header = document.getElementById('sa-header');
    if (!header) return;
    let ticking = false;
    const update = () => { header.classList.toggle('is-scrolled', window.scrollY > 24); ticking = false; };
    window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    update();
  }

  /** Fade out the page preloader as soon as the DOM is usable (CSS also hides it on its own). */
  function hidePreloader() {
    const pre = document.getElementById('ov-preloader');
    if (!pre) return;
    pre.classList.add('ov-preloader--done');
    setTimeout(function () { pre.remove(); }, 400);
  }

  function init() { hidePreloader(); initMenuToggle(); initDropdown(); initStickyHeader(); initAuthNav(); initSidebar(); initBackBar(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.OfferVaultNav = { hidePreloader: hidePreloader, currentUser };
})();
