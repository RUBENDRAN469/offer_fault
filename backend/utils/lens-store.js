/**
 * @fileoverview A11y Lens data layer: scanned URLs with their audit scores, and saved
 * colour-safe theme palettes. Same pattern as utils/store.js: an in-memory repository per
 * warm serverless instance with the interface a database adapter implements
 * (see backend/db/schema.sql for the matching PostgreSQL tables). Collections are bounded.
 * @module backend/utils/lens-store
 */
'use strict';

const crypto = require('crypto');

const MAX_SCANS = 500;
const MAX_PALETTES = 500;
let db = { scans: [], palettes: [] };

const id = prefix => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;

/**
 * Record a scan.
 * @param {{ source: string, kind: 'url'|'code', score: number|null, summary: Object }} s
 * @returns {Object} stored record
 */
function addScan(s) {
  const rec = {
    id: id('scan'), source: String(s.source).slice(0, 300), kind: s.kind === 'url' ? 'url' : 'code',
    score: Number.isFinite(s.score) ? s.score : null, summary: s.summary || {}, createdAt: new Date().toISOString(),
  };
  db.scans.unshift(rec);
  if (db.scans.length > MAX_SCANS) db.scans.length = MAX_SCANS;
  return rec;
}

/**
 * Save a palette.
 * @param {{ name: string, source?: string, score?: number|null, colors: Array<{hex:string, role:string}>, css: string }} p
 * @returns {Object}
 */
function addPalette(p) {
  const rec = {
    id: id('pal'), name: String(p.name).slice(0, 60), source: String(p.source || '').slice(0, 300),
    score: Number.isFinite(p.score) ? p.score : null, colors: p.colors.slice(0, 24), css: String(p.css).slice(0, 20000),
    createdAt: new Date().toISOString(),
  };
  db.palettes.unshift(rec);
  if (db.palettes.length > MAX_PALETTES) db.palettes.length = MAX_PALETTES;
  return rec;
}

const listScans = (n = 20) => db.scans.slice(0, n);
const listPalettes = (n = 20) => db.palettes.slice(0, n);

module.exports = { addScan, addPalette, listScans, listPalettes, MAX_SCANS, MAX_PALETTES, _reset() { db = { scans: [], palettes: [] }; } };
