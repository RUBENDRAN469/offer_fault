/**
 * @fileoverview Unit tests for backend utilities: validation edge cases, password hashing
 * fallbacks, store helpers (indexes, statuses, bands) and security helpers.
 */
'use strict';

const crypto = require('crypto');
const { assert, describe, run } = require('../helpers');
const V = require('../../backend/utils/validation');
const H = require('../../backend/utils/hash');
const store = require('../../backend/utils/store');
const S = require('../../backend/utils/security');

describe('validation', async () => {
  assert('email trimmed + lower-cased', V.validateEmail('  A@B.CO ').value === 'a@b.co');
  assert('email non-string rejected', !V.validateEmail(42).valid);
  assert('email empty rejected', !V.validateEmail('   ').valid);
  assert('email > 254 chars rejected', !V.validateEmail(`${'a'.repeat(250)}@b.co`).valid);
  assert('password needs a digit', !V.validatePassword('abcdefgh').valid);
  assert('password needs a letter', !V.validatePassword('12345678').valid);
  assert('password max 128', !V.validatePassword(`a1${'x'.repeat(130)}`).valid);
  assert('password non-string', !V.validatePassword(null).valid);
  assert('role normalised', V.validateRole(' HR ').value === 'hr');
  assert('unknown role rejected', !V.validateRole('root').valid);
  assert('role non-string rejected', !V.validateRole(1).valid);
  assert('ORN upper-cased', V.validateOrn('orn-2026-abcd-1234-ef56').value === 'ORN-2026-ABCD-1234-EF56');
  assert('ORN non-string rejected', !V.validateOrn(null).valid);
  assert('control chars stripped', V.sanitizeText('a\u0000b\u0007c').value === 'abc');
  assert('text over limit rejected', !V.sanitizeText('abcdef', 3).valid);
  assert('text non-string rejected', !V.sanitizeText(5).valid);
  assert('CTC rounds to 2dp', V.validateCtc('12.345').value === 12.35);
  assert('CTC NaN rejected', !V.validateCtc('abc').valid);
  assert('CTC 0 rejected', !V.validateCtc(0).valid);
  assert('CTC > 500 LPA rejected', !V.validateCtc(501).valid);
  assert('date ISO normalised', V.validateDate('2027-01-15').value.startsWith('2027-01-15'));
  assert('bad date rejected', !V.validateDate('not-a-date').valid);
  assert('date non-string rejected', !V.validateDate(5).valid);
  const offer = V.validateOfferPayload({ companyName: 'X', candidateEmail: 'a@b.co', roleTitle: 'Dev', ctc: 500000, joiningDate: 'bad', probationMonths: 40, notes: 'a'.repeat(1001) });
  assert('offer payload collects every field error', offer.errors.length === 3, offer.errors.join(';'));
  const fr = V.validateFraudReportPayload({ reportedCompany: 'X', description: 'desc', orn: 'bad' });
  assert('fraud payload rejects bad ORN', !fr.valid);
});

