/**
 * @fileoverview A11y Lens API (public, no login).
 *   POST /api/a11y/scan       { url } or { html, css }  → contrast audit, score, fixed palette; the scan is stored
 *   GET  /api/a11y/scans                                → recent scans (URL or "Pasted HTML/CSS", score, counts)
 *   POST /api/a11y/palettes   { name, colors, css, source?, score? } → save a colour-safe palette
 *   GET  /api/a11y/palettes                             → recent saved palettes
 *   POST /api/a11y/preview    form or JSON { url | html, css, mode } → sanitised HTML for the sandboxed preview iframe
 * URLs are fetched through utils/safe-fetch (no private networks, no redirects to them).
 * The preview is served with a `sandbox` CSP (no scripts, no forms, unique origin) and can
 * only be framed by OfferVault itself.
 * @module backend/api/a11y
 */
'use strict';

const S = require('../utils/security');
const lens = require('../utils/lens-store');
const { safeFetch } = require('../utils/safe-fetch');
const { sanitizeText } = require('../utils/validation');
const core = require('../../frontend/js/a11y-lens-core');

const MAX_CODE = 300 * 1024;
const MAX_LINKED_CSS = 6;
const PREVIEW_CSP = "sandbox; default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline' https: http:; font-src https: http: data:; media-src https:; base-uri https: http:; form-action 'none'; frame-ancestors 'self'";

