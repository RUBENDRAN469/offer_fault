/**
 * @fileoverview Browser E2E (real Chrome): sign-up → login, HR issues offer with pre-scan,
 * candidate sees salary band + reports fraud with evidence, public ORN verify, admin confirms
 * fraud → blacklist, company appeals, admin upholds → delisted, privacy export + erasure,
 * theme / text-size controls, Privacy link in footer (not top nav). Zero console errors.
 */
'use strict';

const { assert, describe, run } = require('../helpers');
const { start, watch } = require('../browser');

let env; let ctx; let page; let errors;
const go = async p => { await page.goto(env.base + p); await page.waitForTimeout(400); };
async function demoLogin(role) {
  await go('/pages/demo.html');
  await page.click(`.role-tile[data-demo-role="${role}"]`);
  await page.waitForURL(`**/${role}/dashboard.html`);
  await page.waitForTimeout(500);
}

describe('Sign up → sign in', async () => {
  await go('/pages/signup.html');
  await page.fill('#name', 'Meera Nair');
  await page.fill('#email', 'meera.e2e@example.com');
  await page.fill('#password', 'StrongPassw0rd!2026');
  await page.fill('#confirm-password', 'StrongPassw0rd!2026');
  const terms = await page.$('input[type="checkbox"][required], #terms, #agree-terms');
  if (terms) await terms.check();
  await page.click('#signup-btn');
  await page.waitForTimeout(1500);
  const url = page.url();
  assert('signup succeeds and leaves signup page', !url.endsWith('/signup.html') || (await page.textContent('#auth-success')).length > 0, url);
  await page.evaluate(() => window.OfferVaultState.set('currentUser', null));
  await go('/pages/login.html');
  await page.fill('#email', 'meera.e2e@example.com');
  await page.fill('#password', 'StrongPassw0rd!2026');
  await page.click('#login-btn');
  await page.waitForURL('**/candidate/dashboard.html', { timeout: 8000 });
  assert('new account logs in to candidate dashboard', page.url().includes('/candidate/dashboard.html'));
  await page.evaluate(() => window.OfferVaultState.set('currentUser', null));
});

describe('HR issues an offer with risk pre-scan', async () => {
  await demoLogin('hr');
  await page.fill('#candidate-email', 'candidate@demo.com');
  await page.fill('#candidate-name', 'Arjun Sharma');
  await page.fill('#role-title', 'Backend Engineer E2E');
  await page.fill('#ctc-lpa', '14');
  await page.fill('#joining-date', '2027-01-15');
  await page.fill('#probation-months', '12');
  await page.check('#has-joining-bonus');
  await page.click('#pre-scan-btn');
  const preview = await page.$eval('#naitei-preview', e => ({ h: e.getBoundingClientRect().height, t: e.textContent }));
  assert('pre-scan result is visible (not clipped)', preview.h > 80 && /LONG_PROBATION/.test(preview.t) && /JOINING_BONUS_CLAWBACK/.test(preview.t));
  await page.click('#issue-offer-form button[type=submit]');
  await page.waitForTimeout(2000);
  const row = await page.$$eval('#offers-tbody tr', rows => rows.map(r => r.textContent).find(t => t.includes('Backend Engineer E2E')) || '');
  const orn = (row.match(/ORN-\d{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/) || [])[0];
  assert('offer appears with an ORN', Boolean(orn), row);
  assert('pipeline shows salary band', /₹10–15 LPA/.test(row));
  env.orn = orn;
  for (const [sel, v] of [['#candidate-email', 'candidate@demo.com'], ['#candidate-name', 'Arjun Sharma'], ['#role-title', 'Backend Engineer E2E'], ['#ctc-lpa', '14'], ['#joining-date', '2027-01-15']]) await page.fill(sel, v);
  await page.click('#issue-offer-form button[type=submit]');
  await page.waitForTimeout(500);
  const toast = await page.$$eval('.toast', t => t.map(x => x.textContent).join(' '));
  assert('duplicate offer (same terms) blocked', /Duplicate offer/.test(toast), toast);
  await page.waitForTimeout(1200);
});

describe('Candidate sees band, reports fraud with evidence', async () => {
  await demoLogin('candidate');
  const t = await page.textContent('#offers-tbody');
  assert('new offer visible to candidate', t.includes('Backend Engineer E2E'));
  assert('no exact CTC (14 LPA / 1400000) shown', !/1400000|14 LPA|₹14/.test(t));
  await page.click('#report-fraud-btn');
  await page.fill('#fraud-company', 'QuickJobs Pvt Ltd');
  await page.fill('#fraud-desc', 'Asked for a ₹15,000 security deposit before joining.');
  await page.fill('#fraud-evidence', 'short');
  await page.click('#fraud-form button[type=submit]');
  await page.waitForTimeout(300);
  const reports = await page.evaluate(() => (window.OfferVaultState.get('fraudReports') || []).filter(r => r.reportedCompany === 'QuickJobs Pvt Ltd').length);
  assert('report without real evidence is refused', reports === 0);
  await page.fill('#fraud-evidence', 'Email from hr@quickjobs.example on 2 Nov asking for UPI payment.');
  await page.setInputFiles('#fraud-file', { name: 'proof.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex') });
  await page.click('#fraud-form button[type=submit]');
  await page.waitForTimeout(700);
  const rep = await page.evaluate(() => (window.OfferVaultState.get('fraudReports') || []).find(r => r.reportedCompany === 'QuickJobs Pvt Ltd'));
  assert('evidence-backed report stored with file SHA-256', rep && /^[0-9a-f]{64}$/.test(rep.evidenceFileHash || ''));
  await page.setInputFiles('#fraud-file', { name: 'fake.pdf', mimeType: 'application/pdf', buffer: Buffer.from('MZ-not-a-pdf') });
  const bad = await page.evaluate(async () => window.OfferVaultAppeals.validateFile(document.getElementById('fraud-file').files[0]));
  assert('spoofed file type rejected', Boolean(bad), String(bad));
});

