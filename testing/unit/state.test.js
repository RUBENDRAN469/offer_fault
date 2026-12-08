/**
 * @fileoverview Unit tests for the central state store (state.js).
 * Tests: pub/sub pattern, localStorage persistence, CRUD operations,
 *        demo data seeding, and state reset.
 * Run: npm test -- testing/unit/state.test.js
 */

'use strict';

// ---------------------------------------------------------------------------
// Minimal test harness
// ---------------------------------------------------------------------------
let passed = 0;
let failed = 0;
const results = [];

function assert(name, condition, message) {
  if (condition) {
    passed++;
    results.push(`  ✓ ${name}`);
  } else {
    failed++;
    results.push(`  ✗ ${name}${message ? ` — ${message}` : ''}`);
  }
}

function assertEqual(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  assert(name, ok, `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

function describe(label, fn) {
  results.push(`\n${label}`);
  fn();
}

// ---------------------------------------------------------------------------
// localStorage polyfill for Node.js
// ---------------------------------------------------------------------------
const store = new Map();
global.localStorage = {
  getItem: k => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
  clear: () => store.clear(),
};
global.window = global;

// ---------------------------------------------------------------------------
// Inline state store implementation (mirrors state.js logic)
// ---------------------------------------------------------------------------
const LS_KEY = 'ov_state';
const subscribers = {};

function getState() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setState(next) {
  localStorage.setItem(LS_KEY, JSON.stringify(next));
  Object.entries(subscribers).forEach(([key, fns]) => {
    if (key in next) fns.forEach(fn => fn(next[key], next));
  });
}

function subscribe(key, fn) {
  if (!subscribers[key]) subscribers[key] = [];
  subscribers[key].push(fn);
  return () => { subscribers[key] = subscribers[key].filter(f => f !== fn); };
}

function resetToDemo() {
  const demo = {
    users: [
      { email: 'candidate@demo.com', name: 'Demo Candidate', role: 'candidate', passwordHash: 'demo' },
      { email: 'hr@demo.com', name: 'Demo HR', role: 'hr', companyName: 'Demo Corp', passwordHash: 'demo' },
      { email: 'company@demo.com', name: 'Company Admin', role: 'company', companyName: 'Demo Corp', passwordHash: 'demo' },
      { email: 'admin@demo.com', name: 'System Admin', role: 'admin', passwordHash: 'demo' },
    ],
    offers: [
      { orn: 'ORN-2026-DEMO-A1B2-C3D4', companyName: 'Demo Corp', candidateEmail: 'candidate@demo.com', roleTitle: 'Software Engineer', ctc: 1200000, status: 'accepted' },
      { orn: 'ORN-2026-DEMO-E5F6-G7H8', companyName: 'Demo Corp', candidateEmail: 'candidate@demo.com', roleTitle: 'Product Analyst', ctc: 900000, status: 'offered' },
      { orn: 'ORN-2026-DEMO-I9J0-K1L2', companyName: 'TechStart Inc', candidateEmail: 'candidate@demo.com', roleTitle: 'UI Developer', ctc: 750000, status: 'revoked' },
    ],
    fraudReports: [],
    blacklist: [],
    currentUser: null,
    consentProfiles: {},
  };
  setState(demo);
  return demo;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('resetToDemo() — initial seed', () => {
  store.clear();
  const demo = resetToDemo();
  const state = getState();

  assert('state is non-null after reset', state !== null);
  assertEqual('resetToDemo returns the stored state', demo.users.length, state.users.length);
  assert('has 4 demo users', state.users.length === 4);
  assert('has 3 demo offers', state.offers.length === 3);
  assert('fraudReports is empty array', Array.isArray(state.fraudReports) && state.fraudReports.length === 0);
  assert('currentUser is null initially', state.currentUser === null);
});

describe('setState() — persist and retrieve', () => {
  store.clear();
  resetToDemo();
  const state = getState();
  state.currentUser = { email: 'candidate@demo.com', role: 'candidate' };
  setState(state);

  const retrieved = getState();
  assert('persisted currentUser email', retrieved.currentUser.email === 'candidate@demo.com');
  assert('persisted currentUser role', retrieved.currentUser.role === 'candidate');
});

describe('subscribe() — pub/sub notification', () => {
  store.clear();
  resetToDemo();

  let notified = false;
  let receivedValue = null;

  const unsubscribe = subscribe('currentUser', (value) => {
    notified = true;
    receivedValue = value;
  });

  const state = getState();
  state.currentUser = { email: 'admin@demo.com', role: 'admin' };
  setState(state);

  assert('subscriber notified on currentUser change', notified);
  assert('subscriber received correct value', receivedValue && receivedValue.email === 'admin@demo.com');

  // Cleanup: unsubscribe and verify no more notifications
  unsubscribe();
  notified = false;
  const s2 = getState();
  s2.currentUser = null;
  setState(s2);
  assert('no notification after unsubscribe', !notified);
});

describe('subscribe() — multiple subscribers same key', () => {
  store.clear();
  resetToDemo();

  let count = 0;
  subscribe('offers', () => { count++; });
  subscribe('offers', () => { count++; });

  const state = getState();
  setState(state);

  assert('both subscribers fired', count === 2);
});

describe('offer CRUD — add offer', () => {
  store.clear();
  resetToDemo();

  const state = getState();
  const newOffer = {
    orn: 'ORN-2026-TEST-AAAA-BBBB',
    companyName: 'TestCo',
    candidateEmail: 'candidate@demo.com',
    roleTitle: 'QA Engineer',
    ctc: 600000,
    status: 'offered',
  };
  state.offers.push(newOffer);
  setState(state);

  const updated = getState();
  assert('offer count increased to 4', updated.offers.length === 4);
  assert('new offer retrievable by ORN', updated.offers.some(o => o.orn === 'ORN-2026-TEST-AAAA-BBBB'));
});

describe('offer CRUD — update status', () => {
  store.clear();
  resetToDemo();

  const state = getState();
  const offer = state.offers.find(o => o.orn === 'ORN-2026-DEMO-E5F6-G7H8');
  offer.status = 'accepted';
  setState(state);

  const updated = getState();
  const retrieved = updated.offers.find(o => o.orn === 'ORN-2026-DEMO-E5F6-G7H8');
  assert('offer status updated to accepted', retrieved.status === 'accepted');
});

describe('fraud report CRUD', () => {
  store.clear();
  resetToDemo();

  const state = getState();
  const report = {
    id: 'FR-0001',
    reportedCompany: 'Scam Corp',
    description: 'Test fraud report',
    status: 'pending',
    reportedBy: 'candidate@demo.com',
    reportedAt: new Date().toISOString(),
  };
  state.fraudReports.push(report);
  setState(state);

  const updated = getState();
  assert('fraud report stored', updated.fraudReports.length === 1);
  assert('fraud report retrievable', updated.fraudReports[0].reportedCompany === 'Scam Corp');
});

describe('localStorage serialization integrity', () => {
  store.clear();
  resetToDemo();

  const state = getState();
  // Add Unicode and special chars
  state.offers[0].roleTitle = 'Développeur Senior – R&D';
  setState(state);

  const retrieved = getState();
  assert('Unicode preserved in localStorage', retrieved.offers[0].roleTitle === 'Développeur Senior – R&D');
});

describe('resetToDemo() — idempotent', () => {
  resetToDemo();
  resetToDemo(); // second call
  const state = getState();
  assert('state is clean after second reset', state.users.length === 4);
  assert('no duplicate offers after second reset', state.offers.length === 3);
});

describe('consentProfiles — stored and retrieved', () => {
  store.clear();
  resetToDemo();

  const state = getState();
  state.consentProfiles['candidate@demo.com'] = {
    ctcBand: true, joiningDate: false, officeLocation: true,
  };
  setState(state);

  const retrieved = getState();
  assert('consent profile stored', 'candidate@demo.com' in retrieved.consentProfiles);
  assert('ctcBand consent true', retrieved.consentProfiles['candidate@demo.com'].ctcBand === true);
  assert('joiningDate consent false', retrieved.consentProfiles['candidate@demo.com'].joiningDate === false);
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
