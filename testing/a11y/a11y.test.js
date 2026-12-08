/**
 * @fileoverview Accessibility: axe-core (WCAG 2.1 A/AA rules) on every page, signed-out and
 * signed-in, in light + dark theme, desktop + mobile viewport. Also asserts zero console errors,
 * a <meta name="description">, a favicon, lang attribute and no horizontal overflow on mobile.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { assert, describe, run } = require('../helpers');
const { start, watch } = require('../browser');

const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const PUBLIC = ['/index.html', '/pages/about.html', '/pages/services.html', '/pages/pricing.html', '/pages/contact.html', '/pages/a11y-lens.html', '/pages/agents.html', '/pages/demo.html', '/pages/verification.html', '/pages/transparency.html', '/pages/blacklist.html', '/pages/privacy.html', '/pages/login.html', '/pages/signup.html'];
const ROLES = ['candidate', 'hr', 'company', 'admin'];
const VIEWPORTS = { desktop: { width: 1366, height: 860 }, mobile: { width: 390, height: 844 } };

let env;
async function check(label, url, { role, theme, vp }) {
  // bypassCSP only lets the test inject axe-core; the page itself still runs under the strict CSP
  const ctx = await env.browser.newContext({ viewport: VIEWPORTS[vp], isMobile: vp === 'mobile', hasTouch: vp === 'mobile', bypassCSP: true, reducedMotion: 'reduce' });
  await ctx.addInitScript(t => { try { localStorage.setItem('offervault_display', JSON.stringify({ theme: t, fontSize: 'default' })); } catch (e) { /* ignore */ } }, theme);
  const page = await ctx.newPage();
  const errors = watch(page);
  if (role) {
    await page.goto(`${env.base}/pages/demo.html`);
    await page.click(`.role-tile[data-demo-role="${role}"]`);
    await page.waitForURL(`**/${role}/dashboard.html`);
  } else {
    await page.goto(env.base + url);
  }
  await page.waitForTimeout(700);
  await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}[data-reveal]{opacity:1!important;transform:none!important}' });
  await page.evaluate(() => document.querySelectorAll('[data-reveal]').forEach(e => e.classList.add('revealed', 'is-visible')));
  await page.waitForTimeout(150);
  await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async () => {
    const res = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, resultTypes: ['violations'] });
    return res.violations.map(v => `${v.id}(${v.nodes.length}): ${v.nodes.slice(0, 2).map(n => n.target.join(' ')).join(' | ')}`);
  });
  const meta = await page.evaluate(() => ({
    desc: !!document.querySelector('meta[name="description"]')?.content,
    icon: !!document.querySelector('link[rel~="icon"]'),
    lang: !!document.documentElement.lang,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  }));
  assert(`${label} — axe: 0 WCAG A/AA violations`, r.length === 0, r.join(' ; '));
  assert(`${label} — no console errors`, errors.length === 0, errors.join(' ; '));
  assert(`${label} — meta description, favicon, lang`, meta.desc && meta.icon && meta.lang);
  if (vp === 'mobile') assert(`${label} — no horizontal scroll on mobile`, meta.overflow <= 1, `${meta.overflow}px`);
  await ctx.close();
}

describe('Public pages', async () => {
  for (const vp of Object.keys(VIEWPORTS)) for (const theme of ['light', 'dark']) for (const u of PUBLIC) {
    await check(`${u} [${vp}/${theme}]`, u, { theme, vp });
  }
});
describe('Signed-in dashboards', async () => {
  for (const vp of Object.keys(VIEWPORTS)) for (const theme of ['light', 'dark']) for (const role of ROLES) {
    await check(`${role} dashboard [${vp}/${theme}]`, null, { role, theme, vp });
  }
});
describe('Static checks', async () => {
  const front = path.join(__dirname, '..', '..', 'frontend');
  assert('favicon.ico exists', fs.existsSync(path.join(front, 'favicon.ico')));
  const css = fs.readFileSync(path.join(front, 'css', 'theme.css'), 'utf8');
  assert('reduced-motion respected in CSS', /prefers-reduced-motion|data-reduce-motion/.test(css));
});

(async () => { env = await start(); await run('OfferVault — Accessibility (axe-core, WCAG 2.1 AA)'); })().finally(() => env && env.close());
