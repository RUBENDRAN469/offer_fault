/**
 * @fileoverview Shared site chrome: injects the navbar (scripts/partials/header.html) and
 * footer (scripts/partials/footer.html) into every public page, between
 * <!-- ov:header --> / <!-- ov:footer --> markers, and marks the current page's link.
 * Dashboards keep their sidebar layout and get the compact footer (partials/footer-dashboard.html). Runs as the first step
 * of `npm run build`; edit the partials, never the copies inside the pages.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const FRONT = path.join(__dirname, '..', 'frontend');
const PARTIALS = path.join(__dirname, 'partials');
const DROPDOWN = ['verification', 'a11y-lens', 'agents', 'blacklist', 'transparency', 'demo', 'privacy', 'login'];

/** Public pages that use the shared navbar + footer (login/signup keep their split auth layout). */
function publicPages() {
  const inner = fs.readdirSync(path.join(FRONT, 'pages'))
    .filter(f => f.endsWith('.html') && !['login.html', 'signup.html'].includes(f))
    .map(f => `pages/${f}`);
  return ['index.html', ...inner];
}

/**
 * Fill a partial for one page.
 * @param {string} tpl partial HTML with {{root}} / {{pages}} placeholders
 * @param {string} page e.g. "index.html" or "pages/about.html"
 * @returns {string}
 */
function render(tpl, page) {
  const nested = page.includes('/');
  const key = path.basename(page, '.html');
  let html = tpl.replace(/\{\{root\}\}/g, nested ? '../' : '').replace(/\{\{pages\}\}/g, nested ? '' : 'pages/');
  html = html.replace(new RegExp(`(class="(navbar__link|nav-dd__link))" data-nav="${key}"`, 'g'), '$1 active" data-nav="' + key + '" aria-current="page"');
  if (DROPDOWN.includes(key)) html = html.replace('class="navbar__link nav-dd__btn"', 'class="navbar__link nav-dd__btn active"');
  return html;
}

/**
 * Replace the marked block, or (first run) the legacy element, with the rendered partial.
 * @returns {string}
 */
function inject(html, name, legacyRe, content) {
  const block = `<!-- ov:${name} -->\n  ${content}\n  <!-- /ov:${name} -->`;
  const marked = new RegExp(`<!-- ov:${name} -->[\\s\\S]*?<!-- /ov:${name} -->`);
  if (marked.test(html)) return html.replace(marked, () => block);
  if (legacyRe.test(html)) return html.replace(legacyRe, () => block);
  throw new Error(`No ${name} slot found`);
}

const DASHBOARDS = ['candidate', 'hr', 'company', 'admin'].map(r => `${r}/dashboard.html`);

function run() {
  const header = fs.readFileSync(path.join(PARTIALS, 'header.html'), 'utf8').trim();
  const footer = fs.readFileSync(path.join(PARTIALS, 'footer.html'), 'utf8').trim();
  const dashFooter = fs.readFileSync(path.join(PARTIALS, 'footer-dashboard.html'), 'utf8').trim();
  DASHBOARDS.forEach(page => {
    const file = path.join(FRONT, page);
    let html = fs.readFileSync(file, 'utf8');
    // first run: slot the footer in just before </main>; later runs refresh the marked block
    if (!/<!-- ov:dashfooter -->/.test(html)) html = html.replace(/(\n\s*)<\/main>/, '$1  <!-- ov:dashfooter -->\n      <!-- /ov:dashfooter -->$1</main>');
    html = inject(html, 'dashfooter', /$^/, dashFooter);
    fs.writeFileSync(file, html);
  });
  const pages = publicPages();
  pages.forEach(page => {
    const file = path.join(FRONT, page);
    let html = fs.readFileSync(file, 'utf8');
    html = inject(html, 'header', /<nav class="navbar"[\s\S]*?<\/nav>/, render(header, page));
    html = inject(html, 'footer', /<footer class="footer[^"]*"[\s\S]*?<\/footer>/, render(footer, page));
    // motion / colour / hover layer: loaded without blocking first paint (display.js switches media to all)
    if (!/css\/pages\/fx(\.min)?\.css/.test(html)) {
      html = html.replace(/(<link rel="stylesheet" href="((?:\.\.\/)?)css\/saas(?:\.min)?\.css[^"]*">)/, '$1\n  <link rel="stylesheet" href="$2css/pages/fx.css" media="print" data-async-css>');
    }
    fs.writeFileSync(file, html);
  });
  return pages.length;
}

if (require.main === module) process.stdout.write(`Layout applied to ${run()} pages\n`);
module.exports = { run, render, publicPages };
