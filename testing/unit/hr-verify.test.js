/**
 * @fileoverview Unit tests for the recruiter (HR) verification engine (frontend/js/hr-verify.js),
 * shared by the browser screens and the /api/recruiters endpoint.
 */
'use strict';

const { assert, describe, run } = require('../helpers');
const HR = require('../../frontend/js/hr-verify');

describe('Free-mail detection', () => {
  assert('gmail.com is free mail', HR.isFreeMail('someone@gmail.com'));
  assert('Indian webmail (rediffmail) is free mail', HR.isFreeMail('x@rediffmail.com'));
  assert('upper-case domains handled', HR.isFreeMail('X@OUTLOOK.COM'));
  assert('company domain is not free mail', !HR.isFreeMail('priya@techcorp.in'));
  assert('domainOf extracts the domain', HR.domainOf('A@B.Co.In') === 'b.co.in');
});

describe('CIN / GSTIN formats', () => {
  assert('valid private-company CIN', HR.CIN_RE.test('U72200KA2015PTC081234'));
  assert('valid listed-company CIN', HR.CIN_RE.test('L17110MH1973PLC019786'));
  assert('short CIN rejected', !HR.CIN_RE.test('TECHCORP2024'));
  assert('wrong ownership code rejected', !HR.CIN_RE.test('U72200KA2015XYZ081234'));
  assert('valid GSTIN', HR.GSTIN_RE.test('29ABCDE1234F1Z5'));
  assert('invalid GSTIN', !HR.GSTIN_RE.test('29ABCDE1234F1X5'));
});

describe('checkRecruiter — genuine recruiter', () => {
  const r = HR.checkRecruiter({ workEmail: 'priya.mehra@techcorp.in', companyName: 'TechCorp India Ltd', cin: 'U72200KA2015PTC081234' });
  const byId = Object.fromEntries(r.checks.map(c => [c.id, c.ok]));
  assert('work email passes', byId['work-email'] === true);
  assert('domain matches company (legal words ignored)', byId['domain-match'] === true);
  assert('CIN passes', byId.cin === true);
  assert('GSTIN not given → not counted', byId.gstin === null);
  assert('low risk, score 100', r.risk === 'low' && r.score === 100);
  assert('recommendation says approve', /Approve/.test(r.recommendation));
});

describe('checkRecruiter — impersonator', () => {
  const r = HR.checkRecruiter({ workEmail: 'techcorp.hiring.desk@gmail.com', companyName: 'TechCorp India Ltd', cin: 'TECHCORP2024' });
  const byId = Object.fromEntries(r.checks.map(c => [c.id, c.ok]));
  assert('gmail fails work-email check', byId['work-email'] === false);
  assert('gmail never counts as company domain', byId['domain-match'] === false);
  assert('fake CIN fails', byId.cin === false);
  assert('high risk', r.risk === 'high' && r.score < 50);
  assert('recommendation says reject', /Reject/.test(r.recommendation));
});

describe('checkRecruiter — edge cases', () => {
  const site = HR.checkRecruiter({ workEmail: 'hr@tcpl.co.in', companyName: 'TechCorp India Ltd', cin: 'U72200KA2015PTC081234', website: 'https://www.tcpl.co.in' });
  assert('domain matches via company website', site.checks.find(c => c.id === 'domain-match').ok === true);
  const listed = HR.checkRecruiter({ workEmail: 'hr@globalsoft.com', companyName: 'GlobalSoft Technologies', cin: 'U72200KA2015PTC081234', blacklist: ['GlobalSoft Technologies Pvt Ltd'] });
  assert('blacklisted company → high risk even if other checks pass', listed.risk === 'high' && listed.checks.find(c => c.id === 'blacklist').ok === false);
  const mid = HR.checkRecruiter({ workEmail: 'hr@othername.com', companyName: 'TechCorp India Ltd', cin: 'U72200KA2015PTC081234' });
  assert('mismatched domain alone → medium risk', mid.risk === 'medium');
  const empty = HR.checkRecruiter({});
  assert('empty input does not throw and is high risk', empty.risk === 'high');
  const lower = HR.checkRecruiter({ workEmail: 'PRIYA@TECHCORP.IN', companyName: 'techcorp india ltd', cin: 'u72200ka2015ptc081234' });
  assert('case-insensitive email, company and CIN', lower.risk === 'low');
});

run('OfferVault — HR verification engine');
