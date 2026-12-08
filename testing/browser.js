/**
 * @fileoverview Shared Chrome launcher for browser tests (playwright-core, system Chrome).
 * Set CHROME_PATH to override the browser binary. BASE_URL to test a deployed site.
 */
'use strict';

const fs = require('fs');
const { chromium } = require('playwright-core');
const { server } = require('./server');

const CANDIDATES = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].filter(Boolean);

async function start() {
  const exe = CANDIDATES.find(p => fs.existsSync(p));
  if (!exe) { console.log('SKIP: no Chrome found (set CHROME_PATH)'); process.exit(0); }
  let srv = null;
  let base = process.env.BASE_URL;
  if (!base) {
    srv = server();
    await new Promise(r => srv.listen(0, r));
    base = `http://localhost:${srv.address().port}`;
  }
  const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
  return { browser, base, close: async () => { await browser.close(); if (srv) srv.close(); } };
}

/** Collect console errors + page errors for a page (ignores blocked 3rd-party fonts in sandboxes). */
function watch(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  // 401 = signed-out API probe, 422 = A11y Lens refusing a private URL on purpose
  page.on('console', m => { if (m.type() === 'error' && !/fonts\.g|cdnjs|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|401 \(Unauthorized\)|422 \(Unprocessable Entity\)/.test(m.text() + (m.location().url || ''))) errors.push(`console: ${m.text()} @ ${m.location().url}`); });
  page.on('dialog', d => d.accept());
  return errors;
}

module.exports = { start, watch };
