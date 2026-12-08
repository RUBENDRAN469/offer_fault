/**
 * @fileoverview API integration tests — full OfferTrust workflows through the real handlers:
 * auth → issue offer → duplicate detection → candidate accept → lifecycle → consent-gated
 * compensation → public verification → fraud report → admin confirm → blacklist → appeal →
 * DPDP export / erasure → audit chain.
 */
'use strict';

const { assert, describe, call, run } = require('../helpers');
const auth = require('../../backend/api/auth');
const offers = require('../../backend/api/offers');
const verify = require('../../backend/api/verify');
const fraud = require('../../backend/api/fraud');
const privacy = require('../../backend/api/privacy');
const store = require('../../backend/utils/store');
const recruitersApi = require('../../backend/api/recruiters');

const T = {};
async function login(email) {
  const r = await call(auth, { method: 'POST', url: '/api/auth', body: { email, password: 'demo123' } });
  return r.body && r.body.token;
}

describe('Auth', async () => {
  const ok = await call(auth, { method: 'POST', url: '/api/auth', body: { email: 'candidate@demo.com', password: 'demo123' } });
  assert('200 on valid demo credentials', ok.statusCode === 200, String(ok.statusCode));
  assert('signed 3-part token returned', typeof ok.body.token === 'string' && ok.body.token.split('.').length === 3);
  assert('HttpOnly + SameSite=Strict session cookie set', /HttpOnly/.test(ok.headers['set-cookie']) && /SameSite=Strict/.test(ok.headers['set-cookie']));
  assert('password hash never returned', !JSON.stringify(ok.body).includes('argon2') && !('passwordHash' in ok.body.user));
  const bad = await call(auth, { method: 'POST', url: '/api/auth', body: { email: 'candidate@demo.com', password: 'wrong' } });
  assert('401 on wrong password', bad.statusCode === 401);
  const unknown = await call(auth, { method: 'POST', url: '/api/auth', body: { email: 'nobody@demo.com', password: 'wrong' } });
  assert('same generic error for unknown user (no enumeration)', unknown.statusCode === 401 && unknown.body.error === bad.body.error);
  const reg = await call(auth, { method: 'POST', url: '/api/auth/register', body: { email: 'meera@example.com', password: 'StrongPass123', role: 'candidate', name: 'Meera Nair', consent: true } });
  assert('201 on registration with consent', reg.statusCode === 201, JSON.stringify(reg.body));
  const noConsent = await call(auth, { method: 'POST', url: '/api/auth/register', body: { email: 'x1@example.com', password: 'StrongPass123', role: 'candidate', name: 'X', consent: false } });
  assert('400 when DPDP consent not given', noConsent.statusCode === 400);
  const dup = await call(auth, { method: 'POST', url: '/api/auth/register', body: { email: 'meera@example.com', password: 'StrongPass123', role: 'candidate', name: 'Meera', consent: true } });
  assert('409 on duplicate email', dup.statusCode === 409);
  const me = await call(auth, { method: 'GET', url: '/api/auth/me', token: ok.body.token });
  assert('GET /me returns identity', me.statusCode === 200 && me.body.user.role === 'candidate');
  T.candidate = ok.body.token;
  T.hr = await login('hr@demo.com');
  T.company = await login('company@demo.com');
  T.admin = await login('admin@demo.com');
  assert('all four demo roles can log in', T.hr && T.company && T.admin);
});

