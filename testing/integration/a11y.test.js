/**
 * @fileoverview Integration tests for the A11y Lens API: scan pasted code, store scans,
 * save and list palettes, render previews with each vision simulation, and URL scans
 * against a local stub site (the SSRF guard is bypassed only for that loopback stub).
 */
'use strict';

const http = require('http');
const { assert, describe, call, run } = require('../helpers');
const a11y = require('../../backend/api/a11y');
const lens = require('../../backend/utils/lens-store');
const S = require('../../backend/utils/security');

const HTML = '<header class="top"><h1>Hiring</h1></header><p class="muted">Grey text</p><p style="color:#c0c0c0">Faint</p>';
const CSS = 'body{color:#222;background:#fff}.top{color:#fff;background:#e74c3c}.muted{color:#aaa}';

describe('Scan pasted code', async () => {
  lens._reset(); S._resetRateLimits();
  const r = await call(a11y, { method: 'POST', url: '/api/a11y/scan', body: { html: HTML, css: CSS } });
  assert('200 with score, grade and summary', r.statusCode === 200 && Number.isInteger(r.body.result.score) && r.body.result.summary.pairs >= 4);
  assert('low-contrast pairs are reported and fixed', r.body.result.summary.failingNormal >= 3 && r.body.result.fixes.length >= 3);
  assert('fixed CSS is returned', /A11y Lens/.test(r.body.result.fixedCss));
  assert('scan is stored with source and score', r.body.scan.kind === 'code' && r.body.scan.source === 'Pasted HTML/CSS' && r.body.scan.score === r.body.result.score);
  const list = await call(a11y, { method: 'GET', url: '/api/a11y/scans' });
  assert('GET /scans lists the stored scan first', list.statusCode === 200 && list.body.scans[0].id === r.body.scan.id);
  const empty = await call(a11y, { method: 'POST', url: '/api/a11y/scan', body: {} });
  assert('empty scan request → 400', empty.statusCode === 400);
  const get = await call(a11y, { method: 'GET', url: '/api/a11y/scan' });
  assert('wrong method → 405', get.statusCode === 405);
});

describe('Palettes', async () => {
  const body = { name: 'Careers site v2', source: 'Pasted HTML/CSS', score: 62, css: ':root{--a11y-text-1:#5c6773}', colors: [{ hex: '#5C6773', role: 'text' }, { hex: '#ffffff', role: 'background' }] };
  const r = await call(a11y, { method: 'POST', url: '/api/a11y/palettes', body });
  assert('201 saves a palette (hex normalised to lower case)', r.statusCode === 201 && r.body.palette.colors[0].hex === '#5c6773' && r.body.palette.score === 62);
  const list = await call(a11y, { method: 'GET', url: '/api/a11y/palettes' });
  assert('GET /palettes returns it', list.body.palettes[0].name === 'Careers site v2');
  const noName = await call(a11y, { method: 'POST', url: '/api/a11y/palettes', body: { ...body, name: '   ' } });
  assert('palette without a name → 400', noName.statusCode === 400);
  const tooMany = await call(a11y, { method: 'POST', url: '/api/a11y/palettes', body: { ...body, colors: Array(30).fill({ hex: '#000000' }) } });
  assert('more than 24 colours → 400', tooMany.statusCode === 400);
  assert('store keeps at most MAX_PALETTES', lens.MAX_PALETTES === 500);
});