/** Parse a JSON or form body with this endpoint's larger size limit. */
function readBody(req, limit) {
  let b = req.body;
  if (b === undefined || b === null || b === '') return { ok: true, body: {} };
  if (Buffer.isBuffer(b)) b = b.toString('utf8');
  if (typeof b === 'string') {
    if (Buffer.byteLength(b) > limit) return { ok: false, error: 'Request is too large (max 300 KB of HTML and 300 KB of CSS)' };
    const t = b.trim();
    if (t.startsWith('{')) { try { b = JSON.parse(t); } catch { return { ok: false, error: 'Malformed JSON' }; } } else b = Object.fromEntries(new URLSearchParams(t));
  } else if (Buffer.byteLength(JSON.stringify(b)) > limit) {
    return { ok: false, error: 'Request is too large (max 300 KB of HTML and 300 KB of CSS)' };
  }
  if (typeof b !== 'object' || Array.isArray(b)) return { ok: false, error: 'Body must be an object' };
  if (Object.prototype.hasOwnProperty.call(b, '__proto__') || Object.prototype.hasOwnProperty.call(b, 'constructor')) return { ok: false, error: 'Invalid body' };
  return { ok: true, body: b };
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const escAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Fetch a page plus its linked stylesheets. */
async function loadSite(url) {
  const page = await safeFetch(url, { maxBytes: 800 * 1024, accept: /text\/html|application\/xhtml/i });
  if (!page.ok) return page;
  const links = [];
  page.body.replace(/<link\b[^>]*>/gi, tag => {
    if (!/rel\s*=\s*["']?[^"'>]*stylesheet/i.test(tag)) return tag;
    const href = (tag.match(/href\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (href && links.length < MAX_LINKED_CSS) { try { links.push(new URL(href, page.url).toString()); } catch { /* skip bad href */ } }
    return tag;
  });
  const sheets = await Promise.all(links.map(h => safeFetch(h, { maxBytes: 400 * 1024, accept: /text\/css|text\/plain/i })));
  const css = sheets.filter(s => s.ok).map(s => s.body).join('\n');
  return { ok: true, url: page.url, html: page.body, css, stylesheets: sheets.filter(s => s.ok).length };
}

function withCss(html, css) {
  const style = css ? `<style>${String(css).replace(/<\/style/gi, '<\\/style')}</style>` : '';
  let doc = String(html || '');
  if (!/<html[\s>]/i.test(doc)) doc = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${doc}</body></html>`;
  return /<\/head>/i.test(doc) ? doc.replace(/<\/head>/i, `${style}</head>`) : style + doc;
}

/** SVG colour-matrix filter for one colour-vision deficiency (Machado 2009, linear RGB). */
function cvdFilter(type) {
  const values = core.MATRICES[type].map(row => `${row.join(' ')} 0 0`).join(' ') + ' 0 0 0 1 0';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute;width:0;height:0" aria-hidden="true"><filter id="ov-sim" color-interpolation-filters="linearRGB"><feColorMatrix type="matrix" values="${values}"/></filter></svg>`;
}

/**
 * Apply a vision simulation inside the previewed document itself (filters set on the outer
 * page do not reach a sandboxed, cross-origin frame).
 * @param {string} doc full HTML document
 * @param {string} mode protanopia | deuteranopia | tritanopia | cataracts | dyslexia | ''
 * @returns {string}
 */
function simulateDoc(doc, mode) {
  const addHead = (d, extra) => (/<\/head>/i.test(d) ? d.replace(/<\/head>/i, `${extra}</head>`) : extra + d);
  const addBody = (d, extra) => (/<body[^>]*>/i.test(d) ? d.replace(/<body[^>]*>/i, m => m + extra) : d + extra);
  if (core.CVD.includes(mode)) return addBody(addHead(doc, '<style>html{filter:url(#ov-sim)}</style>'), cvdFilter(mode));
  if (mode === 'cataracts') return addHead(doc, '<style>html{filter:blur(2.2px) contrast(.72) brightness(1.06) sepia(.45) saturate(.8)}</style>');
  if (mode === 'dyslexia') return core.dyslexiaText(doc);
  return doc;
}

function previewPage(res, status, html) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Security-Policy', PREVIEW_CSP);
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.end(html);
}

const message = text => `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font:16px/1.6 system-ui,sans-serif;color:#0b1b3a;display:grid;place-items:center;min-height:90vh;margin:0;padding:2rem;text-align:center}</style></head><body><p>${escAttr(text)}</p></body></html>`;

async function preview(req, res) {
  const origin = req.headers && req.headers.origin;
  if (origin && origin !== 'null' && !S.allowedOrigins().includes(origin) && !S.isSameOrigin(req, origin)) return previewPage(res, 403, message('Previews can only be opened from OfferVault.'));
  if (!S.rateLimit(req, res, 'a11y-preview', 60, 60 * 1000)) return previewPage(res, 429, message('Too many previews. Wait a minute and try again.'));
  const parsed = readBody(req, 2 * MAX_CODE + 4096);
  if (!parsed.ok) return previewPage(res, 400, message(parsed.error));
  const b = parsed.body;
  const mode = str(b.mode, 20);
  let html; let css = '';
  if (b.url) {
    const site = await loadSite(str(b.url, 2048));
    if (!site.ok) return previewPage(res, 200, message(site.error));
    html = core.sanitizeHtml(site.html);
    const base = `<base href="${escAttr(site.url)}">`;
    html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => `${m}${base}`) : base + html;
  } else {
    html = core.sanitizeHtml(str(b.html, MAX_CODE));
    css = str(b.css, MAX_CODE);
    if (!html.trim() && !css.trim()) return previewPage(res, 200, message('Paste some HTML or CSS, or enter a URL, to see a preview.'));
  }
  return previewPage(res, 200, simulateDoc(withCss(html, css), mode));
}

function validPalette(b) {
  const named = sanitizeText(str(b.name, 60), 60);
  if (!named.valid) return { error: 'Give the palette a name (up to 60 characters)' };
  const name = named.value;
  if (!Array.isArray(b.colors) || !b.colors.length || b.colors.length > 24) return { error: 'colors must be a list of 1–24 colours' };
  const colors = [];
  for (const c of b.colors) {
    if (!c || typeof c.hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(c.hex)) return { error: 'Each colour needs a 6-digit hex value like #0f4c5c' };
    colors.push({ hex: c.hex.toLowerCase(), role: c.role === 'background' ? 'background' : 'text' });
  }
  const css = str(b.css, 20000);
  if (!css) return { error: 'css is required' };
  const score = Number(b.score);
  const src = sanitizeText(str(b.source, 300), 300);
  return { value: { name, colors, css, source: src.valid ? src.value : '', score: Number.isFinite(score) && score >= 0 && score <= 100 ? Math.round(score) : null } };
}

async function handler(req, res) {
  const url = req.url || '';
  if (/\/api\/a11y\/preview/.test(url)) {
    if (req.method !== 'POST') return previewPage(res, 405, message('Use the A11y Lens page to open a preview.'));
    return preview(req, res);
  }
  if (!S.applyBaseSecurity(req, res, 'GET, POST')) return undefined;

  if (/\/api\/a11y\/scans/.test(url)) {
    if (req.method !== 'GET') return S.send(res, 405, { error: 'Method not allowed' });
    return S.send(res, 200, { scans: lens.listScans() });
  }

  if (/\/api\/a11y\/palettes/.test(url)) {
    if (req.method === 'GET') return S.send(res, 200, { palettes: lens.listPalettes() });
    if (req.method !== 'POST') return S.send(res, 405, { error: 'Method not allowed' });
    if (!S.csrfOk(req, false)) return S.send(res, 415, { error: 'Content-Type must be application/json' });
    if (!S.rateLimit(req, res, 'a11y-palette', 30, 60 * 1000)) return S.send(res, 429, { error: 'Too many requests' });
    const parsed = readBody(req, 64 * 1024);
    if (!parsed.ok) return S.send(res, 400, { error: parsed.error });
    const v = validPalette(parsed.body);
    if (v.error) return S.send(res, 400, { error: v.error });
    return S.send(res, 201, { palette: lens.addPalette(v.value) });
  }

  if (/\/api\/a11y\/scan/.test(url)) {
    if (req.method !== 'POST') return S.send(res, 405, { error: 'Method not allowed' });
    if (!S.csrfOk(req, false)) return S.send(res, 415, { error: 'Content-Type must be application/json' });
    if (!S.rateLimit(req, res, 'a11y-scan', 20, 60 * 1000)) return S.send(res, 429, { error: 'Too many scans. Wait a minute and try again.' });
    const parsed = readBody(req, 2 * MAX_CODE + 4096);
    if (!parsed.ok) return S.send(res, 413, { error: parsed.error });
    const b = parsed.body;
    let input; let source; let kind; let stylesheets = 0;
    if (b.url) {
      const site = await loadSite(str(b.url, 2048));
      if (!site.ok) return S.send(res, 422, { error: site.error });
      input = { html: site.html, css: site.css }; source = site.url; kind = 'url'; stylesheets = site.stylesheets;
    } else {
      const html = str(b.html, MAX_CODE); const css = str(b.css, MAX_CODE);
      if (!html.trim() && !css.trim()) return S.send(res, 400, { error: 'Provide a url, or html and/or css' });
      input = { html, css }; source = 'Pasted HTML/CSS'; kind = 'code';
    }
    const result = core.audit(input);
    const scan = lens.addScan({ source, kind, score: result.score, summary: result.summary });
    return S.send(res, 200, { scan, result, stylesheets });
  }

  return S.send(res, 404, { error: 'Unknown A11y Lens endpoint' });
}

module.exports = S.safeHandler(handler);
module.exports.readBody = readBody;
module.exports.PREVIEW_CSP = PREVIEW_CSP;
module.exports.simulateDoc = simulateDoc;
