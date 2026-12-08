/**
 * @fileoverview Unit tests for the rule-based agents (frontend/js/agents.js).
 */
'use strict';

const { assert, describe, run } = require('../helpers');
const A = require('../../frontend/js/agents');

const offers = [
  { id: 'a', orn: 'ORN-2026-TECH-0001-AAAA', companyName: 'TechCorp India Ltd', fingerprint: 'sha256-1', diffFlags: [], verificationStatus: 'verified' },
  { id: 'b', orn: 'ORN-2026-TECH-0002-BBBB', companyName: 'TechCorp India Ltd', fingerprint: 'sha256-2', diffFlags: ['LONG_PROBATION'] },
  { id: 'c', orn: 'ORN-2026-TECH-0003-CCCC', companyName: 'TechCorp India Ltd', fingerprint: 'sha256-1', diffFlags: [] },
  { id: 'd', orn: 'ORN-2024-FAKE-0099-ZZ0Z', companyName: 'GlobalSoft Technologies', fingerprint: 'sha256-9', diffFlags: ['UPFRONT_FEE'], verificationStatus: 'rejected' },
];
const blacklist = [{ companyName: 'GlobalSoft Technologies' }];
const ctx = { offers, blacklist, fraudReports: [] };

describe('Offer Check Agent', async () => {
  const clean = A.offerCheck({ ...offers[0], fingerprint: 'sha256-unique' }, ctx);
  assert('registered, unique, clean offer → SAFE', clean.verdict === 'SAFE' && clean.score === 0, JSON.stringify(clean));
  assert('every decision has a step trace ending in the verdict', clean.steps.length >= 5 && /Decision → SAFE/.test(clean.steps[clean.steps.length - 1]));
  const flagged = A.offerCheck(offers[1], ctx);
  assert('one risky term → REVIEW with the flag named', flagged.verdict === 'REVIEW' && flagged.reasons.some(r => r.includes('LONG_PROBATION')));
  const dup = A.offerCheck(offers[2], ctx);
  assert('duplicate fingerprint → REVIEW citing the original ORN', dup.verdict === 'REVIEW' && dup.reasons.some(r => r.includes('ORN-2026-TECH-0001-AAAA')));
  const fake = A.offerCheck(offers[3], ctx);
  assert('blacklisted issuer + fee demand → HIGH_RISK capped at 100', fake.verdict === 'HIGH_RISK' && fake.score === 100);
  const unreg = A.offerCheck({ id: 'x', orn: 'not-an-orn', companyName: 'Unknown Co', diffFlags: [] }, ctx);
  assert('unregistered ORN → at least REVIEW', unreg.verdict !== 'SAFE' && unreg.reasons[0].includes('not registered'));
  assert('blacklist match is case/space-insensitive', A.isBlacklisted('  globalsoft technologies ', blacklist));
  assert('works with an empty context', A.offerCheck({ orn: '', companyName: 'X' }).verdict !== 'SAFE');
});

describe('Fraud Triage Agent', async () => {
  const strong = { id: 'r1', reportedCompany: 'QuickHire Jobs', description: 'Asked for a ₹15,000 security fee', evidence: 'WhatsApp chat screenshots and UPI request for ₹15,000 dated 21 Nov from the recruiter', evidenceFileHash: 'a'.repeat(64), orn: 'ORN-2026-QKHR-0042-TT1A' };
  const weak = { id: 'r2', reportedCompany: 'SkyLine Careers', description: 'Felt suspicious', evidence: 'phone call' };
  const r1 = A.fraudTriage(strong, ctx);
  assert('strong evidence + fee language + fake ORN → HIGH / confirm', r1.priority === 'HIGH' && r1.recommendation === 'confirm', JSON.stringify(r1));
  assert('triage never decides on its own (step says admin decides)', /admin decides/.test(r1.steps[r1.steps.length - 1]));
  const r2 = A.fraudTriage(weak, ctx);
  assert('thin evidence → LOW / request-evidence', r2.priority === 'LOW' && r2.recommendation === 'request-evidence');
  const medium = A.fraudTriage({ id: 'r3', reportedCompany: 'GlobalSoft Technologies', description: 'Same scam again', evidence: 'Email thread and offer letter PDF from the same sender as earlier cases — no money asked yet' }, { ...ctx, fraudReports: [{ id: 'old', reportedCompany: 'GlobalSoft Technologies' }] });
  assert('corroborated by history + blacklist → MEDIUM or higher', medium.priority !== 'LOW' && medium.reasons.some(r => r.includes('other report')));
  const arr = A.fraudTriage({ id: 'r4', companyName: 'X', description: 'd', evidence: ['file1.png', 'file2.pdf'] }, ctx);
  assert('array evidence is handled', typeof arr.score === 'number');
  const queue = A.triageQueue([weak, strong], ctx);
  assert('queue is ranked highest score first', queue[0].report === strong && queue[1].report === weak);
  assert('empty queue → []', A.triageQueue(undefined, ctx).length === 0);
});

run('OfferVault — Agents unit tests');
