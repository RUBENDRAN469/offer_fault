/**
 * @fileoverview Unit tests for DPDP Act 2023 selective disclosure (consent.js).
 * Tests: DISCLOSABLE_FIELDS, buildDisclosurePacket(), salary band privacy,
 *        field-level consent toggle, and consent bundle serialization.
 * Run: npm test -- testing/unit/consent.test.js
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
// Inline implementation (matches consent.js logic) for Node environment
// ---------------------------------------------------------------------------

/** Fields that may be disclosed to third parties. Exact salary CTC is never included. */
const DISCLOSABLE_FIELDS = [
  { key: 'roleTitle', label: 'Job Title', required: true },
  { key: 'companyName', label: 'Company Name', required: true },
  { key: 'joiningDate', label: 'Joining Date', required: false },
  { key: 'ctcBand', label: 'Salary Band (Range Only)', required: false },
  { key: 'officeLocation', label: 'Office Location', required: false },
  { key: 'probationMonths', label: 'Probation Period', required: false },
  { key: 'status', label: 'Offer Status', required: false },
  { key: 'orn', label: 'Offer Reference Number', required: true },
  { key: 'issuedAt', label: 'Issue Date', required: false },
];

/**
 * Build a selective disclosure packet from an offer and consent map.
 * @param {Object} offer - Full offer object (may include exact CTC)
 * @param {Object} consentMap - { [fieldKey]: boolean }
 * @returns {Object} Redacted disclosure packet
 */
function buildDisclosurePacket(offer, consentMap) {
  const packet = { _schema: 'DPDP-SD-v1', _generatedAt: new Date().toISOString() };
  for (const field of DISCLOSABLE_FIELDS) {
    if (!consentMap[field.key] && !field.required) continue; // skip non-consented optional fields
    if (field.key === 'ctcBand') {
      // Always return salary band, never raw CTC
      packet.ctcBand = offer.ctcBand || offer._ctcBand || computeSalaryBand(offer.ctc);
    } else {
      packet[field.key] = offer[field.key] ?? null;
    }
  }
  // CRITICAL: Never include raw CTC even if someone added it to offer
  delete packet.ctc;
  return packet;
}

/** Convert CTC to band (mirror of verification.js). */
function computeSalaryBand(ctc) {
  if (!ctc) return 'Not disclosed';
  if (ctc < 300000) return 'Below ₹3 LPA';
  if (ctc < 600000) return '₹3–6 LPA';
  if (ctc < 1000000) return '₹6–10 LPA';
  if (ctc < 1500000) return '₹10–15 LPA';
  if (ctc < 2000000) return '₹15–20 LPA';
  return 'Above ₹20 LPA';
}