describe('Preview + simulations', async () => {
  const mode = async m => call(a11y, { method: 'POST', url: '/api/a11y/preview', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `html=${encodeURIComponent(HTML)}&css=${encodeURIComponent(CSS)}&mode=${m}` });
  const plain = await mode('');
  assert('form-encoded preview renders HTML with the CSS injected', plain.statusCode === 200 && /<style>body\{color:#222/.test(plain.body) && /Hiring/.test(plain.body));
  const prot = await mode('protanopia');
  assert('protanopia preview embeds the Machado colour matrix filter', /feColorMatrix/.test(prot.body) && /0\.152286/.test(prot.body) && /filter:url\(#ov-sim\)/.test(prot.body));
  const deut = await mode('deuteranopia');
  assert('deuteranopia uses its own matrix', /0\.367322/.test(deut.body));
  const cat = await mode('cataracts');
  assert('cataracts preview blurs and yellows the page', /blur\(2\.2px\)/.test(cat.body) && /sepia/.test(cat.body));
  const dys = await mode('dyslexia');
  assert('dyslexia preview scrambles words but keeps the markup', !/>Grey text</.test(dys.body) && /<p class="muted">G\w\wy t\w\wt<\/p>/.test(dys.body), (dys.body.match(/<p class="muted">[^<]*/) || [''])[0]);
  const get = await call(a11y, { method: 'GET', url: '/api/a11y/preview' });
  assert('GET preview → 405 page, never a blank frame', get.statusCode === 405 && /A11y Lens/.test(get.body));
  const empty = await call(a11y, { method: 'POST', url: '/api/a11y/preview', body: {} });
  assert('empty preview explains what to do', /Paste some HTML/.test(empty.body));
  const foreign = await call(a11y, { method: 'POST', url: '/api/a11y/preview', headers: { origin: 'https://evil.example' }, body: { html: '<p>x</p>' } });
  assert('preview refuses other sites (403)', foreign.statusCode === 403);
});

describe('URL scan against a local stub site', async () => {
  const safe = require('../../backend/utils/safe-fetch');
  const site = http.createServer((req, res) => {
    if (req.url === '/style.css') { res.setHeader('Content-Type', 'text/css'); res.end('.lead{color:#9aa5b1}'); return; }
    if (req.url === '/moved') { res.statusCode = 302; res.setHeader('Location', '/'); res.end(); return; }
    if (req.url === '/to-metadata') { res.statusCode = 302; res.setHeader('Location', 'http://169.254.169.254/latest/meta-data/'); res.end(); return; }
    if (req.url === '/loop') { res.statusCode = 302; res.setHeader('Location', '/loop'); res.end(); return; }
    if (req.url === '/huge') { res.setHeader('Content-Type', 'text/html'); res.end('x'.repeat(900 * 1024)); return; }
    if (req.url === '/missing') { res.statusCode = 404; res.end('nope'); return; }
    if (req.url === '/image') { res.setHeader('Content-Type', 'image/png'); res.end('png'); return; }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<html><head><link rel="stylesheet" href="/style.css"><style>body{color:#222;background:#fff}</style></head><body><p class="lead" onclick="x()">Hello</p><script>steal()</script></body></html>');
  });
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${site.address().port}`;
  const before = await call(a11y, { method: 'POST', url: '/api/a11y/scan', body: { url: `${base}/` } });
  assert('loopback is refused while the test switch is off (422)', before.statusCode === 422);
  safe._allowLoopbackForTests(true);
  const r = await call(a11y, { method: 'POST', url: '/api/a11y/scan', body: { url: `${base}/moved` } });
  assert('follows a same-site redirect and reads the linked stylesheet', r.statusCode === 200 && r.body.stylesheets === 1 && r.body.scan.kind === 'url' && r.body.result.pairs.some(p => p.selector === '.lead' && !p.aa), JSON.stringify(r.body).slice(0, 200));
  const meta = await call(a11y, { method: 'POST', url: '/api/a11y/scan', body: { url: `${base}/to-metadata` } });
  assert('a redirect to the cloud metadata address is refused', meta.statusCode === 422 && /private/.test(meta.body.error));
  const loop = await call(a11y, { method: 'POST', url: '/api/a11y/scan', body: { url: `${base}/loop` } });
  assert('redirect loops stop after 3 hops', loop.statusCode === 422 && /redirects/i.test(loop.body.error));
  const huge = await call(a11y, { method: 'POST', url: '/api/a11y/scan', body: { url: `${base}/huge` } });
  assert('pages over the size cap are refused', huge.statusCode === 422 && /too large/i.test(huge.body.error));
  const miss = await call(a11y, { method: 'POST', url: '/api/a11y/scan', body: { url: `${base}/missing` } });
  assert('HTTP errors are reported', miss.statusCode === 422 && /404/.test(miss.body.error));
  const img = await call(a11y, { method: 'POST', url: '/api/a11y/scan', body: { url: `${base}/image` } });
  assert('non-HTML responses are refused', img.statusCode === 422 && /not a web page/i.test(img.body.error));
  const pv = await call(a11y, { method: 'POST', url: '/api/a11y/preview', body: { url: `${base}/`, mode: 'tritanopia' } });
  assert('URL preview adds <base href>, strips scripts/handlers and applies the simulation', /<base href="http:\/\/127\.0\.0\.1/.test(pv.body) && !/<script|onclick/.test(pv.body) && /1\.255528/.test(pv.body));
  const bad = await call(a11y, { method: 'POST', url: '/api/a11y/preview', body: { url: 'ftp://example.com' } });
  assert('preview explains refused URLs inside the frame', /http and https/.test(bad.body));
  safe._allowLoopbackForTests(false);
  const after = await call(a11y, { method: 'POST', url: '/api/a11y/scan', body: { url: `${base}/` } });
  assert('switch off again → loopback refused', after.statusCode === 422);
  const blocked = await new Promise(resolve => safe.safeLookup('127.0.0.1', {}, err => resolve(err && err.code)));
  assert('socket-level lookup also blocks loopback', blocked === 'EBLOCKED');
  site.close();
});

describe('Wrong routes and methods', async () => {
  const r1 = await call(a11y, { method: 'DELETE', url: '/api/a11y/scans' });
  const r2 = await call(a11y, { method: 'PUT', url: '/api/a11y/palettes' });
  const r3 = await call(a11y, { method: 'GET', url: '/api/a11y/nothing' });
  assert('405 for wrong methods, 404 for unknown endpoints', r1.statusCode === 405 && r2.statusCode === 405 && r3.statusCode === 404);
  const bad = await call(a11y, { method: 'POST', url: '/api/a11y/palettes', headers: { 'content-type': 'application/json' }, body: '{oops' });
  assert('malformed JSON → 400', bad.statusCode === 400);
  const proto = await call(a11y, { method: 'POST', url: '/api/a11y/palettes', body: JSON.parse('{"__proto__":{"x":1},"name":"a"}') });
  assert('prototype-pollution keys rejected', proto.statusCode === 400);
});

run('OfferVault — A11y Lens API');
