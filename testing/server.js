/**
 * @fileoverview Local production-like server for E2E / Lighthouse / a11y tests:
 * serves frontend/, mounts the real serverless handlers, and applies the
 * headers declared in vercel.json. Usage: node testing/server.js [port]
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const FRONT = path.join(ROOT, 'frontend');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
const handlers = {
  auth: require('../backend/api/auth'), offers: require('../backend/api/offers'),
  verify: require('../backend/api/verify'), fraud: require('../backend/api/fraud'),
  privacy: require('../backend/api/privacy'), a11y: require('../backend/api/a11y'),
  recruiters: require('../backend/api/recruiters'),
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm', '.webp': 'image/webp', '.txt': 'text/plain', '.xml': 'application/xml', '.webmanifest': 'application/manifest+json' };

function applyHeaders(urlPath, res) {
  const rule = cfg.routes.find(r => new RegExp(`^${r.src}$`).test(urlPath));
  // Vercel applies route headers before the function runs; the function may then override them
  if (rule && rule.headers) Object.entries(rule.headers).forEach(([k, v]) => res.setHeader(k, v));
}

function server() {
  return http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    applyHeaders(urlPath, res);
    const m = urlPath.match(/^\/api\/(auth|offers|verify|fraud|privacy|health|a11y|recruiters)/);
    if (m) {
      let raw = '';
      req.on('data', c => { raw += c; if (raw.length > 1024 * 1024) req.destroy(); });
      req.on('end', () => {
        if (raw && /json/.test(req.headers['content-type'] || '')) { try { req.body = JSON.parse(raw); } catch { req.body = raw; } } else if (raw && /x-www-form-urlencoded/.test(req.headers['content-type'] || '')) { req.body = Object.fromEntries(new URLSearchParams(raw)); } else req.body = raw || undefined;
        res.status = c => { res.statusCode = c; return res; };
        res.json = d => { if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(d)); return res; };
        const name = m[1] === 'health' ? 'privacy' : m[1];
        handlers[name](req, res);
      });
      return;
    }
    let file = path.join(FRONT, urlPath === '/' ? 'index.html' : urlPath);
    if (!file.startsWith(FRONT)) { res.statusCode = 403; res.end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    fs.readFile(file, (err, buf) => {
      if (err) { res.statusCode = 404; res.setHeader('Content-Type', 'text/plain'); res.end('Not found'); return; }
      res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
      res.end(buf);
    });
  });
}

if (require.main === module) {
  const port = Number(process.argv[2]) || 8078;
  server().listen(port, () => process.stdout.write(`OfferVault test server on http://localhost:${port}\n`));
}
module.exports = { server };