describe('password hashing', async () => {
  await assert('empty password throws', await H.hashPassword('').then(() => false, () => true));
  await assert('overlong password throws', await H.hashPassword('x'.repeat(200)).then(() => false, () => true));
  assert('verify with missing hash → false', !(await H.verifyPassword('', 'x')));
  assert('verify with garbage hash → false', !(await H.verifyPassword('$argon2id$garbage', 'x')));
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync('legacy-pass1', salt, 32, { N: 16384, r: 8, p: 1 });
  const legacy = `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
  assert('scrypt fallback hash verifies', await H.verifyPassword(legacy, 'legacy-pass1'));
  assert('scrypt fallback rejects wrong password', !(await H.verifyPassword(legacy, 'nope')));
  assert('malformed scrypt hash rejected', !(await H.verifyPassword('scrypt$00$11', 'x')));
  assert('scrypt hashes upgrade to Argon2id', H.needsRehash(legacy) === true);
  assert('current Argon2id hash needs no rehash', H.needsRehash(await H.hashPassword('fresh-pass1')) === false);
  assert('needsRehash on empty → false', H.needsRehash('') === false);
  assert('sha256Hex known vector', H.sha256Hex('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

describe('store helpers', async () => {
  store._reset();
  assert('bands cover every range', ['Not disclosed', 'Below ₹3 LPA', '₹3–6 LPA', '₹6–10 LPA', '₹10–15 LPA', '₹15–20 LPA', 'Above ₹20 LPA']
    .every((b, i) => store.ctcToBand([0, 200000, 400000, 800000, 1200000, 1800000, 2500000][i]) === b));
  const a = store.fingerprintOf({ companyName: 'Acme ', candidateEmail: 'A@B.co', roleTitle: 'Dev', ctc: 1, joiningDate: '2027-01-01T00:00:00Z' });
  const b = store.fingerprintOf({ companyName: 'acme', candidateEmail: 'a@b.co', roleTitle: ' dev', ctc: 1, joiningDate: '2027-01-01' });
  assert('fingerprint normalises case / spacing / time', a === b);
  const o = { orn: 'ORN-2026-TEST-0000-0001', fingerprint: 'f'.repeat(64), candidateEmail: 'c@x.co', issuedBy: 'h@x.co', companyName: 'T' };
  store.addOffer(o);
  assert('findByFingerprint O(1) hit', store.findByFingerprint('f'.repeat(64)) === o);
  assert('findByFingerprint miss → null', store.findByFingerprint('0'.repeat(64)) === null);
  assert('offersFor candidate', store.offersFor('candidate', 'c@x.co').length === 1);
  assert('offersFor issuer', store.offersFor('issuer', 'h@x.co').length === 1);
  assert('offersFor unknown → []', store.offersFor('issuer', 'nobody@x.co').length === 0);
  assert('reassignCandidate moves index', store.reassignCandidate('c@x.co', 'anon@x.invalid') === 1 && store.offersFor('candidate', 'anon@x.invalid').length === 1);
  assert('reassign unknown → 0', store.reassignCandidate('nobody@x.co', 'z') === 0);
  assert('blacklist check (seeded scammer)', store.isBlacklisted('globalsoft technologies'));
  assert('blacklist check (clean company)', !store.isBlacklisted('TechCorp India Ltd'));
  store.audit('a', 'X', 't'); store.audit('b', 'Y', 't');
  const log = store.auditLog;
  assert('audit chain links previous hash', log[log.length - 1].prev === log[log.length - 2].hash);
  store._reset();
});

describe('security helpers', async () => {
  const t = S.signToken({ email: 'x@y.co', role: 'hr' });
  assert('round-trip token', S.verifyTokenString(t).role === 'hr');
  assert('oversized token rejected', S.verifyTokenString('a'.repeat(3000)) === null);
  assert('non-string token rejected', S.verifyTokenString(null) === null);
  assert('cookie parser', S.parseCookies({ headers: { cookie: 'a=1; ov_session=abc%3D' } }).ov_session === 'abc=');
  assert('cookie auth path', S.authenticate({ headers: { cookie: `ov_session=${t}` } }).viaCookie === true);
  assert('no credentials → null user', S.authenticate({ headers: {} }).user === null);
  assert('JSON string body parsed', S.readJsonBody({ body: '{"a":1}' }).body.a === 1);
  assert('array body rejected', !S.readJsonBody({ body: [1] }).ok);
  assert('empty body → {}', S.readJsonBody({ body: '' }).ok);
  assert('same-origin detection', S.isSameOrigin({ headers: { host: 'a.test' } }, 'https://a.test') && !S.isSameOrigin({ headers: { host: 'a.test' } }, 'not a url'));
  assert('GET skips CSRF', S.csrfOk({ method: 'GET', headers: {} }, true));
  assert('cookie write without Origin blocked', !S.csrfOk({ method: 'POST', headers: { 'content-type': 'application/json' } }, true));
  const r = { statusCode: 0, end(x) { this.out = x; } };
  S.send(r, 418, { ok: true });
  assert('send() works with plain Node res', r.statusCode === 418 && JSON.parse(r.out).ok);
  const crash = S.safeHandler(async () => { throw new Error('secret stack'); });
  const r2 = { statusCode: 0, end(x) { this.out = x; } };
  await crash({}, r2);
  assert('safeHandler hides error details', r2.statusCode === 500 && !r2.out.includes('secret'));
});

run('OfferVault — Backend utility unit tests');
