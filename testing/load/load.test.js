/**
 * @fileoverview Load & resilience: concurrent verification traffic, burst offer issuance,
 * rate-limiter memory guard, bounded stores, and graceful errors under bad input floods.
 */
'use strict';

const { assert, describe, call, run } = require('../helpers');
const auth = require('../../backend/api/auth');
const offers = require('../../backend/api/offers');
const verify = require('../../backend/api/verify');
const S = require('../../backend/utils/security');
const store = require('../../backend/utils/store');

describe('Concurrent public verification (2,000 requests)', async () => {
  S._resetRateLimits();
  const t0 = Date.now();
  const rs = await Promise.all(Array.from({ length: 2000 }, () => call(verify, { method: 'GET', url: '/api/verify?orn=ORN-2024-TECH-0001-XJ7K' })));
  const ms = Date.now() - t0;
  assert('all 2,000 succeed (distinct clients)', rs.every(r => r.statusCode === 200));
  assert(`throughput acceptable (${ms} ms total)`, ms < 5000);
});

describe('Burst issuance (300 offers, parallel)', async () => {
  S._resetRateLimits();
  const login = await call(auth, { method: 'POST', url: '/api/auth', body: { email: 'hr@demo.com', password: 'demo123' } });
  const token = login.body.token;
  const before = store.offers.size;
  const rs = await Promise.all(Array.from({ length: 300 }, (_, i) => call(offers, { method: 'POST', url: '/api/offers', token, body: { companyName: 'TechCorp India Ltd', candidateEmail: `load${i}@example.com`, roleTitle: 'Engineer', ctc: 800000 + i, joiningDate: '2027-02-01', officeLocation: 'Chennai' } })));
  assert('all 300 created', rs.every(r => r.statusCode === 201));
  assert('ORNs unique', new Set(rs.map(r => r.body.orn)).size === 300);
  assert('store grew by 300', store.offers.size === before + 300);
  const again = await Promise.all(rs.slice(0, 50).map((r, i) => call(offers, { method: 'POST', url: '/api/offers', token, body: { companyName: 'TechCorp India Ltd', candidateEmail: `load${i}@example.com`, roleTitle: 'Engineer', ctc: 800000 + i, joiningDate: '2027-02-01' } })));
  assert('replayed duplicates all blocked (409)', again.every(r => r.statusCode === 409));
});

describe('Abuse / resilience', async () => {
  S._resetRateLimits();
  const flood = await Promise.all(Array.from({ length: 200 }, () => call(verify, { method: 'GET', ip: '1.2.3.4', url: '/api/verify?orn=ORN-2024-TECH-0001-XJ7K' })));
  const limited = flood.filter(r => r.statusCode === 429).length;
  assert('single-IP flood is throttled', limited === 80, `${limited} throttled`);
  const junk = await Promise.all(Array.from({ length: 500 }, (_, i) => call(verify, { method: 'GET', url: `/api/verify?orn=${'X'.repeat(i)}` })));
  assert('500 malformed requests → 4xx, never 500', junk.every(r => r.statusCode >= 400 && r.statusCode < 500));
  const ips = await Promise.all(Array.from({ length: 6000 }, (_, i) => call(verify, { method: 'GET', ip: `172.16.${Math.floor(i / 250)}.${i % 250}`, url: '/api/verify?orn=ORN-2024-TECH-0001-XJ7K' })));
  assert('6,000 unique IPs handled', ips.every(r => r.statusCode === 200));
  assert('store capacity guard configured', store.MAX_OFFERS >= 10000 && store.MAX_REPORTS >= 5000);
  const heap = process.memoryUsage().heapUsed / 1048576;
  assert(`heap stays bounded (${heap.toFixed(0)} MB)`, heap < 400);
});

run('OfferVault — Load & resilience');