describe('Public verification (no login)', async () => {
  await page.evaluate(() => window.OfferVaultState.set('currentUser', null));
  await go('/pages/verification.html');
  await page.fill('#orn-input', env.orn || 'ORN-2024-TECH-0001-XJ7K');
  await page.click('#orn-form button[type=submit]');
  await page.waitForTimeout(1200);
  const r = await page.$eval('#orn-result', e => ({ h: e.getBoundingClientRect().height, t: e.textContent }));
  assert('ORN verified panel visible', r.h > 100 && /ORN Verified/.test(r.t));
  assert('band shown, not "—"', /₹10–15 LPA/.test(r.t));
  await page.fill('#orn-input', 'ORN-2026-NONE-AAAA-BBBB');
  await page.click('#orn-form button[type=submit]');
  await page.waitForTimeout(1000);
  assert('unknown ORN reported as not found', /not found|No offer|Not Found/i.test(await page.textContent('#orn-result')));
});

describe('Admin confirms fraud → blacklist → company appeal → admin upholds', async () => {
  await demoLogin('admin');
  const card = page.locator('#fraud-list .card, #fraud-list > div').filter({ hasText: 'QuickJobs Pvt Ltd' }).first();
  assert('report shows evidence to admin', (await card.textContent()).includes('Evidence:'));
  await card.getByRole('button', { name: /Add to Blacklist/i }).first().click();
  await page.waitForTimeout(500);
  const bl = await page.evaluate(() => (window.OfferVaultState.get('blacklist') || []).map(b => b.companyName));
  assert('company added to blacklist', bl.includes('QuickJobs Pvt Ltd'));
  await demoLogin('company');
  await go('/pages/blacklist.html');
  await page.selectOption('#appeal-company', 'QuickJobs Pvt Ltd');
  await page.fill('#appeal-statement', 'That domain is not ours; we never ask candidates for deposits.');
  await page.fill('#appeal-evidence', 'WHOIS record of quickjobs.example and our HR policy document.');
  await page.click('#appeal-form button[type=submit]');
  await page.waitForTimeout(600);
  const row = await page.$$eval('#blacklist-tbody tr', rows => rows.map(r => r.textContent).find(t => t.includes('QuickJobs')) || '');
  assert('listing shows "Under appeal"', /Under appeal/.test(row));
  await demoLogin('admin');
  await page.locator('#appeals-list').getByRole('button', { name: /Uphold/ }).first().click();
  await page.waitForTimeout(400);
  const bl2 = await page.evaluate(() => (window.OfferVaultState.get('blacklist') || []).map(b => b.companyName));
  assert('upheld appeal delists company', !bl2.includes('QuickJobs Pvt Ltd'));
  const audit = await page.evaluate(() => (window.OfferVaultState.get('auditLog') || []).map(a => a.action));
  assert('appeal decisions recorded in audit log', audit.includes('APPEAL_FILED') && audit.includes('APPEAL_UPHELD'));
});

