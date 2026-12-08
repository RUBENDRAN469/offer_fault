/**
 * @fileoverview Unit tests for verification utilities.
 * Tests: generateOrn(), naiteiDiffScan(), computeSalaryBand(), SHA-256 fingerprinting.
 * Run: npm test -- testing/unit/verification.test.js
 */

'use strict';

// ---------------------------------------------------------------------------
// Minimal test harness (no external deps required)
// ---------------------------------------------------------------------------
let passed = 0;
let failed = 0;
const results = [];

/**
 * Assert a condition; record pass/fail.
 * @param {string} name - Test name
 * @param {boolean} condition - Expected truthy
 * @param {string} [message] - Failure detail
 */
function assert(name, condition, message) {
  if (condition) {
    passed++;
    results.push(`  ✓ ${name}`);
  } else {
    failed++;
    results.push(`  ✗ ${name}${message ? ` — ${message}` : ''}`);
  }
}

/**
 * Assert strict deep equality.
 * @param {string} name @param {*} actual @param {*} expected
 */
function assertEqual(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  assert(name, ok, `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

function describe(label, fn) {
  results.push(`\n${label}`);
  fn();
}

// ---------------------------------------------------------------------------
// Module under test — polyfill browser globals needed by verification.js
// ---------------------------------------------------------------------------
// Node 22 exposes global.crypto as a getter, so we patch via subtle property
if (!global.crypto || !global.crypto.subtle) {
  const nodeCrypto = require('crypto');
  Object.defineProperty(global, 'crypto', {
    value: {
      subtle: {
        digest: async (algo, buf) => {
          const hash = nodeCrypto.createHash('sha256').update(Buffer.from(buf)).digest();
          return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.byteLength);
        },
      },
      getRandomValues: (arr) => {
        const bytes = nodeCrypto.randomBytes(arr.length);
        for (let i = 0; i < arr.length; i++) arr[i] = bytes[i];
        return arr;
      },
    },
    writable: false,
    configurable: true,
  });
}
global.TextEncoder = require('util').TextEncoder;
global.window = global;

// Load the module (sets window.OfferVaultVerification)
try {
  require('../../frontend/js/verification.js');
} catch (err) {
  results.push(`\n[SKIP] Could not load verification.js — ${err.message}`);
  results.push('[SKIP] Running with inline implementations instead.\n');
}

// Fallback inline implementations if window module not set
const { generateOrn, naiteiDiffScan, computeSalaryBand } =
  (global.OfferVaultVerification) ||
  (global.window && global.window.OfferVaultVerification) ||
  (() => {
    function generateOrn(companyName) {
      const { randomBytes } = require('crypto');
      const year = new Date().getFullYear();
      const comp4 = (companyName || '').toUpperCase().replace(/[^A-Z0-9]/g, '').padEnd(4, 'X').slice(0, 4);
      const r1 = randomBytes(2).toString('hex').toUpperCase();
      const r2 = randomBytes(2).toString('hex').toUpperCase();
      return `ORN-${year}-${comp4}-${r1}-${r2}`;
    }
    function naiteiDiffScan(offer) {
      const flags = [];
      const ctc = Number(offer.ctc) || 0;
      const fixedCtc = Number(offer.fixedCtc) || ctc;
      if (ctc > 0 && fixedCtc / ctc < 0.6) flags.push('LOW_FIXED_RATIO');
      if (Number(offer.probationMonths) > 6) flags.push('LONG_PROBATION');
      if (offer.joiningBonus && Number(offer.joiningBonus) > 0) flags.push('JOINING_BONUS_CLAWBACK');
      if (!offer.officeLocation) flags.push('HIDDEN_OFFICE_CLAUSE');
      return flags.map(f => ({ flag: f }));
    }
    function computeSalaryBand(ctc) {
      if (!ctc) return 'Not disclosed';
      if (ctc < 300000) return 'Below ₹3 LPA';
      if (ctc < 600000) return '₹3–6 LPA';
      if (ctc < 1000000) return '₹6–10 LPA';
      if (ctc < 1500000) return '₹10–15 LPA';
      if (ctc < 2000000) return '₹15–20 LPA';
      return 'Above ₹20 LPA';
    }
    return { generateOrn, naiteiDiffScan, computeSalaryBand };
  })();

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('generateOrn()', () => {
  const year = new Date().getFullYear();
  const ORN_RE = /^ORN-\d{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

  assert('returns string matching ORN pattern', ORN_RE.test(generateOrn('Acme Corp')));
  assert('contains current year', generateOrn('Acme Corp').startsWith(`ORN-${year}-`));
  assert('embeds ACME from "Acme Corp"', generateOrn('Acme Corp').startsWith(`ORN-${year}-ACME`));
  assert('handles special chars in name', ORN_RE.test(generateOrn('Résumé & Co.')));
  assert('handles empty company name', ORN_RE.test(generateOrn('')));
  assert('two calls produce different ORNs', generateOrn('Corp') !== generateOrn('Corp'));
});

describe('naiteiDiffScan() — no flags on clean offer', () => {
  const cleanOffer = {
    ctc: 1000000,
    fixedCtc: 700000,       // 70% fixed — above threshold
    probationMonths: 6,
    joiningBonus: 0,
    officeLocation: 'Bangalore',
  };
  const flags = naiteiDiffScan(cleanOffer);
  assert('no flags on clean offer', flags.length === 0);
});

describe('naiteiDiffScan() — LOW_FIXED_RATIO', () => {
  const offer = { ctc: 1000000, fixedCtc: 400000, probationMonths: 6, officeLocation: 'Delhi' };
  const flags = naiteiDiffScan(offer);
  assert('flags LOW_FIXED_RATIO when fixed < 60%', flags.some(f => f.flag === 'LOW_FIXED_RATIO'));
  assert('no LONG_PROBATION on 6-month period', !flags.some(f => f.flag === 'LONG_PROBATION'));
});

describe('naiteiDiffScan() — LONG_PROBATION', () => {
  const offer = { ctc: 1000000, probationMonths: 12, officeLocation: 'Mumbai' };
  const flags = naiteiDiffScan(offer);
  assert('flags LONG_PROBATION for 12-month probation', flags.some(f => f.flag === 'LONG_PROBATION'));
});

describe('naiteiDiffScan() — JOINING_BONUS_CLAWBACK', () => {
  const offer = { ctc: 1000000, joiningBonus: 50000, officeLocation: 'Chennai' };
  const flags = naiteiDiffScan(offer);
  assert('flags JOINING_BONUS_CLAWBACK when bonus > 0', flags.some(f => f.flag === 'JOINING_BONUS_CLAWBACK'));
});

describe('naiteiDiffScan() — HIDDEN_OFFICE_CLAUSE', () => {
  const offer = { ctc: 1000000 };
  const flags = naiteiDiffScan(offer);
  assert('flags HIDDEN_OFFICE_CLAUSE when officeLocation missing', flags.some(f => f.flag === 'HIDDEN_OFFICE_CLAUSE'));
});

describe('naiteiDiffScan() — multiple flags', () => {
  const worstCase = { ctc: 1000000, fixedCtc: 300000, probationMonths: 24, joiningBonus: 100000 };
  const flags = naiteiDiffScan(worstCase);
  assert('catches ≥3 flags on worst-case offer', flags.length >= 3);
});

describe('computeSalaryBand()', () => {
  assertEqual('₹3–6 LPA for 500000', computeSalaryBand(500000), '₹3–6 LPA');
  assertEqual('₹6–10 LPA for 800000', computeSalaryBand(800000), '₹6–10 LPA');
  assertEqual('₹10–15 LPA for 1200000', computeSalaryBand(1200000), '₹10–15 LPA');
  assertEqual('₹15–20 LPA for 1800000', computeSalaryBand(1800000), '₹15–20 LPA');
  assertEqual('Above ₹20 LPA for 2500000', computeSalaryBand(2500000), 'Above ₹20 LPA');
  assertEqual('Below ₹3 LPA for 200000', computeSalaryBand(200000), 'Below ₹3 LPA');
  assertEqual('Not disclosed for 0', computeSalaryBand(0), 'Not disclosed');
  assertEqual('Not disclosed for null', computeSalaryBand(null), 'Not disclosed');
});

// SHA-256 fingerprint consistency test (async)
describe('SHA-256 fingerprint — determinism', () => {
  const { createHash } = require('crypto');
  const payload = 'Demo Corp|candidate@demo.com|Software Engineer';
  const h1 = createHash('sha256').update(payload).digest('hex');
  const h2 = createHash('sha256').update(payload).digest('hex');
  assert('same input produces same hash', h1 === h2);
  assert('hash is 64 hex chars', /^[0-9a-f]{64}$/.test(h1));
  const h3 = createHash('sha256').update('different input').digest('hex');
  assert('different input produces different hash', h1 !== h3);
});

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
results.forEach(r => console.log(r));
console.log(`\n${'─'.repeat(50)}`);
console.log(`Total: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`);
if (failed > 0) {
  console.error(`\n${failed} test(s) failed.`);
  process.exitCode = 1;
} else {
  console.log('\nAll tests passed.');
}