describe('HR issues offer + duplicate detection', async () => {
  const body = { companyName: 'TechCorp India Ltd', candidateEmail: 'candidate@demo.com', roleTitle: 'Backend Engineer', ctc: 1400000, joiningDate: '2027-01-15', probationMonths: 6, officeLocation: 'Bengaluru' };
  const c = await call(offers, { method: 'POST', url: '/api/offers', token: T.hr, body });
  assert('201 offer created', c.statusCode === 201, JSON.stringify(c.body));
  assert('ORN matches ORN-YYYY-XXXX-XXXX-XXXX', /^ORN-\d{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(c.body.orn));
  assert('64-hex SHA-256 fingerprint', /^[0-9a-f]{64}$/.test(c.body.fingerprint));
  T.orn = c.body.orn; T.fp = c.body.fingerprint;
  const d = await call(offers, { method: 'POST', url: '/api/offers', token: T.hr, body: { ...body, roleTitle: '  backend engineer ' } });
  assert('409 duplicate (normalised terms) blocked', d.statusCode === 409 && d.body.existingOrn === T.orn);
  const bl = await call(offers, { method: 'POST', url: '/api/offers', token: T.hr, body: { ...body, companyName: 'GlobalSoft Technologies' } });
  assert('403 blacklisted company cannot issue offers', bl.statusCode === 403);
  const cand = await call(offers, { method: 'POST', url: '/api/offers', token: T.candidate, body });
  assert('403 candidate cannot issue offers', cand.statusCode === 403);
});

describe('Lifecycle statuses', async () => {
  const acc = await call(offers, { method: 'PATCH', url: `/api/offers/${T.orn}`, token: T.candidate, body: { status: 'accepted' } });
  assert('candidate accepts → accepted', acc.statusCode === 200 && acc.body.status === 'accepted');
  const illegal = await call(offers, { method: 'PATCH', url: `/api/offers/${T.orn}`, token: T.candidate, body: { status: 'joined' } });
  assert('422 illegal transition for candidate', illegal.statusCode === 422);
  const pre = await call(offers, { method: 'PATCH', url: `/api/offers/${T.orn}`, token: T.hr, body: { status: 'pre_joining' } });
  assert('HR → pre_joining', pre.statusCode === 200);
  const del = await call(offers, { method: 'PATCH', url: `/api/offers/${T.orn}`, token: T.hr, body: { status: 'delayed' } });
  assert('HR → delayed', del.statusCode === 200);
  const j = await call(offers, { method: 'PATCH', url: `/api/offers/${T.orn}`, token: T.hr, body: { status: 'joined' } });
  assert('HR → joined', j.statusCode === 200);
  const bogus = await call(offers, { method: 'PATCH', url: `/api/offers/${T.orn}`, token: T.admin, body: { status: 'hacked' } });
  assert('400 unknown status rejected even for admin', bogus.statusCode === 400);
  assert('lifecycle has actor attribution', store.offers.get(T.orn).lifecycle.every(e => e.actor && e.at));
  assert('all 9 offer statuses defined', store.OFFER_STATUSES.length === 9);
});

describe('Consent-gated compensation', async () => {
  const list = await call(offers, { method: 'GET', url: '/api/offers', token: T.candidate });
  assert('candidate sees own offers only', list.body.offers.every(o => o.candidateEmail === 'candidate@demo.com'));
  assert('list payload trimmed (no lifecycle / notes)', list.body.offers.every(o => o.lifecycle === undefined && o.notes === undefined));
  const one = await call(offers, { method: 'GET', url: `/api/offers/${T.orn}`, token: T.candidate });
  assert('detail endpoint keeps full lifecycle', Array.isArray(one.body.offer.lifecycle) && one.body.offer.lifecycle.length >= 4);
  const v1 = await call(verify, { method: 'GET', url: `/api/verify?orn=${T.orn}` });
  assert('public verify shows band, not exact CTC', v1.body.offer.ctcBand === '₹10–15 LPA' && v1.body.offer.ctc === undefined);
  const notMine = await call(offers, { method: 'PATCH', url: `/api/offers/${T.orn}/consent`, token: T.hr, body: { shareExactCtc: true } });
  assert('403 HR cannot grant consent for candidate', notMine.statusCode === 403);
  const g = await call(offers, { method: 'PATCH', url: `/api/offers/${T.orn}/consent`, token: T.candidate, body: { shareExactCtc: true } });
  assert('candidate grants consent', g.statusCode === 200 && g.body.consent.shareExactCtc === true);
  const v2 = await call(verify, { method: 'GET', url: `/api/verify?orn=${T.orn}` });
  assert('exact CTC visible only after consent', v2.body.offer.ctc === 1400000);
  await call(offers, { method: 'PATCH', url: `/api/offers/${T.orn}/consent`, token: T.candidate, body: { shareExactCtc: false } });
  const v3 = await call(verify, { method: 'GET', url: `/api/verify?orn=${T.orn}` });
  assert('consent withdrawal hides CTC again', v3.body.offer.ctc === undefined);
});

describe('Public verification statuses', async () => {
  const ok = await call(verify, { method: 'GET', url: `/api/verify?orn=${T.orn}` });
  assert('VERIFIED', ok.body.offer.verificationStatus === 'VERIFIED' && ok.body.verified === true);
  const fake = await call(verify, { method: 'GET', url: '/api/verify?orn=ORN-2024-FAKE-0099-ZZ0Z' });
  assert('BLACKLISTED_ISSUER for fraud company', fake.body.offer.verificationStatus === 'BLACKLISTED_ISSUER' && fake.body.verified === false);
  const nf = await call(verify, { method: 'GET', url: '/api/verify?orn=ORN-2026-NONE-AAAA-BBBB' });
  assert('NOT_FOUND for unknown ORN', nf.statusCode === 404 && nf.body.verificationStatus === 'NOT_FOUND');
  const inv = await call(verify, { method: 'GET', url: '/api/verify?orn=hello' });
  assert('INVALID for malformed ORN', inv.statusCode === 400 && inv.body.verificationStatus === 'INVALID');
  const fp = await call(verify, { method: 'GET', url: `/api/verify?fingerprint=${T.fp}` });
  assert('fingerprint lookup finds ORN', fp.statusCode === 200 && fp.body.orn === T.orn);
  const scan = await call(verify, { method: 'POST', url: '/api/verify/naitei', body: { ctc: 1200000, fixedCtc: 360000, probationMonths: 12, joiningBonus: 100000, feeAmount: 25000 } });
  const alias = await call(verify, { method: 'POST', url: '/api/verify/offer-gap', body: { ctc: 900000, officeLocation: 'Pune' } });
  assert('/api/verify/offer-gap alias → LOW risk for clean offer', alias.statusCode === 200 && alias.body.riskLevel === 'LOW');
  assert('risk scan → HIGH with fee flag', scan.body.riskLevel === 'HIGH' && scan.body.flags.some(f => f.flag === 'UPFRONT_FEE'));
});

describe('Fraud report → admin → blacklist → appeal', async () => {
  const weak = await call(fraud, { method: 'POST', url: '/api/fraud', token: T.candidate, body: { reportedCompany: 'QuickJobs Pvt', description: 'They asked for money' } });
  assert('400 report without evidence', weak.statusCode === 400);
  const rep = await call(fraud, { method: 'POST', url: '/api/fraud', token: T.candidate, body: { reportedCompany: 'QuickJobs Pvt', description: 'Asked for ₹15,000 security deposit before joining.', evidence: 'Email from hr@quickjobs.example dated 2 Nov requesting UPI payment.' } });
  assert('201 evidence-backed report', rep.statusCode === 201 && rep.body.report.status === 'pending');
  assert('evidence hashed (SHA-256)', /^[0-9a-f]{64}$/.test(rep.body.report.evidenceHash));
  assert('reporter identity not returned', !('reportedBy' in rep.body.report));
  const id = rep.body.report.id;
  const q = await call(fraud, { method: 'GET', url: '/api/fraud/queue', token: T.candidate });
  assert('403 non-admin cannot read queue', q.statusCode === 403);
  const noNote = await call(fraud, { method: 'PATCH', url: `/api/fraud/${id}`, token: T.admin, body: { status: 'confirmed' } });
  assert('400 admin decision needs a note', noNote.statusCode === 400);
  const conf = await call(fraud, { method: 'PATCH', url: `/api/fraud/${id}`, token: T.admin, body: { status: 'confirmed', reviewNote: 'Payment request verified with bank trail.' } });
  assert('admin confirms', conf.statusCode === 200 && conf.body.report.status === 'confirmed');
  const bl = await call(fraud, { method: 'GET', url: '/api/fraud?q=quickjobs' });
  assert('company appears on public blacklist', bl.body.results.length === 1 && bl.body.results[0].reportCount === 1);
  const cand = await call(fraud, { method: 'POST', url: `/api/fraud/${id}/appeal`, token: T.candidate, body: { statement: 'x', evidence: 'y' } });
  assert('403 candidate cannot appeal', cand.statusCode === 403);
  const ap = await call(fraud, { method: 'POST', url: `/api/fraud/${id}/appeal`, token: T.company, body: { statement: 'The email domain is not ours; we never request deposits.', evidence: 'Domain WHOIS record and our official HR policy PDF hash.' } });
  assert('201 company appeal with evidence', ap.statusCode === 201 && ap.body.status === 'appealed');
  const bl2 = await call(fraud, { method: 'GET', url: '/api/fraud?q=quickjobs' });
  assert('blacklist shows "under appeal"', bl2.body.results[0].underAppeal === true);
  const up = await call(fraud, { method: 'PATCH', url: `/api/fraud/${id}`, token: T.admin, body: { status: 'appeal_upheld', reviewNote: 'Spoofed domain confirmed; listing removed.' } });
  assert('appeal upheld removes listing', up.statusCode === 200 && up.body.report.status === 'dismissed');
  const bl3 = await call(fraud, { method: 'GET', url: '/api/fraud?q=quickjobs' });
  assert('company removed from blacklist', bl3.body.results.length === 0);
});

describe('HR (recruiter) verification', async () => {
  const pub = await call(recruitersApi, { method: 'GET', url: '/api/recruiters/check?email=priya.mehra@techcorp.in' });
  assert('public check: verified recruiter', pub.statusCode === 200 && pub.body.status === 'verified');
  assert('public check masks the email and hides the CIN', /\*\*\*@techcorp\.in$/.test(pub.body.workEmail) && !('cin' in pub.body));
  const fake = await call(recruitersApi, { method: 'GET', url: '/api/recruiters/check?email=random.hr@gmail.com' });
  assert('public check: unknown webmail flagged', fake.body.status === 'unknown' && fake.body.webmail === true);
  const badEmail = await call(recruitersApi, { method: 'GET', url: '/api/recruiters/check?email=not-an-email' });
  assert('public check: 400 on invalid email', badEmail.statusCode === 400);

  const kiran = await login('kiran.hr@demo.com');
  const me = await call(recruitersApi, { method: 'GET', url: '/api/recruiters/me', token: kiran });
  assert('HR sees own pending status with checks', me.statusCode === 200 && me.body.recruiter.status === 'pending' && me.body.recruiter.risk === 'high');
  const blocked = await call(offers, { method: 'POST', url: '/api/offers', token: kiran, body: { companyName: 'TechCorp India Ltd', candidateEmail: 'victim@example.com', roleTitle: 'Engineer', ctc: 900000, joiningDate: '2027-03-01' } });
  assert('unverified HR cannot issue offers (403 HR_NOT_VERIFIED)', blocked.statusCode === 403 && blocked.body.code === 'HR_NOT_VERIFIED');

  const candQ = await call(recruitersApi, { method: 'GET', url: '/api/recruiters/queue', token: T.candidate });
  assert('candidate cannot read the queue', candQ.statusCode === 403);
  const compQ = await call(recruitersApi, { method: 'GET', url: '/api/recruiters/queue', token: T.company });
  assert('company sees only HRs naming it', compQ.statusCode === 200 && compQ.body.recruiters.every(r => r.companyName === 'TechCorp India Ltd') && compQ.body.recruiters.some(r => r.email === 'kiran.hr@demo.com'));
  const crossCo = await call(recruitersApi, { method: 'PATCH', url: '/api/recruiters/anita.hr@demo.com', token: T.company, body: { decision: 'approve' } });
  assert('company cannot verify another company\'s HR', crossCo.statusCode === 403);
  const badDecision = await call(recruitersApi, { method: 'PATCH', url: '/api/recruiters/kiran.hr@demo.com', token: T.admin, body: { decision: 'maybe' } });
  assert('400 on unknown decision', badDecision.statusCode === 400);
  const rej = await call(recruitersApi, { method: 'PATCH', url: '/api/recruiters/kiran.hr@demo.com', token: T.company, body: { decision: 'reject', note: 'Not our employee' } });
  assert('company rejects an impersonator', rej.statusCode === 200 && rej.body.recruiter.status === 'rejected');

  const anita = await login('anita.hr@demo.com');
  const before = await call(offers, { method: 'POST', url: '/api/offers', token: anita, body: { companyName: 'Nimbus Analytics Pvt Ltd', candidateEmail: 'fresher1@example.com', roleTitle: 'Analyst', ctc: 700000, joiningDate: '2027-03-01' } });
  assert('pending HR blocked before approval', before.statusCode === 403);
  const ok = await call(recruitersApi, { method: 'PATCH', url: '/api/recruiters/anita.hr@demo.com', token: T.admin, body: { decision: 'approve', note: 'Domain and CIN checked' } });
  assert('admin approves a recruiter', ok.statusCode === 200 && ok.body.recruiter.status === 'verified' && /Platform admin/.test(ok.body.recruiter.decidedBy));
  const after = await call(offers, { method: 'POST', url: '/api/offers', token: anita, body: { companyName: 'Nimbus Analytics Pvt Ltd', candidateEmail: 'fresher1@example.com', roleTitle: 'Analyst', ctc: 700000, joiningDate: '2027-03-01' } });
  assert('verified HR can issue offers', after.statusCode === 201, String(after.statusCode));

  const regNoCin = await call(auth, { method: 'POST', url: '/api/auth/register', body: { email: 'newhr@example.com', password: 'StrongPass123', role: 'hr', name: 'New HR', consent: true, companyName: 'Acme Pvt Ltd' } });
  assert('HR registration without CIN/designation rejected', regNoCin.statusCode === 400);
  const reg = await call(auth, { method: 'POST', url: '/api/auth/register', body: { email: 'newhr@example.com', password: 'StrongPass123', role: 'hr', name: 'New HR', consent: true, companyName: 'Acme Pvt Ltd', designation: 'Recruiter', cin: 'U72200KA2015PTC081234', workEmail: 'newhr@acme.in' } });
  assert('HR registration creates a pending recruiter', reg.statusCode === 201 && reg.body.user.hrStatus === 'pending');
  const actions = store.auditLog.map(e => e.action);
  assert('approve and reject decisions are audited', actions.includes('HR_VERIFIED') && actions.includes('HR_REJECTED'));
});

describe('DPDP rights + audit chain', async () => {
  const ex = await call(privacy, { method: 'GET', url: '/api/privacy/export', token: T.candidate });
  assert('export returns my offers', ex.statusCode === 200 && ex.body.offers.length >= 1);
  const audit = await call(privacy, { method: 'GET', url: '/api/privacy/audit', token: T.admin });
  assert('admin reads audit log', audit.statusCode === 200 && audit.body.entries.length > 5);
  const chainOk = audit.body.entries.every((e, i, a) => i === 0 || e.prev === a[i - 1].hash);
  assert('audit entries are hash-chained', chainOk);
  const na = await call(privacy, { method: 'GET', url: '/api/privacy/audit', token: T.hr });
  assert('403 non-admin audit access', na.statusCode === 403);
  const er = await call(privacy, { method: 'DELETE', url: '/api/privacy/erase', token: T.candidate });
  assert('erasure pseudonymises offers', er.statusCode === 200 && er.body.offersPseudonymised >= 1);
  assert('no candidate email left in registry', ![...store.offers.values()].some(o => o.candidateEmail === 'candidate@demo.com'));
  const v = await call(verify, { method: 'GET', url: `/api/verify?orn=${T.orn}` });
  assert('ORN still verifiable after erasure (registry integrity)', v.statusCode === 200);
  const h = await call(privacy, { method: 'GET', url: '/api/health' });
  assert('health endpoint ok', h.statusCode === 200 && h.body.status === 'ok');
});

run('OfferVault — API integration (OfferTrust workflows)');