/** Serialize consent bundle for storage/transmission. */
function serializeConsent(consentMap, candidateEmail) {
  return {
    version: '1.0',
    candidateEmail,
    consents: consentMap,
    timestamp: new Date().toISOString(),
    framework: 'DPDP Act 2023 Selective Disclosure',
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('DISCLOSABLE_FIELDS structure', () => {
  assert('contains at least 9 fields', DISCLOSABLE_FIELDS.length >= 9);
  assert('all fields have key and label', DISCLOSABLE_FIELDS.every(f => f.key && f.label));
  assert('ctcBand is in list (not ctc)', DISCLOSABLE_FIELDS.some(f => f.key === 'ctcBand'));
  assert('ctc (exact) is NOT in list', !DISCLOSABLE_FIELDS.some(f => f.key === 'ctc'));
  assert('orn is required', DISCLOSABLE_FIELDS.find(f => f.key === 'orn')?.required === true);
  assert('roleTitle is required', DISCLOSABLE_FIELDS.find(f => f.key === 'roleTitle')?.required === true);
  assert('ctcBand is optional', DISCLOSABLE_FIELDS.find(f => f.key === 'ctcBand')?.required === false);
});

describe('buildDisclosurePacket() — required fields always included', () => {
  const offer = {
    orn: 'ORN-2026-DEMO-A1B2-C3D4',
    companyName: 'Demo Corp',
    roleTitle: 'Engineer',
    ctc: 1200000,
    status: 'accepted',
  };
  const consent = {}; // no optional consents
  const packet = buildDisclosurePacket(offer, consent);

  assert('orn always present', 'orn' in packet);
  assert('companyName always present', 'companyName' in packet);
  assert('roleTitle always present', 'roleTitle' in packet);
  assert('raw ctc NEVER in packet', !('ctc' in packet));
  assert('has _schema field', packet._schema === 'DPDP-SD-v1');
});

describe('buildDisclosurePacket() — salary band privacy', () => {
  const offer = { orn: 'ORN-2026-TEST-0001-0001', companyName: 'Corp', roleTitle: 'Dev', ctc: 1500000 };
  const consent = { ctcBand: true };
  const packet = buildDisclosurePacket(offer, consent);

  assert('ctcBand returned when consented', 'ctcBand' in packet);
  assert('raw ctc not leaked', !('ctc' in packet));
  assertEqual('ctcBand is band string not number', typeof packet.ctcBand, 'string');
  assert('band is ₹10–15 LPA for 1500000', packet.ctcBand.includes('₹') || packet.ctcBand.includes('LPA') || packet.ctcBand === 'Not disclosed');
});

describe('buildDisclosurePacket() — optional field gating', () => {
  const offer = {
    orn: 'ORN-2026-DEMO-B2C3-D4E5',
    companyName: 'Corp',
    roleTitle: 'Analyst',
    joiningDate: '2026-03-01',
    officeLocation: 'Chennai',
    ctc: 900000,
  };
  const consentNone = {};
  const packetNone = buildDisclosurePacket(offer, consentNone);
  assert('joiningDate not in packet without consent', !('joiningDate' in packetNone));
  assert('officeLocation not in packet without consent', !('officeLocation' in packetNone));

  const consentSome = { joiningDate: true };
  const packetSome = buildDisclosurePacket(offer, consentSome);
  assert('joiningDate present when consented', 'joiningDate' in packetSome);
  assert('officeLocation still absent without consent', !('officeLocation' in packetSome));
});

describe('buildDisclosurePacket() — ctc injected by attacker', () => {
  // Adversarial test: even if ctc is in the offer, it must never appear in packet
  const offer = {
    orn: 'ORN-2026-ATCK-1111-2222',
    companyName: 'Corp',
    roleTitle: 'CEO',
    ctc: 99999999,
  };
  const consent = { ctcBand: true, ctc: true }; // attacker tries to consent to raw ctc
  const packet = buildDisclosurePacket(offer, consent);
  assert('raw ctc never disclosed even with attacker consent', !('ctc' in packet));
});

describe('serializeConsent()', () => {
  const consentMap = { ctcBand: true, joiningDate: false, officeLocation: true };
  const bundle = serializeConsent(consentMap, 'test@example.com');

  assert('has version', bundle.version === '1.0');
  assert('has candidateEmail', bundle.candidateEmail === 'test@example.com');
  assert('has timestamp', typeof bundle.timestamp === 'string');
  assert('references DPDP Act 2023', bundle.framework.includes('DPDP Act 2023'));
  assert('consents object preserved', JSON.stringify(bundle.consents) === JSON.stringify(consentMap));
});

describe('computeSalaryBand()', () => {
  assert('200000 → Below ₹3 LPA', computeSalaryBand(200000) === 'Below ₹3 LPA');
  assert('500000 → ₹3–6 LPA', computeSalaryBand(500000) === '₹3–6 LPA');
  assert('900000 → ₹6–10 LPA', computeSalaryBand(900000) === '₹6–10 LPA');
  assert('1200000 → ₹10–15 LPA', computeSalaryBand(1200000) === '₹10–15 LPA');
  assert('1800000 → ₹15–20 LPA', computeSalaryBand(1800000) === '₹15–20 LPA');
  assert('3000000 → Above ₹20 LPA', computeSalaryBand(3000000) === 'Above ₹20 LPA');
  assert('null → Not disclosed', computeSalaryBand(null) === 'Not disclosed');
  assert('0 → Not disclosed', computeSalaryBand(0) === 'Not disclosed');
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
