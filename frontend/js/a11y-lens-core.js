/**
 * @fileoverview A11y Lens engine, shared by the browser page and the serverless API.
 *  - parseColor / contrast: WCAG 2.1 relative luminance and contrast ratio.
 *  - simulate: colour-vision deficiency simulation (Machado, Oliveira & Fernandes 2009,
 *    severity 1.0) for protanopia, deuteranopia and tritanopia, applied in linear RGB.
 *  - audit: pulls every text/background colour pair out of CSS (and inline style="" in HTML),
 *    grades it for normal vision and the three simulations, and scores the page 0–100.
 *  - fixForeground: smallest lightness change that makes a text colour reach a target ratio.
 *  - sanitizeHtml / dyslexiaText: make third-party HTML safe to render in a sandboxed preview,
 *    and produce the dyslexia reading simulation (letters shuffled inside words, b/d and p/q swaps).
 * Pure functions, no DOM access, so the same code runs in Node and the browser.
 */
/* global module */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.A11yLensCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const NAMED = {
    black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00',
    orange: '#ffa500', purple: '#800080', gray: '#808080', grey: '#808080', silver: '#c0c0c0', maroon: '#800000',
    olive: '#808000', lime: '#00ff00', aqua: '#00ffff', cyan: '#00ffff', teal: '#008080', navy: '#000080',
    fuchsia: '#ff00ff', magenta: '#ff00ff', pink: '#ffc0cb', brown: '#a52a2a', gold: '#ffd700', beige: '#f5f5dc',
    coral: '#ff7f50', crimson: '#dc143c', darkblue: '#00008b', darkgreen: '#006400', darkred: '#8b0000',
    darkgray: '#a9a9a9', darkgrey: '#a9a9a9', lightgray: '#d3d3d3', lightgrey: '#d3d3d3', dimgray: '#696969',
    lightblue: '#add8e6', lightgreen: '#90ee90', indigo: '#4b0082', violet: '#ee82ee', tomato: '#ff6347',
    salmon: '#fa8072', khaki: '#f0e68c', tan: '#d2b48c', ivory: '#fffff0', whitesmoke: '#f5f5f5', gainsboro: '#dcdcdc',
    slategray: '#708090', steelblue: '#4682b4', royalblue: '#4169e1', skyblue: '#87ceeb', seagreen: '#2e8b57',
    forestgreen: '#228b22', firebrick: '#b22222', chocolate: '#d2691e', goldenrod: '#daa520', orchid: '#da70d6',
    plum: '#dda0dd', lavender: '#e6e6fa', mintcream: '#f5fffa', aliceblue: '#f0f8ff', snow: '#fffafa', linen: '#faf0e6',
  };

  const MATRICES = {
    protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
    tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
  };
  const CVD = Object.keys(MATRICES);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const COLOR_TOKEN = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|\b[a-z]+\b/gi;

  /** @returns {{r:number,g:number,b:number,a:number}|null} */
  function parseColor(input) {
    if (typeof input !== 'string') return null;
    const s = input.trim().toLowerCase();
    if (!s) return null;
    if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
    if (NAMED[s]) return parseColor(NAMED[s]);
    let m = s.match(/^#([0-9a-f]{3,8})$/);
    if (m) {
      let h = m[1];
      if (h.length === 3 || h.length === 4) h = h.split('').map(c => c + c).join('');
      if (h.length !== 6 && h.length !== 8) return null;
      return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
    }
    m = s.match(/^(rgba?|hsla?)\((.*)\)$/);
    if (!m) return null;
    const parts = m[2].replace(/\s*\/\s*/, ',').split(/[\s,]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const alpha = parts[3] === undefined ? 1 : (parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]));
    if (m[1].startsWith('rgb')) {
      const ch = p => (p.endsWith('%') ? parseFloat(p) * 2.55 : parseFloat(p));
      const [r, g, b] = parts.slice(0, 3).map(ch);
      if ([r, g, b, alpha].some(v => Number.isNaN(v))) return null;
      return { r: clamp(Math.round(r), 0, 255), g: clamp(Math.round(g), 0, 255), b: clamp(Math.round(b), 0, 255), a: clamp(alpha, 0, 1) };
    }
    const h = parseFloat(parts[0]); const sat = parseFloat(parts[1]) / 100; const l = parseFloat(parts[2]) / 100;
    if ([h, sat, l, alpha].some(v => Number.isNaN(v))) return null;
    return Object.assign(hslToRgb({ h, s: sat, l }), { a: clamp(alpha, 0, 1) });
  }

  const hex2 = n => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  function toHex(c) { return `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`; }

  function rgbToHsl({ r, g, b }) {
    const R = r / 255; const G = g / 255; const B = b / 255;
    const max = Math.max(R, G, B); const min = Math.min(R, G, B);
    const l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l };
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === R) h = (G - B) / d + (G < B ? 6 : 0);
    else if (max === G) h = (B - R) / d + 2;
    else h = (R - G) / d + 4;
    return { h: h * 60, s, l };
  }

  function hslToRgb({ h, s, l }) {
    const hue = (((h % 360) + 360) % 360) / 360;
    if (s === 0) { const v = l * 255; return { r: v, g: v, b: v }; }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const t = x => {
      let k = x;
      if (k < 0) k += 1;
      if (k > 1) k -= 1;
      if (k < 1 / 6) return p + (q - p) * 6 * k;
      if (k < 1 / 2) return q;
      if (k < 2 / 3) return p + (q - p) * (2 / 3 - k) * 6;
      return p;
    };
    return { r: t(hue + 1 / 3) * 255, g: t(hue) * 255, b: t(hue - 1 / 3) * 255 };
  }

  const toLinear = v => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const toSrgb = v => { const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; return clamp(c * 255, 0, 255); };

  /** WCAG relative luminance. */
  function luminance(c) { return 0.2126 * toLinear(c.r) + 0.7152 * toLinear(c.g) + 0.0722 * toLinear(c.b); }

  /** Blend a translucent colour over an opaque background. */
  function over(fg, bg) {
    const a = fg.a === undefined ? 1 : fg.a;
    return { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a), a: 1 };
  }

  /** WCAG 2.1 contrast ratio (1–21), with translucent text composited over its background. */
  function contrast(fg, bg) {
    const solidBg = bg.a !== undefined && bg.a < 1 ? over(bg, { r: 255, g: 255, b: 255 }) : bg;
    const f = over(fg, solidBg);
    const L1 = luminance(f); const L2 = luminance(solidBg);
    return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
  }

  /** Simulate how a colour looks with protanopia, deuteranopia or tritanopia. */
  function simulate(c, type) {
    const M = MATRICES[type];
    if (!M) return c;
    const lin = [toLinear(c.r), toLinear(c.g), toLinear(c.b)];
    const out = M.map(row => clamp(row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2], 0, 1));
    return { r: toSrgb(out[0]), g: toSrgb(out[1]), b: toSrgb(out[2]), a: c.a === undefined ? 1 : c.a };
  }

  /**
   * Smallest lightness change (hue and saturation kept) that gives `target` contrast on `bg`.
   * Falls back to black or white when no shade of the hue can reach the target.
   * @returns {{r:number,g:number,b:number,a:number}}
   */
  function fixForeground(fg, bg, target) {
    const base = over(fg, bg);
    if (contrast(base, bg) >= (target || 4.5)) return Object.assign({}, base, { a: 1 });
    const goal = (target || 4.5) + 0.03; // headroom so rounding to whole RGB values never drops below the target
    const hsl = rgbToHsl(base);
    const lighter = contrast({ r: 255, g: 255, b: 255 }, bg) > contrast({ r: 0, g: 0, b: 0 }, bg);
    let lo = hsl.l; let hi = lighter ? 1 : 0;
    const at = l => Object.assign(hslToRgb({ h: hsl.h, s: hsl.s, l }), { a: 1 });
    if (contrast(at(hi), bg) < goal) return lighter ? { r: 255, g: 255, b: 255, a: 1 } : { r: 0, g: 0, b: 0, a: 1 };
    for (let i = 0; i < 30; i += 1) {
      const mid = (lo + hi) / 2;
      if (contrast(at(mid), bg) >= goal) hi = mid; else lo = mid;
    }
    const out = at(hi);
    return { r: Math.round(out.r), g: Math.round(out.g), b: Math.round(out.b), a: 1 };
  }

  /** Worst-case ratio across normal vision and the three simulations. */
  function grade(fg, bg) {
    const solidBg = bg.a !== undefined && bg.a < 1 ? over(bg, { r: 255, g: 255, b: 255 }) : bg;
    const f = over(fg, solidBg);
    const ratios = { normal: contrast(f, solidBg) };
    CVD.forEach(t => { ratios[t] = contrast(simulate(f, t), simulate(solidBg, t)); });
    return ratios;
  }

  /** Fix a pair so it reaches 4.5:1 for normal vision AND all three simulations. */
  function fixPair(fg, bg) {
    let target = 4.5; let fixed = fixForeground(fg, bg, target);
    for (let i = 0; i < 12; i += 1) {
      const r = grade(fixed, bg);
      if (CVD.every(t => r[t] >= 4.5)) break;
      target += 0.25;
      fixed = fixForeground(fg, bg, target);
    }
    return fixed;
  }

  function stripComments(css) { return String(css || '').replace(/\/\*[\s\S]*?\*\//g, ''); }

  function parseDecls(body) {
    const out = {};
    String(body).split(';').forEach(d => {
      const i = d.indexOf(':');
      if (i < 1) return;
      const prop = d.slice(0, i).trim().toLowerCase();
      const val = d.slice(i + 1).replace(/!important/i, '').trim();
      if (prop && val) out[prop] = val;
    });
    return out;
  }

  /** @returns {Array<{selector:string, decls:Object}>} flat list of style rules (media queries flattened). */
  function parseRules(css) {
    const rules = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    const src = stripComments(css);
    while ((m = re.exec(src)) && rules.length < 4000) {
      const selector = m[1].trim().replace(/\s+/g, ' ');
      if (!selector || selector.startsWith('@') || /^(from|to|\d+(\.\d+)?%)(\s*,|$)/i.test(selector)) continue;
      rules.push({ selector: selector.slice(0, 160), decls: parseDecls(m[2]) });
    }
    return rules;
  }

  function resolveVars(value, vars, depth) {
    if (!value || (depth || 0) > 8) return value;
    return value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)/g, (all, name, fallback) => {
      const v = vars[name] !== undefined ? vars[name] : fallback;
      return v === undefined ? '' : resolveVars(v, vars, (depth || 0) + 1);
    });
  }

  /** First parseable colour inside a value (handles `background` shorthands and gradients). */
  function firstColor(value) {
    if (!value) return null;
    const tokens = String(value).match(COLOR_TOKEN) || [];
    for (let i = 0; i < tokens.length; i += 1) {
      const c = parseColor(tokens[i]);
      if (c) return c;
    }
    return null;
  }

  /** CSS from <style> blocks plus inline style="" attributes turned into rules. */
  function cssFromHtml(html) {
    const src = String(html || '');
    const blocks = [];
    src.replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, (m, css) => { blocks.push(css); return m; });
    let n = 0;
    src.replace(/<([a-z0-9-]+)\b[^>]*?\sstyle\s*=\s*("([^"]*)"|'([^']*)')/gi, (m, tag, q, d1, d2) => {
      n += 1;
      if (n <= 300) blocks.push(`${tag.toLowerCase()}[style]:nth-of-inline(${n}){${d1 || d2 || ''}}`);
      return m;
    });
    return blocks.join('\n');
  }

  /**
   * Audit a page's colours.
   * @param {{css?:string, html?:string}} input
   * @returns {{score:number|null, grade:string, pairs:Array, fixes:Array, palette:Array, fixedCss:string, summary:Object}}
   */
  function audit(input) {
    const css = `${stripComments(input && input.css)}\n${cssFromHtml(input && input.html)}`;
    const rules = parseRules(css);
    const vars = {};
    rules.forEach(r => Object.keys(r.decls).forEach(k => { if (k.startsWith('--')) vars[k] = r.decls[k]; }));
    const colorOf = r => firstColor(resolveVars(r.decls.color, vars));
    const bgOf = r => firstColor(resolveVars(r.decls['background-color'] || r.decls.background, vars));

    let pageFg = { r: 0, g: 0, b: 0, a: 1 };
    let pageBg = { r: 255, g: 255, b: 255, a: 1 };
    rules.filter(r => /(^|,)\s*(html|body|:root)\s*(,|$)/i.test(r.selector)).forEach(r => {
      const f = colorOf(r); const b = bgOf(r);
      if (f && f.a > 0) pageFg = f;
      if (b && b.a > 0) pageBg = Object.assign({}, b, { a: 1 });
    });

    const seen = new Set();
    const pairs = [];
    rules.forEach(r => {
      if (pairs.length >= 250) return;
      const f = colorOf(r); const b = bgOf(r);
      if (!f && !b) return;
      if (f && f.a === 0) return;
      const fg = f || pageFg;
      const bg = b && b.a > 0 ? (b.a < 1 ? over(b, pageBg) : b) : pageBg;
      const key = `${r.selector}|${toHex(fg)}|${toHex(bg)}`;
      if (seen.has(key)) return;
      seen.add(key);
      const ratios = grade(fg, bg);
      const passNormal = ratios.normal >= 4.5;
      const passCvd = CVD.every(t => ratios[t] >= 4.5);
      pairs.push({
        selector: r.selector.replace(/\[style\]:nth-of-inline\((\d+)\)/, ' (inline style #$1)'),
        fg: toHex(over(fg, bg)), bg: toHex(bg), ratios: roundAll(ratios),
        aa: passNormal, aaLarge: ratios.normal >= 3, aaa: ratios.normal >= 7, cvdSafe: passCvd,
        _fg: fg, _bg: bg,
      });
    });

    const fixes = [];
    pairs.forEach(p => {
      if (p.aa && p.cvdSafe) return;
      const fixed = fixPair(p._fg, p._bg);
      fixes.push({ selector: p.selector, from: p.fg, to: toHex(fixed), bg: p.bg, before: p.ratios.normal, after: round(grade(fixed, p._bg).normal), worstAfter: round(Math.min.apply(null, Object.values(grade(fixed, p._bg)))) });
    });
    pairs.forEach(p => { delete p._fg; delete p._bg; });

    const n = pairs.length;
    const points = pairs.reduce((s, p) => s + (p.aa ? 0.7 : 0) + (p.cvdSafe ? 0.3 : 0), 0);
    const score = n ? Math.round((100 * points) / n) : null;
    const palette = buildPalette(pairs, fixes);
    return {
      score,
      grade: score === null ? 'No colours found' : score >= 90 ? 'Excellent' : score >= 75 ? 'Good' : score >= 50 ? 'Needs work' : 'Poor',
      pairs, fixes, palette,
      fixedCss: fixesToCss(fixes, palette),
      summary: { pairs: n, failingNormal: pairs.filter(p => !p.aa).length, failingCvd: pairs.filter(p => !p.cvdSafe).length, fixed: fixes.length },
    };
  }

  function round(v) { return Math.round(v * 100) / 100; }
  function roundAll(o) { const r = {}; Object.keys(o).forEach(k => { r[k] = round(o[k]); }); return r; }

  /** Colour-safe theme palette: every background plus every (fixed) text colour, most used first. */
  function buildPalette(pairs, fixes) {
    const fixedFor = {};
    fixes.forEach(f => { fixedFor[`${f.from}|${f.bg}`] = f.to; });
    const count = {};
    const role = {};
    pairs.forEach(p => {
      const text = fixedFor[`${p.fg}|${p.bg}`] || p.fg;
      count[p.bg] = (count[p.bg] || 0) + 1; role[p.bg] = role[p.bg] || 'background';
      count[text] = (count[text] || 0) + 1; role[text] = role[text] === 'background' ? 'background' : 'text';
    });
    return Object.keys(count).sort((a, b) => count[b] - count[a]).slice(0, 16).map((hex, i) => ({ name: `--a11y-${role[hex] === 'background' ? 'bg' : 'text'}-${i + 1}`, hex, role: role[hex], uses: count[hex] }));
  }

  function fixesToCss(fixes, palette) {
    const lines = ['/* A11y Lens — contrast-safe palette (WCAG 2.1 AA 4.5:1, checked for protanopia, deuteranopia and tritanopia) */', ':root {'];
    palette.forEach(p => lines.push(`  ${p.name}: ${p.hex};`));
    lines.push('}');
    if (!fixes.length) { lines.push('', '/* Every text colour already passes. Nothing to fix. */'); return lines.join('\n'); }
    lines.push('', '/* Append after your stylesheet: each rule only changes the text colour. */');
    fixes.forEach(f => {
      const sel = /inline style/.test(f.selector) ? null : f.selector.replace(/[{}<>]/g, '');
      if (!sel) { lines.push(`/* ${f.selector}: change color ${f.from} → ${f.to} (${f.before}:1 → ${f.after}:1) */`); return; }
      lines.push(`${sel} { color: ${f.to}; } /* was ${f.from} on ${f.bg}: ${f.before}:1 → ${f.after}:1 */`);
    });
    return lines.join('\n');
  }

  /** Remove anything executable or navigating from third-party HTML before it is previewed. */
  function sanitizeHtml(html) {
    return String(html || '')
      .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
      .replace(/<script\b[^>]*\/?>/gi, '')
      .replace(/<(iframe|frame|frameset|object|embed|applet|portal)\b[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<(iframe|frame|frameset|object|embed|applet|portal|base)\b[^>]*\/?>/gi, '')
      .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi, '')
      .replace(/<link\b[^>]*rel\s*=\s*["']?(?:import|preload|prefetch|modulepreload|manifest|serviceworker)[^>]*>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(href|src|action|formaction|xlink:href)\s*=\s*(["']?)\s*(javascript|vbscript|data:text\/html)[^"'\s>]*\2/gi, '$1="#"');
  }

  /** Deterministic word scramble used for the dyslexia reading simulation. */
  function scrambleWord(word, seed) {
    if (word.length < 4) return word;
    const mid = word.slice(1, -1).split('');
    let s = seed;
    for (let i = mid.length - 1; i > 0; i -= 1) {
      s = (s * 9301 + 49297) % 233280;
      const j = Math.floor((s / 233280) * (i + 1));
      const t = mid[i]; mid[i] = mid[j]; mid[j] = t;
    }
    let out = word[0] + mid.join('') + word[word.length - 1];
    if (seed % 3 === 0) out = out.replace(/[bdpq]/, ch => ({ b: 'd', d: 'b', p: 'q', q: 'p' })[ch]);
    return out;
  }

  /** Apply the dyslexia simulation to text between tags (skips <style>, <script>, <textarea>, <title>). */
  function dyslexiaText(html) {
    let seed = 7;
    return String(html || '').replace(/(<(style|script|textarea|title)\b[\s\S]*?<\/\2\s*>)|(<[^>]+>)|([^<]+)/gi, (all, skipBlock, tag, anyTag, text) => {
      if (skipBlock || anyTag || !text) return all;
      return text.replace(/&[a-z#0-9]+;|[A-Za-z]{4,}/g, w => {
        if (w[0] === '&') return w;
        seed += w.length;
        return scrambleWord(w, seed);
      });
    });
  }

  return { parseColor, toHex, luminance, contrast, simulate, fixForeground, fixPair, grade, parseRules, resolveVars, firstColor, cssFromHtml, audit, sanitizeHtml, dyslexiaText, scrambleWord, CVD, MATRICES };
});