describe('Agents (Offer Check + Fraud Triage)', async () => {
  await demoLogin('candidate');
  await page.click('#offer-agent [data-agent-run]');
  await page.waitForSelector('#offer-agent .agent-card');
  const cards = await page.$$eval('#offer-agent .agent-card', cs => cs.map(c => c.textContent));
  assert('Offer Check Agent reviews every candidate offer', cards.length >= 2, String(cards.length));
  assert('agent gives a verdict with score and reasons', cards.every(t => /(Safe|Review|High risk) · \d+\/100/.test(t)));
  assert('agent shows its step-by-step trace', (await page.$$('#offer-agent .agent-card__trace li')).length >= 5);
  await demoLogin('admin');
  await page.click('#triage-agent [data-agent-run]');
  await page.waitForSelector('#triage-agent .agent-card');
  const triage = await page.$$eval('#triage-agent .agent-card', cs => cs.map(c => c.textContent));
  assert('Fraud Triage Agent ranks the strongest report first', /QuickHire Jobs/.test(triage[0]) && /High priority/.test(triage[0]), triage[0]);
  assert('weak report is told to bring more evidence', triage.some(t => /SkyLine Careers/.test(t) && /request more evidence/i.test(t)));
  assert('triage leaves the decision to the admin', triage.every(t => /you make the final decision/.test(t)));
});

describe('Rich demo data + extra demo accounts', async () => {
  const st = await page.evaluate(() => ({ users: window.OfferVaultState.get('users').length, statuses: [...new Set(window.OfferVaultState.get('offers').map(o => o.status))] }));
  assert('10 demo accounts across all roles', st.users >= 10, String(st.users));
  assert('offers cover every lifecycle stage', ['pending', 'accepted', 'pre-joining', 'joined', 'delayed', 'declined', 'revoked'].every(x => st.statuses.includes(x)), st.statuses.join(','));
  await page.evaluate(() => window.OfferVaultState.set('currentUser', null));
  await go('/pages/demo.html');
  await page.click('button[data-demo-email="meera@demo.com"]');
  await page.waitForURL('**/candidate/dashboard.html');
  await page.waitForTimeout(500);
  const name = await page.textContent('.sidebar__user-name, .sidebar__user');
  assert('second candidate account signs in from the demo table', /Meera Nair/.test(name), name);
  await demoLogin('company');
  const rows = await page.$$eval('#pipeline-tbody tr, #offers-tbody tr, table tbody tr', r => r.length);
  assert('company pipeline shows its offers', rows >= 4, String(rows));
  await page.evaluate(() => window.OfferVaultState.set('currentUser', null));
});

describe('Privacy: export + erasure', async () => {
  await demoLogin('candidate');
  await go('/pages/privacy.html');
  await page.click('#tab-btn-rights');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }).catch(() => null), page.click('#export-btn')]);
  assert('data export downloads JSON', dl && /\.json$/.test(dl.suggestedFilename()));
  await page.click('#tab-btn-data');
  await page.click('#delete-account-btn');
  await page.waitForTimeout(500);
  const st = await page.evaluate(() => ({
    user: window.OfferVaultState.get('currentUser'),
    stillThere: (window.OfferVaultState.get('users') || []).some(u => u.email === 'candidate@demo.com'),
    offers: (window.OfferVaultState.get('offers') || []).filter(o => o.candidateEmail === 'candidate@demo.com' || o.candidateId === 'u1').length,
  }));
  assert('erasure logs out and removes account', st.user === null && !st.stillThere);
  assert('offers pseudonymised (no personal link remains)', st.offers === 0);
});

