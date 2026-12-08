/**
 * @fileoverview A11y Lens page: scan a URL or pasted/uploaded HTML + CSS, show a side-by-side
 * sandboxed preview (original vs. a vision simulation), grade every text colour, and output a
 * fixed contrast-safe palette that can be copied, downloaded or saved.
 * Every string that comes from the scanned page (selectors, colours, URLs) is written with
 * textContent, never innerHTML.
 */
(function () {
  'use strict';

  const core = window.A11yLensCore;
  const $ = id => document.getElementById(id);
  const LOCAL_SCANS = 'ov_a11y_scans';
  const LOCAL_PALS = 'ov_a11y_palettes';
  const MODE_LABEL = { none: 'Normal vision', protanopia: 'Protanopia', deuteranopia: 'Deuteranopia', tritanopia: 'Tritanopia', cataracts: 'Cataracts', dyslexia: 'Dyslexia' };
  const GAUGE = 402.12;
  const SAMPLE_HTML = '<header class="top"><h1>Spring Hiring Drive</h1><p class="tag">Apply before 30 April</p></header>\n<main>\n  <p class="muted">Freshers and experienced candidates welcome. Read the terms below.</p>\n  <p class="ok">Offer confirmed and verified.</p>\n  <p class="error">Payment of ₹2,000 is required to book your slot.</p>\n  <a class="btn" href="#">Apply now</a>\n  <p style="color:#c0c0c0">Last updated yesterday</p>\n</main>';
  const SAMPLE_CSS = 'body { font-family: Georgia, serif; color: #444; background: #fff; padding: 24px; }\n.top { background: #e74c3c; color: #ffffff; padding: 16px; border-radius: 8px; }\n.tag { color: #ffd6d0; }\n.muted { color: #aaaaaa; }\n.ok { color: #2ecc71; }\n.error { color: #e74c3c; background: #fdf0ef; padding: 8px; }\n.btn { display: inline-block; background: #27ae60; color: #fff; padding: 10px 18px; border-radius: 6px; text-decoration: none; }';

  let mode = 'deuteranopia';
  let last = null; // { input, result, source }
  let timer = null;

  const status = (text, isError) => {
    const el = $('lens-status');
    el.textContent = text || '';
    el.classList.toggle('lens-status--error', Boolean(isError));
  };
  const toast = (msg, type) => { if (window.OfferVaultUI && window.OfferVaultUI.toast) window.OfferVaultUI.toast(msg, type || 'success'); };
  const readLocal = key => { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) { return []; } };
  const writeLocal = (key, list) => { try { localStorage.setItem(key, JSON.stringify(list.slice(0, 20))); } catch (e) { /* storage blocked */ } };

  async function api(path, body) {
    const res = await fetch(`../api/a11y/${path}`, body ? {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    } : { credentials: 'same-origin' });
    let data = {};
    try { data = await res.json(); } catch (e) { data = {}; }
    if (!res.ok) { const err = new Error(data.error || `Request failed (${res.status})`); err.status = res.status; throw err; }
    return data;
  }

  /* ── Tabs ── */
  function initTabs() {
    const tabs = [$('lens-tab-url'), $('lens-tab-code')];
    const select = tab => {
      tabs.forEach(t => {
        const on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        $(t.getAttribute('aria-controls')).hidden = !on;
      });
    };
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => select(t));
      t.addEventListener('keydown', e => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        select(next); next.focus();
      });
    });
    return select;
  }

  /* ── Preview iframes (sandboxed, posted to the preview endpoint) ── */
  function submitPreview(formId, input, previewMode) {
    const form = $(formId);
    form.elements.url.value = input.url || '';
    form.elements.html.value = input.url ? '' : (input.html || '');
    form.elements.css.value = input.url ? '' : (input.css || '');
    form.elements.mode.value = previewMode || '';
    form.submit();
  }

  function showPreviews(input) {
    ['lens-frame-original', 'lens-frame-sim'].forEach(id => { $(id).hidden = false; });
    ['lens-empty-a', 'lens-empty-b'].forEach(id => { $(id).hidden = true; });
    submitPreview('lens-form-original', input, '');
    submitPreview('lens-form-sim', input, mode === 'none' ? '' : mode);
  }

  function setMode(next) {
    mode = next;
    document.querySelectorAll('.lens-modes [data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute('data-mode') === next)));
    $('lens-mode-label').textContent = MODE_LABEL[next] || next;
    if (last) submitPreview('lens-form-sim', last.input, next === 'none' ? '' : next);
  }

  /* ── Results ── */
  function swatch(hex) {
    const span = document.createElement('span');
    span.className = 'lens-sw';
    const i = document.createElement('i');
    i.style.background = hex;
    span.append(i, document.createTextNode(hex));
    return span;
  }

  function cell(tr, content, cls) {
    const td = document.createElement('td');
    if (cls) td.className = cls;
    if (content instanceof Node) td.appendChild(content); else td.textContent = content;
    tr.appendChild(td);
  }

  const passText = (ok, ratio) => (ok ? `✓ ${ratio}` : `✗ ${ratio}`);

  function render(result, source) {
    $('lens-results').hidden = false;
    const score = result.score;
    $('lens-score-num').textContent = score === null ? '–' : String(score);
    $('lens-gauge-val').setAttribute('stroke-dashoffset', String(GAUGE * (1 - (score || 0) / 100)));
    $('lens-grade').textContent = result.grade;
    const s = result.summary;
    $('lens-meta').textContent = `${s.pairs} colour pairs · ${s.failingNormal} fail AA · ${s.failingCvd} fail for colour-blind users`;

    const body = $('lens-table');
    body.textContent = '';
    if (!result.pairs.length) {
      const tr = document.createElement('tr'); cell(tr, 'No text colours found. Add CSS with color / background rules.'); tr.firstChild.colSpan = 8; body.appendChild(tr);
    }
    result.pairs.slice(0, 120).forEach(p => {
      const tr = document.createElement('tr');
      const code = document.createElement('code'); code.textContent = p.selector;
      cell(tr, code);
      cell(tr, swatch(p.fg));
      cell(tr, swatch(p.bg));
      cell(tr, `${p.ratios.normal}:1`);
      cell(tr, p.aa ? 'Pass' : 'Fail', p.aa ? 'lens-pass' : 'lens-fail');
      ['protanopia', 'deuteranopia', 'tritanopia'].forEach(t => cell(tr, passText(p.ratios[t] >= 4.5, p.ratios[t]), p.ratios[t] >= 4.5 ? 'lens-pass' : 'lens-fail'));
      body.appendChild(tr);
    });

    const pal = $('lens-palette');
    pal.textContent = '';
    result.fixes.slice(0, 24).forEach(f => {
      const box = document.createElement('div');
      box.className = 'lens-fix';
      const chip = (fg, ratio) => { const c = document.createElement('span'); c.className = 'lens-fix__chip'; c.style.background = f.bg; c.style.color = fg; c.textContent = `${fg} · ${ratio}:1`; return c; };
      const arrow = document.createElement('span'); arrow.textContent = '→'; arrow.setAttribute('aria-label', 'becomes');
      box.append(chip(f.from, f.before), arrow, chip(f.to, f.after));
      box.title = f.selector;
      pal.appendChild(box);
    });
    $('lens-fix-note').textContent = result.fixes.length
      ? `${result.fixes.length} text colour${result.fixes.length === 1 ? '' : 's'} adjusted to reach 4.5:1 for normal vision and all three colour-blindness types, keeping each hue.`
      : 'Every text colour already passes. Your palette is listed below for reuse.';
    $('lens-css-out').textContent = result.fixedCss;
    $('lens-pal-name').value = $('lens-pal-name').value || `${source === 'Pasted HTML/CSS' ? 'My site' : source.replace(/^https?:\/\//, '').split('/')[0]} — safe palette`;
  }

  /* ── Scan ── */
  async function scan(input) {
    const source = input.url || 'Pasted HTML/CSS';
    status(input.url ? `Scanning ${input.url}…` : 'Scanning your code…');
    let result; let scanRec;
    try {
      const data = await api('scan', input);
      result = data.result; scanRec = data.scan;
      status(input.url ? `Scanned ${data.scan.source}${data.stylesheets ? ` and ${data.stylesheets} stylesheet${data.stylesheets === 1 ? '' : 's'}` : ''}.` : 'Scanned your code.');
    } catch (err) {
      if (input.url || !core) { status(err.message, true); return; }
      result = core.audit(input); // offline / static hosting: score in the browser
      scanRec = { id: `local_${Date.now()}`, source, kind: 'code', score: result.score, summary: result.summary, createdAt: new Date().toISOString() };
      status('Scored in your browser (the server is not reachable).');
    }
    last = { input, result, source: scanRec.source || source };
    render(result, last.source);
    showPreviews(input);
    writeLocal(LOCAL_SCANS, [scanRec].concat(readLocal(LOCAL_SCANS).filter(s => s.id !== scanRec.id)));
    renderLists();
  }

  function codeInput() { return { html: $('lens-html').value, css: $('lens-css').value }; }

  function scanUrl() {
    const value = $('lens-url').value.trim();
    let ok = false;
    try { ok = ['http:', 'https:'].includes(new URL(value).protocol); } catch (e) { ok = false; }
    if (!ok) { status('Enter a full web address, for example https://example.com', true); $('lens-url').focus(); return; }
    scan({ url: value });
  }

  function scheduleCodeScan() {
    clearTimeout(timer);
    const input = codeInput();
    if ((input.html + input.css).trim().length < 20) return;
    timer = setTimeout(() => scan(input), 900);
  }

  /* ── History lists (server + this browser) ── */
  function mergeById(a, b) {
    const seen = new Set(); const out = [];
    a.concat(b).forEach(x => { if (x && !seen.has(x.id)) { seen.add(x.id); out.push(x); } });
    return out.sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
  }

  async function renderLists() {
    let scans = readLocal(LOCAL_SCANS); let pals = readLocal(LOCAL_PALS);
    try { const [s, p] = await Promise.all([api('scans'), api('palettes')]); scans = mergeById(scans, s.scans || []); pals = mergeById(pals, p.palettes || []); } catch (e) { /* offline: local history only */ }
    const list = $('lens-scans');
    list.textContent = '';
    scans.slice(0, 8).forEach(s => {
      const li = document.createElement('li');
      const src = document.createElement('span'); src.className = 'lens-list__src'; src.textContent = s.source; src.title = s.source;
      const sc = document.createElement('span'); sc.className = 'lens-list__score'; sc.textContent = s.score === null || s.score === undefined ? '–' : `${s.score}/100`;
      li.append(src, sc);
      list.appendChild(li);
    });
    if (!list.children.length) { const li = document.createElement('li'); li.textContent = 'No scans yet.'; list.appendChild(li); }

    const pl = $('lens-palettes');
    pl.textContent = '';
    pals.slice(0, 8).forEach(p => {
      const li = document.createElement('li');
      const name = document.createElement('span'); name.className = 'lens-list__src'; name.textContent = p.name;
      const sws = document.createElement('span'); sws.className = 'lens-sw';
      (p.colors || []).slice(0, 6).forEach(c => { const i = document.createElement('i'); i.style.background = c.hex; i.title = c.hex; sws.appendChild(i); });
      const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'btn btn--ghost btn--sm'; copy.textContent = 'Copy CSS';
      copy.setAttribute('aria-label', `Copy CSS for ${p.name}`);
      copy.addEventListener('click', () => copyText(p.css));
      li.append(name, sws, copy);
      pl.appendChild(li);
    });
    if (!pl.children.length) { const li = document.createElement('li'); li.textContent = 'No saved palettes yet.'; pl.appendChild(li); }
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast('CSS copied to the clipboard'); } catch (e) { toast('Copy failed — select the CSS and copy it by hand', 'error'); }
  }

  async function savePalette() {
    if (!last) return;
    const name = $('lens-pal-name').value.trim();
    if (!name) { status('Give the palette a name first.', true); $('lens-pal-name').focus(); return; }
    const body = { name, source: last.source, score: last.result.score, css: last.result.fixedCss, colors: last.result.palette.map(p => ({ hex: p.hex, role: p.role })) };
    if (!body.colors.length) { status('There are no colours to save yet.', true); return; }
    let rec;
    try { rec = (await api('palettes', body)).palette; } catch (e) { rec = Object.assign({ id: `local_${Date.now()}`, createdAt: new Date().toISOString() }, body); }
    writeLocal(LOCAL_PALS, [rec].concat(readLocal(LOCAL_PALS)));
    status(`Saved palette “${rec.name}”.`);
    toast('Palette saved');
    renderLists();
  }

  function download() {
    if (!last) return;
    const blob = new Blob([last.result.fixedCss], { type: 'text/css' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'a11y-lens-palette.css';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function loadFiles(files) {
    const list = Array.prototype.slice.call(files || []).filter(f => f.size <= 300 * 1024);
    if (!list.length) { status('Choose .html or .css files up to 300 KB each.', true); return; }
    Promise.all(list.map(f => f.text().then(text => ({ name: f.name, text })))).then(items => {
      items.forEach(it => {
        const target = /\.css$/i.test(it.name) ? $('lens-css') : $('lens-html');
        target.value = target.value ? `${target.value}\n${it.text}` : it.text;
      });
      scan(codeInput());
    });
  }

  function init() {
    if (!$('lens-url-form')) return;
    const selectTab = initTabs();
    $('lens-url-form').addEventListener('submit', e => { e.preventDefault(); scanUrl(); });
    $('lens-url').addEventListener('paste', () => setTimeout(() => { if (/^https?:\/\/\S+\.\S+/.test($('lens-url').value.trim())) scanUrl(); }, 0));
    ['lens-html', 'lens-css'].forEach(id => $(id).addEventListener('input', scheduleCodeScan));
    $('lens-run').addEventListener('click', () => scan(codeInput()));
    $('lens-sample').addEventListener('click', () => { $('lens-html').value = SAMPLE_HTML; $('lens-css').value = SAMPLE_CSS; scan(codeInput()); });
    $('lens-files').addEventListener('change', e => loadFiles(e.target.files));
    document.querySelectorAll('.lens-modes [data-mode]').forEach(b => b.addEventListener('click', () => setMode(b.getAttribute('data-mode'))));
    $('lens-copy').addEventListener('click', () => last && copyText(last.result.fixedCss));
    $('lens-download').addEventListener('click', download);
    $('lens-save').addEventListener('click', savePalette);
    renderLists();
    const q = new URLSearchParams(location.search);
    if (q.get('url')) { $('lens-url').value = q.get('url').slice(0, 2048); scanUrl(); } else if (q.get('sample') !== null) { selectTab($('lens-tab-code')); $('lens-sample').click(); }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.OfferVaultLens = { scan, setMode };
})();
