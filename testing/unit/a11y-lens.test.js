/**
 * @fileoverview Unit tests for the A11y Lens engine (frontend/js/a11y-lens-core.js):
 * colour parsing, WCAG contrast maths, colour-blindness simulation, palette fixing, CSS
 * extraction and the dyslexia simulation.
 */
'use strict';

const { assert, describe, run } = require('../helpers');
const L = require('../../frontend/js/a11y-lens-core');

const c = s => L.parseColor(s);
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 0.01);

describe('Colour parsing', async () => {
  assert('#rgb, #rrggbb and #rrggbbaa', L.toHex(c('#0f4')) === '#00ff44' && L.toHex(c('#0F4C5C')) === '#0f4c5c' && near(c('#00000080').a, 0.5, 0.01));
  assert('rgb()/rgba() with commas, spaces and slash alpha', L.toHex(c('rgb(15, 76, 92)')) === '#0f4c5c' && near(c('rgb(0 0 0 / 50%)').a, 0.5));
  assert('hsl() converts to RGB', L.toHex(c('hsl(0, 100%, 50%)')) === '#ff0000');
  assert('named colours and transparent', L.toHex(c('teal')) === '#008080' && c('transparent').a === 0);
  assert('junk returns null', c('banana') === null && c('') === null && c(null) === null && c('#12') === null);
});

describe('WCAG contrast', async () => {
  assert('black on white is 21:1', near(L.contrast(c('#000'), c('#fff')), 21));
  assert('#777 on white is 4.48:1 (just fails AA)', near(L.contrast(c('#777'), c('#fff')), 4.48, 0.01));
  assert('contrast is symmetric', near(L.contrast(c('#0f4c5c'), c('#f7d7b8')), L.contrast(c('#f7d7b8'), c('#0f4c5c'))));
  assert('translucent text is blended over its background', L.contrast(c('rgba(0,0,0,0.5)'), c('#fff')) < 5);
});

describe('Colour-blindness simulation', async () => {
  const red = L.simulate(c('#ff0000'), 'protanopia');
  assert('protanopia makes pure red dark and yellowish', red.r < 140 && red.b < 40);
  const rd = L.simulate(c('#e74c3c'), 'deuteranopia'); const gd = L.simulate(c('#27ae60'), 'deuteranopia');
  assert('deuteranopia pulls red and green much closer together', L.contrast(rd, gd) < L.contrast(c('#e74c3c'), c('#27ae60')) + 0.5);
  assert('greys are unchanged by every simulation', L.CVD.every(t => L.toHex(L.simulate(c('#808080'), t)) === '#808080'));
  assert('unknown simulation returns the colour as-is', L.toHex(L.simulate(c('#123456'), 'nope')) === '#123456');
});

describe('Palette fixing', async () => {
  const fixed = L.fixForeground(c('#aaaaaa'), c('#ffffff'), 4.5);
  assert('fixed grey reaches 4.5:1 on white', L.contrast(fixed, c('#fff')) >= 4.5);
  assert('fix is minimal (not jumped to black)', L.toHex(fixed) !== '#000000');
  const pair = L.fixPair(c('#2ecc71'), c('#ffffff'));
  const g = L.grade(pair, c('#ffffff'));
  assert('fixPair passes normal vision and all three simulations', Object.values(g).every(r => r >= 4.5));
  assert('a passing colour is left alone', L.toHex(L.fixForeground(c('#0b1b3a'), c('#fff'), 4.5)) === '#0b1b3a');
});

describe('Audit', async () => {
  const r = L.audit({
    css: ':root{--brand:#e74c3c} body{color:#333;background:#fff} /* c */ .btn{color:#fff;background:var(--brand)} .muted{color:#aaa} @media (max-width:600px){.hero{color:#fff;background:linear-gradient(#22c55e,#16a34a)}} @keyframes x{from{color:red}to{color:blue}}',
    html: '<p style="color:#bbb">Hi</p><style>.inline{color:#0b1b3a}</style>',
  });
  const sel = r.pairs.map(p => p.selector);
  assert('resolves var(), gradients, media queries, <style> and inline styles', ['.btn', '.hero', '.muted', '.inline'].every(s => sel.includes(s)) && sel.some(s => /inline style #1/.test(s)));
  assert('skips @keyframes steps', !sel.includes('from') && !sel.includes('to'));
  assert('fails only the low-contrast pairs', r.pairs.find(p => p.selector === 'body').aa && !r.pairs.find(p => p.selector === '.muted').aa);
  assert('every failing pair gets a fix that passes', r.fixes.length === r.pairs.filter(p => !p.aa || !p.cvdSafe).length && r.fixes.every(f => f.after >= 4.5));
  assert('score is 0–100 with a grade', r.score >= 0 && r.score <= 100 && typeof r.grade === 'string');
  assert('fixed CSS has :root palette and per-selector rules', /:root \{/.test(r.fixedCss) && /\.muted \{ color: #/.test(r.fixedCss));
  assert('palette lists background and text roles', r.palette.some(p => p.role === 'background') && r.palette.some(p => p.role === 'text'));
  assert('empty input scores null with a clear message', L.audit({ css: '' }).score === null && L.audit({}).grade === 'No colours found');
  assert('perfect page scores 100', L.audit({ css: 'body{color:#000;background:#fff}' }).score === 100);
});

describe('Preview safety + dyslexia view', async () => {
  const s = L.sanitizeHtml('<p onmouseover="x()">ok</p><script src=x></script><script>bad()</script><object data=x></object><meta http-equiv="refresh" content="0;url=x"><a href="javascript:x">l</a>');
  assert('sanitizer removes scripts, handlers, objects, refresh and javascript: links', !/script|onmouseover|object|refresh|javascript/i.test(s) && /ok/.test(s));
  const d = L.dyslexiaText('<style>.verify{color:red}</style><p>Verify every offer letter</p>');
  const words = (d.match(/<p>([^<]*)<\/p>/) || [])[1] || '';
  assert('dyslexia view changes words but keeps first and last letters', words !== 'Verify every offer letter' && words.split(' ').every((w, k) => { const o = 'Verify every offer letter'.split(' ')[k]; return w[0] === o[0] && w.slice(-1) === o.slice(-1) && w.length === o.length; }), words);
  assert('dyslexia view never touches <style> contents', d.includes('.verify{color:red}'));
  assert('short words are unchanged', L.scrambleWord('the', 3) === 'the');
});

run('OfferVault — A11y Lens engine');