describe('Navigation, theme, text size', async () => {
  await go('/index.html');
  const topNav = await page.$$eval('#nav-menu > li > a, #nav-menu > li > button', a => a.map(x => x.textContent.trim()));
  assert('top bar is Home · About · Services · Prices · Pages · Contact', ['Home', 'About', 'Services', 'Prices', 'Pages', 'Contact'].every((l, i) => topNav[i] === l), topNav.join('|'));
  assert('Privacy link present in footer', await page.$('footer a[href$="privacy.html"]') !== null);
  const before = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  await page.click('#theme-toggle');
  const after = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  assert('theme toggle switches theme', before !== after);
  const fs0 = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
  await page.click('#font-size-toggle');
  const fs1 = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
  assert('A+ increases text size', parseFloat(fs1) > parseFloat(fs0));
  await go('/pages/demo.html');
  const vw = await page.$eval('.video-box', e => e.getBoundingClientRect().width);
  assert('demo video constrained (≤ 860px)', vw <= 861, String(vw));
});

describe('UI helpers (busy state, render cache, hash memo)', async () => {
  await go('/pages/verification.html');
  const r = await page.evaluate(async () => {
    const UI = window.OfferVaultUI;
    const btn = document.createElement('button'); btn.textContent = 'Go'; document.body.appendChild(btn);
    let release; let runs = 0;
    const p1 = UI.withBusy(btn, () => { runs += 1; return new Promise(res => { release = res; }); }, 'Busy…');
    const during = { text: btn.textContent, disabled: btn.disabled, aria: btn.getAttribute('aria-busy') };
    const second = await UI.withBusy(btn, async () => { runs += 1; });
    release('done');
    const result = await p1;
    const after = { text: btn.textContent, disabled: btn.disabled, aria: btn.getAttribute('aria-busy') };
    let failed = false;
    await UI.withBusy(btn, async () => { throw new Error('x'); }).catch(() => { failed = true; });
    const div = document.createElement('div'); let renders = 0;
    const draw = () => { renders += 1; };
    UI.renderIfChanged(div, { a: 1 }, draw); UI.renderIfChanged(div, { a: 1 }, draw); UI.renderIfChanged(div, { a: 2 }, draw);
    const V = window.OfferVaultVerification;
    const h1 = await V.sha256('abc'); const h2 = await V.sha256('abc');
    return { during, second, runs, result, after, failedRestored: failed && !btn.disabled, renders, h1, same: h1 === h2 };
  });
  assert('withBusy disables + labels the button while working', r.during.text === 'Busy…' && r.during.disabled && r.during.aria === 'true');
  assert('withBusy ignores a double click', r.second === undefined && r.runs === 1);
  assert('withBusy restores the button and returns the result', r.after.text === 'Go' && !r.after.disabled && r.after.aria === null && r.result === 'done');
  assert('withBusy restores the button even when the action throws', r.failedRestored);
  assert('renderIfChanged skips identical data (2 renders for 3 calls)', r.renders === 2);
  assert('memoised SHA-256 is correct and stable', r.h1 === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' && r.same);
});

describe('v6 UX: menus, agents page, help chatbot, automatic scanners', async () => {
  await go('/index.html');
  await page.evaluate(() => { window.OfferVaultState.reset(); window.OfferVaultState.set('currentUser', null); });
  await go('/index.html');
  const labels = await page.$$eval('#nav-pages .nav-dd__title', a => a.map(x => x.textContent.trim()));
  assert('Pages menu lists every tool in plain language', ['Check an Offer', 'A11y Lens', 'AI Agents', 'Scam Alerts', 'Public Stats', 'Try Demo'].every(l => labels.includes(l)), labels.join('|'));
  assert('preloader is removed once the page is ready', await page.$('#ov-preloader') === null);
  assert('theme toggle uses SVG icons, not emoji', await page.$('#theme-toggle svg.ico') !== null && !/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(await page.textContent('#theme-toggle')));

  await go('/pages/agents.html');
  await page.waitForSelector('#fraud-triage-output .agent-card', { timeout: 5000 });
  assert('agents page ranks the fraud queue automatically', (await page.$$('#fraud-triage-output .agent-card')).length > 0);
  await page.fill('#agent-orn', 'orn-2024-fake-0099-zz0z');
  await page.waitForSelector('#offer-check-output .agent-card', { timeout: 5000 });
  const verdict = await page.textContent('#offer-check-output');
  assert('Offer Check Agent runs automatically on a complete ORN (no button)', /high|risk|scam|blacklist/i.test(verdict), verdict.slice(0, 120));

  await page.click('.ov-help__fab');
  await page.fill('#ov-help-input', 'they are asking me to pay a registration fee');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  const bot = await page.$$eval('.ov-help__msg', m => m.map(x => x.textContent).join(' '));
  assert('help assistant answers a fee-scam question from its knowledge base', /fee/i.test(bot) && /(never|scam|report)/i.test(bot));
  await page.fill('#ov-help-input', 'check ORN-2024-TECH-0001-XJ7K');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  const bot2 = await page.$$eval('.ov-help__msg', m => m[m.length - 1].textContent);
  assert('help assistant runs the Offer Check Agent on a pasted ORN', /ORN-2024-TECH-0001-XJ7K/.test(bot2), bot2.slice(0, 120));
  await page.keyboard.press('Escape');

  await go('/pages/verification.html');
  await page.fill('#orn-input', 'ORN-2024-TECH-0001-XJ7K');
  await page.waitForFunction(() => /TechCorp/.test(document.getElementById('orn-result').textContent), null, { timeout: 5000 }).catch(() => {});
  assert('ORN lookup runs automatically once the number is complete', /ORN Verified[\s\S]*TechCorp/.test(await page.textContent('#orn-result')));
  await page.evaluate(() => window.OfferVaultUI.toast('Please paste some text first.', 'error', 60000));
  await page.click('.toast__close');
  await page.waitForTimeout(400);
  assert('toast close (×) removes the toast', (await page.$$('.toast')).length === 0);

  await demoLogin('candidate');
  await page.click('.sidebar a[href="#consent"]');
  const active = await page.waitForFunction(() => {
    const a = document.querySelector('.sidebar a[href="#consent"]');
    const top = document.getElementById('consent').getBoundingClientRect().top;
    return a.classList.contains('sidebar__link--active') && a.getAttribute('aria-current') === 'location' && top < window.innerHeight / 2;
  }, null, { timeout: 5000 }).then(() => true, () => false);
  assert('dashboard sidebar link scrolls to and highlights its section', active);
  await page.click('.sidebar a[href="../pages/blacklist.html"]');
  await page.waitForURL('**/pages/blacklist.html');
  await page.waitForTimeout(300);
  const back = await page.$('.back-bar a[href*="candidate/dashboard.html"]');
  assert('Scam Alerts opened from the dashboard sidebar shows "Back to my dashboard"', back !== null);
  await go('/index.html');
  assert('home page never shows the dashboard back bar', await page.$('.back-bar') === null);
  await go('/pages/transparency.html');
  assert('public pages opened directly do not show the back bar', await page.$('.back-bar') === null);
  await page.evaluate(() => window.OfferVaultState.set('currentUser', null));
});

describe('Redesign: navbar, hero, pages, motion', async () => {
  await page.setViewportSize({ width: 1366, height: 860 });
  await go('/index.html');
  await page.evaluate(() => { localStorage.removeItem('offervault_display'); localStorage.removeItem('ov_hero_variant'); });
  await go('/index.html');
  await page.click('#nav-pages-btn');
  await page.waitForTimeout(300);
  assert('Pages dropdown opens with aria-expanded', await page.getAttribute('#nav-pages-btn', 'aria-expanded') === 'true' && await page.isVisible('#nav-pages a[href$="a11y-lens.html"]'));
  await page.keyboard.press('Escape');
  assert('Escape closes the Pages dropdown', await page.getAttribute('#nav-pages-btn', 'aria-expanded') === 'false');
  await page.mouse.wheel(0, 900); await page.waitForTimeout(700);
  assert('navbar shrinks with a shadow after scrolling', await page.$eval('#sa-header', h => h.classList.contains('is-scrolled')));
  assert('hero headline is revealed word by word', (await page.$$('#hero-title .sa-word')).length >= 6);
  assert('hero has the curved wave and floating doodles', await page.$('.sa-hero .sa-wave__fill[data-morph]') !== null && (await page.$$('.sa-hero .sa-doodle')).length >= 4);
  await page.click('[data-variant-btn="sphere"]');
  assert('hero switches to the chrome-sphere variant', await page.getAttribute('[data-hero]', 'data-variant') === 'sphere' && await page.isVisible('.sa-sphere'));
  await page.click('[data-variant-btn="lineart"]');
  assert('GSAP + ScrollTrigger + Lenis loaded from our own origin', await page.evaluate(() => Boolean(window.gsap && window.ScrollTrigger && window.Lenis)));
  assert('service cards: Data Analysis, Optimization, Content Tracking, Risk Management', (await page.$$eval('.sa-card__tag', t => t.map(x => x.textContent.trim().toLowerCase()))).join('|') === 'data analysis|optimization|content tracking|risk management');
  assert('navbar has Sign In next to Get a Demo', await page.isVisible('#nav-signin') && /login\.html$/.test(await page.getAttribute('#nav-signin', 'href')));
  assert('one-click persona bar links to every role demo', (await page.$$eval('.sa-persona a', as => as.map(a => a.getAttribute('href')).filter(h => /role=(candidate|hr|company|admin)&go=1/.test(h)).length)) === 4);
  assert('home has no pricing table or product video (each lives on its own page)', !(await page.$('[data-billing]')) && !(await page.$('.sa-play')));
  assert('home warns about the six scam signs', (await page.$$('.sa-flag')).length === 6);
  assert('footer shows © 2026 OfferVault', /© 2026 OfferVault/.test(await page.textContent('footer.sa-footer')));
  assert('home links new visitors to the step-by-step guide', await page.isVisible('.sa-hero__guide'));
  await go('/pages/pricing.html');
  await page.click('[data-billing="annual"]');
  assert('annual billing switch updates prices', (await page.textContent('.sa-price--featured [data-price-monthly]')).trim() === '₹3,999');
  await go('/pages/services.html');
  await page.click('.sa-play');
  assert('play button starts the product tour video', await page.$eval('.sa-media', m => m.classList.contains('is-playing')));
  assert('services page explains what each role gets', (await page.$$('.sa-role')).length === 4);
  await go('/pages/about.html');
  assert('inner pages have a breadcrumb back to Home', await page.$('.sa-crumbs a[href$="index.html"]') !== null);
  for (const p of ['about', 'services', 'pricing', 'contact', 'a11y-lens']) {
    await go(`/pages/${p}.html`);
    const ok = await page.$('#sa-header .navbar__link.active, #sa-header .nav-dd__btn.active') !== null && await page.$('footer.sa-footer') !== null && await page.$('h1') !== null;
    assert(`${p}.html: shared navbar (current page highlighted), h1 and footer`, ok);
  }
  await go('/pages/contact.html');
  await page.fill('#c-name', 'Asha'); await page.fill('#c-email', 'asha@example.com'); await page.fill('#c-msg', 'Please demo OfferVault for our placement cell.');
  await page.click('#contact-form button[type="submit"]');
  assert('contact form confirms the message', /Thanks, Asha/.test(await page.textContent('#contact-status')));
  await page.setViewportSize({ width: 390, height: 844 });
  await go('/index.html');
  await page.click('#nav-toggle');
  assert('mobile: hamburger opens the menu', await page.isVisible('#nav-menu a[href$="about.html"]'));
  await page.setViewportSize({ width: 1366, height: 860 });
});

describe('HR verification (anti-impersonation)', async () => {
  await go('/pages/demo.html');
  await page.click('[data-demo-email="kiran.hr@demo.com"]');
  await page.waitForURL('**/hr/dashboard.html'); await page.waitForTimeout(500);
  assert('unverified HR sees the verification banner with failed checks', /Waiting for verification/.test(await page.textContent('#hr-verify-status')) && (await page.$$('#hr-verify-status .is-bad')).length >= 2);
  assert('unverified HR cannot use the issue form', await page.$eval('#candidate-email', e => e.disabled));
  assert('dashboard has a footer with site links', await page.$('.sa-dash-footer a[href$="verification.html"]') !== null);
  await demoLogin('admin');
  await go('/admin/dashboard.html#hr-verification');
  assert('admin HR queue lists pending recruiters first', /Waiting for verification/.test(await page.textContent('#hrv-list .hrv-card:first-child')));
  await page.fill('#hrv-note-u12', 'Gmail address and invalid CIN');
  await page.click('button[aria-label="Reject Kiran Das"]');
  assert('admin rejects an impersonator', /Verification refused/.test(await page.textContent('#hrv-list')));
  await demoLogin('company');
  assert('company sees its own HR team', (await page.$$('#hr-team-list .hrv-card')).length >= 1);
  await go('/pages/verification.html');
  await page.fill('#recruiter-email', 'priya.mehra@techcorp.in'); await page.waitForTimeout(600);
  assert('public recruiter check: verified HR', /Verified recruiter/.test(await page.textContent('#recruiter-result')));
  await page.fill('#recruiter-email', 'someone.hr@gmail.com'); await page.waitForTimeout(600);
  assert('public recruiter check warns about webmail strangers', /free email address/.test(await page.textContent('#recruiter-result')));
  await go('/index.html');
  assert('signed-in user chip replaces Sign In in the navbar', await page.$('.sa-user') !== null);
});

describe('A11y Lens', async () => {
  await go('/pages/a11y-lens.html?sample');
  await page.waitForFunction(() => document.getElementById('lens-score-num').textContent.trim() !== '–', null, { timeout: 8000 }).catch(() => {});
  const score = Number(await page.textContent('#lens-score-num'));
  assert('sample page is scanned automatically and scored 0–100', score >= 0 && score < 60, String(score));
  assert('every colour pair is graded with three colour-blindness checks', (await page.$$('#lens-table tr')).length >= 6);
  assert('fixed palette CSS is generated', /:root \{/.test(await page.textContent('#lens-css-out')));
  await page.waitForTimeout(800);
  const orig = page.frame({ name: 'lens-original' });
  assert('original preview renders the page in a sandboxed frame', orig && /Spring Hiring Drive/.test(await orig.textContent('body')) && await page.getAttribute('#lens-frame-original', 'sandbox') === '');
  await page.click('[data-mode="protanopia"]'); await page.waitForTimeout(900);
  const sim = page.frame({ name: 'lens-sim' });
  assert('protanopia view applies the colour matrix inside the preview', sim && /feColorMatrix/.test(await sim.content()));
  await page.click('[data-mode="dyslexia"]'); await page.waitForTimeout(900);
  const dys = page.frame({ name: 'lens-sim' });
  assert('dyslexia view scrambles the text', dys && !/Freshers and experienced candidates welcome/.test(await dys.textContent('body')));
  await page.fill('#lens-pal-name', 'E2E palette');
  await page.click('#lens-save'); await page.waitForTimeout(800);
  assert('palette is saved and listed', /E2E palette/.test(await page.textContent('#lens-palettes')));
  assert('scan appears in Recent scans', /Pasted HTML\/CSS/.test(await page.textContent('#lens-scans')));
  await page.click('#lens-tab-url');
  await page.fill('#lens-url', 'http://169.254.169.254/latest/meta-data/');
  await page.click('#lens-url-form button[type="submit"]'); await page.waitForTimeout(800);
  assert('private / metadata URLs are refused with a clear message', /private or local network/.test(await page.textContent('#lens-status')));
});

describe('Console', async () => {
  assert('no console / runtime errors during the whole journey', errors.length === 0, errors.slice(0, 5).join(' ; '));
});

(async () => {
  env = await start();
  ctx = await env.browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  page = await ctx.newPage();
  errors = watch(page);
  await run('OfferVault — Browser E2E');
})().finally(() => env && env.close());
