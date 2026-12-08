/**
 * @fileoverview OfferVault — Application State Manager
 * Central localStorage-backed store with pub/sub notification.
 * @module state
 */

'use strict';

(function () {

/** @type {string} LocalStorage key for all app data */
const STORAGE_KEY = 'offervault_v1';

/** Bump when the demo seed changes: older saved demo data is replaced, display preferences are kept. */
const DATA_VERSION = 4;

/** Per-browser settings that survive a demo-data upgrade. */
const KEPT_ON_UPGRADE = ['theme', 'fontSize', 'reduceMotion', 'highContrast', 'cookieConsent'];

/**
 * Default state shape — seeded demo data for evaluators.
 * @returns {Object} Fresh application state
 */
function getDefaultState() {
  return {
    currentUser: null,          // { id, name, email, role, avatar }
    theme: 'dark',              // 'light' | 'dark' | 'system'
    fontSize: 'default',        // 'default' | 'large' | 'larger'
    reduceMotion: false,
    highContrast: false,
    cookieConsent: null,        // null | 'accepted' | 'declined'

    users: getDemoUsers(),
    offers: getDemoOffers(),
    consentRequests: getDemoConsentRequests(),
    lifecycleLogs: getDemoLifecycleLogs(),
    fraudReports: getDemoFraudReports(),
    blacklist: getDemoBlacklist(),
    auditLog: getDemoAuditLog(),
    appeals: getDemoAppeals(),
    _dataVersion: DATA_VERSION,
  };
}

/**
 * Demo HR verification record with automatic check results.
 * @returns {object}
 */
function hrv(status, workEmail, designation, companyName, cin, at, decidedBy, note) {
  const engine = (typeof window !== 'undefined' && window.OfferVaultHR) || null;
  const result = engine ? engine.checkRecruiter({ workEmail, companyName, cin, blacklist: [] }) : {};
  const rec = Object.assign({ status, workEmail, designation, cin, submittedAt: at }, result);
  if (status !== 'pending') Object.assign(rec, { decidedAt: at, decidedBy, note });
  return rec;
}

/** @returns {Array} Demo user accounts for all roles */
function getDemoUsers() {
  return [
    { id: 'u1',  name: 'Arjun Sharma',     email: 'candidate@demo.com', role: 'candidate', passwordHash: 'demo', avatar: 'AS', company: null, joinedAt: '2026-09-02T10:00:00Z' },
    { id: 'u5',  name: 'Meera Nair',       email: 'meera@demo.com',     role: 'candidate', passwordHash: 'demo', avatar: 'MN', company: null, joinedAt: '2026-09-20T10:00:00Z' },
    { id: 'u6',  name: 'Rahul Verma',      email: 'rahul@demo.com',     role: 'candidate', passwordHash: 'demo', avatar: 'RV', company: null, joinedAt: '2026-08-28T10:00:00Z' },
    { id: 'u7',  name: 'Sneha Iyer',       email: 'sneha@demo.com',     role: 'candidate', passwordHash: 'demo', avatar: 'SI', company: null, joinedAt: '2026-10-01T10:00:00Z' },
    { id: 'u8',  name: 'Karthik Raja',     email: 'karthik@demo.com',   role: 'candidate', passwordHash: 'demo', avatar: 'KR', company: null, joinedAt: '2026-11-05T10:00:00Z' },
    { id: 'u2',  name: 'Priya Mehra',      email: 'hr@demo.com',        role: 'hr',        passwordHash: 'demo', avatar: 'PM', company: 'TechCorp India Ltd',       companyName: 'TechCorp India Ltd',       companyId: 'u3', hrVerification: hrv('verified', 'priya.mehra@techcorp.in', 'Talent Acquisition Lead', 'TechCorp India Ltd', 'U72200KA2015PTC081234', '2026-09-01T09:00:00Z', 'TechCorp India (Company)', 'Confirmed by TechCorp HR head') },
    { id: 'u9',  name: 'Vikram Rao',       email: 'hr2@demo.com',       role: 'hr',        passwordHash: 'demo', avatar: 'VR', company: 'Nimbus Analytics Pvt Ltd', companyName: 'Nimbus Analytics Pvt Ltd', companyId: 'u10', hrVerification: hrv('verified', 'vikram.rao@nimbusanalytics.in', 'HR Manager', 'Nimbus Analytics Pvt Ltd', 'U74999MH2018PTC305512', '2026-09-10T09:00:00Z', 'Admin User (Platform admin)', 'Domain and CIN checked') },
    { id: 'u11', name: 'Anita Joshi',      email: 'anita.hr@demo.com',  role: 'hr',        passwordHash: 'demo', avatar: 'AJ', company: 'Nimbus Analytics Pvt Ltd', companyName: 'Nimbus Analytics Pvt Ltd', companyId: 'u10', hrVerification: hrv('pending', 'anita.joshi@nimbusanalytics.in', 'Campus Recruiter', 'Nimbus Analytics Pvt Ltd', 'U74999MH2018PTC305512', '2026-12-06T08:30:00Z') },
    { id: 'u12', name: 'Kiran Das',        email: 'kiran.hr@demo.com',  role: 'hr',        passwordHash: 'demo', avatar: 'KD', company: 'TechCorp India Ltd',       companyName: 'TechCorp India Ltd',       companyId: null,  hrVerification: hrv('pending', 'techcorp.hiring.desk@gmail.com', 'Senior HR', 'TechCorp India Ltd', 'TECHCORP2024', '2026-12-07T19:45:00Z') },
    { id: 'u3',  name: 'TechCorp India',   email: 'company@demo.com',   role: 'company',   passwordHash: 'demo', avatar: 'TC', company: 'TechCorp India Ltd',       companyName: 'TechCorp India Ltd' },
    { id: 'u10', name: 'Nimbus Analytics', email: 'company2@demo.com',  role: 'company',   passwordHash: 'demo', avatar: 'NA', company: 'Nimbus Analytics Pvt Ltd', companyName: 'Nimbus Analytics Pvt Ltd' },
    { id: 'u4',  name: 'Admin User',       email: 'admin@demo.com',     role: 'admin',     passwordHash: 'demo', avatar: 'AD', company: null },
  ];
}

/** @returns {Array} Demo offer letters with ORN, lifecycle, diff flags */
function getDemoOffers() {
  return [
    {
      "id": "off1",
      "orn": "ORN-2024-TECH-0001-XJ7K",
      "candidateId": "u1",
      "companyId": "u3",
      "hrId": "u2",
      "companyName": "TechCorp India Ltd",
      "role": "Senior Software Engineer",
      "location": "Bengaluru, Karnataka",
      "workMode": "Hybrid",
      "ctcHeadline": 24,
      "ctcFixed": 19,
      "ctcVariable": 5,
      "salaryBandMin": 20,
      "salaryBandMax": 28,
      "joiningDate": "2027-01-04",
      "probationMonths": 6,
      "status": "accepted",
      "verificationStatus": "verified",
      "diffFlags": [],
      "createdAt": "2026-10-02T10:30:00Z",
      "updatedAt": "2026-10-06T14:00:00Z",
      "fingerprint": "sha256-df27e7bbdca64d119daa5c50dd2445c76701911824a96153d9c152a5bc45781d"
    },
    {
      "id": "off2",
      "orn": "ORN-2024-FINK-0017-MN3P",
      "candidateId": "u1",
      "companyId": null,
      "hrId": null,
      "companyName": "FinKraft Solutions",
      "role": "Product Manager",
      "location": "Mumbai, Maharashtra",
      "workMode": "Remote",
      "ctcHeadline": 32,
      "ctcFixed": 18,
      "ctcVariable": 14,
      "salaryBandMin": 28,
      "salaryBandMax": 36,
      "joiningDate": "2027-02-01",
      "probationMonths": 3,
      "hasJoiningBonus": true,
      "status": "pending",
      "verificationStatus": "pending",
      "diffFlags": [
        "LOW_FIXED_RATIO",
        "JOINING_BONUS_CLAWBACK"
      ],
      "createdAt": "2026-11-18T09:00:00Z",
      "updatedAt": "2026-11-18T09:00:00Z",
      "fingerprint": "sha256-4937b1b73541c90e9f810bba91fd69b1395be784967b6a3f4a80be2ea7c15fd2"
    },
    {
      "id": "off3",
      "orn": "ORN-2024-FAKE-0099-ZZ0Z",
      "candidateId": null,
      "companyId": null,
      "hrId": null,
      "companyName": "GlobalSoft Technologies",
      "role": "Data Analyst",
      "location": "",
      "workMode": "Onsite",
      "ctcHeadline": 18,
      "ctcFixed": 18,
      "ctcVariable": 0,
      "salaryBandMin": 15,
      "salaryBandMax": 20,
      "joiningDate": "2026-12-01",
      "probationMonths": 12,
      "status": "rejected",
      "verificationStatus": "rejected",
      "diffFlags": [
        "LONG_PROBATION",
        "UPFRONT_FEE",
        "HIDDEN_OFFICE_CLAUSE"
      ],
      "createdAt": "2026-09-10T08:00:00Z",
      "updatedAt": "2026-09-12T11:00:00Z",
      "fingerprint": "sha256-d7d2bd7133c919c1b3168b68dfd27030e608117e8425498df48832140646940d"
    },
    {
      "id": "off4",
      "orn": "ORN-2026-TECH-0102-MN8Q",
      "candidateId": "u5",
      "companyId": "u3",
      "hrId": "u2",
      "companyName": "TechCorp India Ltd",
      "role": "Frontend Developer",
      "location": "Chennai, Tamil Nadu",
      "workMode": "Hybrid",
      "ctcHeadline": 12,
      "ctcFixed": 11,
      "ctcVariable": 1,
      "salaryBandMin": 10,
      "salaryBandMax": 15,
      "joiningDate": "2026-12-15",
      "probationMonths": 6,
      "status": "pre-joining",
      "verificationStatus": "verified",
      "diffFlags": [],
      "createdAt": "2026-10-20T11:00:00Z",
      "updatedAt": "2026-11-25T10:00:00Z",
      "fingerprint": "sha256-b39e8f61c4d4e3e77102892263536dd8d82cdffee3bf91ef39d5fa32b2cc5b2f"
    },
    {
      "id": "off5",
      "orn": "ORN-2026-TECH-0087-RV2L",
      "candidateId": "u6",
      "companyId": "u3",
      "hrId": "u2",
      "companyName": "TechCorp India Ltd",
      "role": "DevOps Engineer",
      "location": "Pune, Maharashtra",
      "workMode": "Onsite",
      "ctcHeadline": 15,
      "ctcFixed": 13.5,
      "ctcVariable": 1.5,
      "salaryBandMin": 15,
      "salaryBandMax": 20,
      "joiningDate": "2026-11-03",
      "probationMonths": 6,
      "status": "joined",
      "verificationStatus": "verified",
      "diffFlags": [],
      "createdAt": "2026-09-01T09:00:00Z",
      "updatedAt": "2026-11-03T09:30:00Z",
      "fingerprint": "sha256-c590a2087cb5e703d1ed8f42f36ea17f6f123d0805f61c46d76313c2f73c42a3"
    },
    {
      "id": "off6",
      "orn": "ORN-2026-TECH-0110-SI4K",
      "candidateId": "u7",
      "companyId": "u3",
      "hrId": "u2",
      "companyName": "TechCorp India Ltd",
      "role": "QA Engineer",
      "location": "Coimbatore, Tamil Nadu",
      "workMode": "Onsite",
      "ctcHeadline": 8,
      "ctcFixed": 7.5,
      "ctcVariable": 0.5,
      "salaryBandMin": 6,
      "salaryBandMax": 10,
      "joiningDate": "2026-12-01",
      "probationMonths": 6,
      "status": "revoked",
      "verificationStatus": "verified",
      "diffFlags": [],
      "revokeReason": "Role closed after restructuring — candidate notified with 30 days notice",
      "createdAt": "2026-10-05T10:00:00Z",
      "updatedAt": "2026-11-10T16:00:00Z",
      "fingerprint": "sha256-730550a5a9f976fe3ef7fbd0bede86eba6609a0e80d3399ce77dbbc8a96a4aa8"
    },
    {
      "id": "off7",
      "orn": "ORN-2026-NIMB-0021-KR7T",
      "candidateId": "u8",
      "companyId": "u10",
      "hrId": "u9",
      "companyName": "Nimbus Analytics Pvt Ltd",
      "role": "Data Engineer",
      "location": "Hyderabad, Telangana",
      "workMode": "Hybrid",
      "ctcHeadline": 18,
      "ctcFixed": 14,
      "ctcVariable": 4,
      "salaryBandMin": 15,
      "salaryBandMax": 20,
      "joiningDate": "2027-01-18",
      "probationMonths": 9,
      "status": "pending",
      "verificationStatus": "pending",
      "diffFlags": [
        "LONG_PROBATION"
      ],
      "createdAt": "2026-11-22T12:00:00Z",
      "updatedAt": "2026-11-22T12:00:00Z",
      "fingerprint": "sha256-2758795ed0d53c8cf7baddf5637210861634dd9d60048516d648b21fdd50f350"
    },
    {
      "id": "off8",
      "orn": "ORN-2026-NIMB-0019-MN2X",
      "candidateId": "u5",
      "companyId": "u10",
      "hrId": "u9",
      "companyName": "Nimbus Analytics Pvt Ltd",
      "role": "Business Analyst",
      "location": "Hyderabad, Telangana",
      "workMode": "Onsite",
      "ctcHeadline": 10,
      "ctcFixed": 9,
      "ctcVariable": 1,
      "salaryBandMin": 6,
      "salaryBandMax": 10,
      "joiningDate": "2026-12-08",
      "probationMonths": 6,
      "status": "declined",
      "verificationStatus": "verified",
      "diffFlags": [],
      "createdAt": "2026-10-12T10:00:00Z",
      "updatedAt": "2026-10-19T15:00:00Z",
      "fingerprint": "sha256-dcf10bd7caa14bc48dbde366ee05231fb5e34a16e6acb3a4661c52bc0187e43c"
    },
    {
      "id": "off9",
      "orn": "ORN-2026-NIMB-0025-SI9P",
      "candidateId": "u7",
      "companyId": "u10",
      "hrId": "u9",
      "companyName": "Nimbus Analytics Pvt Ltd",
      "role": "Software Tester",
      "location": "Bengaluru, Karnataka",
      "workMode": "Hybrid",
      "ctcHeadline": 11,
      "ctcFixed": 10,
      "ctcVariable": 1,
      "salaryBandMin": 10,
      "salaryBandMax": 15,
      "joiningDate": "2027-01-11",
      "probationMonths": 6,
      "status": "delayed",
      "verificationStatus": "verified",
      "diffFlags": [],
      "delayReason": "Joining moved by 2 weeks at the candidate’s request",
      "createdAt": "2026-11-15T09:30:00Z",
      "updatedAt": "2026-11-27T11:00:00Z",
      "fingerprint": "sha256-0a9f199f289a1693247ef5014dd6d413f23a0a5fe6e8bee1f00481179e0e6d06"
    }
  ];
}

/** @returns {Array} Demo consent requests (field-level disclosure) */
function getDemoConsentRequests() {
  return [
    { id: 'cr1', offerId: 'off1', requesterId: 'u3', candidateId: 'u1', requestedFields: { salary_band: true, company_name: true, role_title: true, ctc_exact: false, joining_date: true }, fields: { salary_band: true, company_name: true, role_title: true, ctc_exact: false, joining_date: true }, status: 'approved', createdAt: '2026-10-07T10:00:00Z' },
    { id: 'cr2', offerId: 'off1', requesterId: 'u3', candidateId: 'u1', purpose: 'Background verification partner needs offer details', requestedFields: { salary_band: true, ctc_exact: true, company_name: true, role_title: true, joining_date: true, work_mode: false, location: false, orn: true, diff_flags: false }, status: 'pending', createdAt: '2026-11-26T09:15:00Z' },
    { id: 'cr3', offerId: 'off4', requesterId: 'u3', candidateId: 'u5', purpose: 'Bank salary-account opening', requestedFields: { salary_band: true, ctc_exact: false, company_name: true, role_title: true, joining_date: true, work_mode: false, location: true, orn: true, diff_flags: false }, status: 'pending', createdAt: '2026-11-27T12:40:00Z' },
  ];
}

/** @returns {Array} Demo lifecycle events for Escrow Tracker */
function getDemoLifecycleLogs() {
  return [
    { id: 'll1',  offerId: 'off1', event: 'offered',     timestamp: '2026-10-02T10:30:00Z', actor: 'Priya Mehra (HR)',    note: 'Offer letter issued with ORN' },
    { id: 'll2',  offerId: 'off1', event: 'accepted',    timestamp: '2026-10-06T14:00:00Z', actor: 'Arjun Sharma',        note: 'Candidate accepted the offer' },
    { id: 'll3',  offerId: 'off2', event: 'offered',     timestamp: '2026-11-18T09:00:00Z', actor: 'Priya Mehra (HR)',    note: 'Offer issued — risk scan raised 2 flags' },
    { id: 'll4',  offerId: 'off4', event: 'offered',     timestamp: '2026-10-20T11:00:00Z', actor: 'Priya Mehra (HR)',    note: 'Offer letter issued with ORN' },
    { id: 'll5',  offerId: 'off4', event: 'accepted',    timestamp: '2026-10-24T17:20:00Z', actor: 'Meera Nair',          note: 'Candidate accepted the offer' },
    { id: 'll6',  offerId: 'off4', event: 'pre-joining', timestamp: '2026-11-25T10:00:00Z', actor: 'TechCorp India Ltd',  note: 'Document checks and laptop allocation started' },
    { id: 'll7',  offerId: 'off5', event: 'offered',     timestamp: '2026-09-01T09:00:00Z', actor: 'Priya Mehra (HR)',    note: 'Offer letter issued with ORN' },
    { id: 'll8',  offerId: 'off5', event: 'accepted',    timestamp: '2026-09-04T12:00:00Z', actor: 'Rahul Verma',         note: 'Candidate accepted the offer' },
    { id: 'll9',  offerId: 'off5', event: 'joined',      timestamp: '2026-11-03T09:30:00Z', actor: 'TechCorp India Ltd',  note: 'Candidate joined on day one' },
    { id: 'll10', offerId: 'off6', event: 'offered',     timestamp: '2026-10-05T10:00:00Z', actor: 'Priya Mehra (HR)',    note: 'Offer letter issued with ORN' },
    { id: 'll11', offerId: 'off6', event: 'revoked',     timestamp: '2026-11-10T16:00:00Z', actor: 'Priya Mehra (HR)',    note: 'Role closed after restructuring — reason recorded' },
    { id: 'll12', offerId: 'off8', event: 'declined',    timestamp: '2026-10-19T15:00:00Z', actor: 'Meera Nair',          note: 'Candidate declined — accepted another offer' },
    { id: 'll13', offerId: 'off9', event: 'accepted',    timestamp: '2026-11-17T10:00:00Z', actor: 'Sneha Iyer',          note: 'Candidate accepted the offer' },
    { id: 'll14', offerId: 'off9', event: 'delayed',     timestamp: '2026-11-27T11:00:00Z', actor: 'Vikram Rao (HR)',     note: 'Joining moved by 2 weeks at candidate request' },
  ];
}

/** @returns {Array} Demo fraud reports */
function getDemoFraudReports() {
  return [
    { id: 'fr1', offerId: 'off3', orn: 'ORN-2024-FAKE-0099-ZZ0Z', companyName: 'GlobalSoft Technologies', reportedCompany: 'GlobalSoft Technologies', reporterId: 'u1', reasonCode: 'FAKE_COMPANY', description: 'Asked for a ₹25,000 "training deposit" before sending the joining letter. Company does not exist at the registered address.', evidence: 'Payment-request email from hr@globalsoft-careers.example, WhatsApp chat asking for UPI transfer, GST lookup shows invalid number', evidenceFileName: 'payment_request.pdf', evidenceFileHash: 'b5d4045c3f466fa91fe2cc6abe79232a1a57cdf104f7a26e716e0a1e2789df78', status: 'confirmed', adminNote: 'Verified — fake registration and deposit demand confirmed by 3 candidates', createdAt: '2026-09-11T12:00:00Z' },
    { id: 'fr2', offerId: null, orn: 'ORN-2026-QKHR-0042-TT1A', companyName: 'QuickHire Jobs', reportedCompany: 'QuickHire Jobs', reporterId: 'u5', reasonCode: 'UPFRONT_FEE', description: 'Recruiter promised ₹9 LPA on WhatsApp but asked for ₹15,000 "laptop security fee" before the interview letter.', evidence: 'Screenshots of WhatsApp chat with +91 9xxxx, UPI request for ₹15,000 dated 21 Nov, ORN on letter not found in OfferVault registry', evidenceFileName: 'whatsapp_chat.png', evidenceFileHash: '3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea', status: 'pending', createdAt: '2026-11-24T08:40:00Z' },
    { id: 'fr3', offerId: null, orn: null, companyName: 'SkyLine Careers', reportedCompany: 'SkyLine Careers', reporterId: 'u8', reasonCode: 'OTHER', description: 'The interview felt suspicious.', evidence: 'No documents — phone call only', status: 'pending', createdAt: '2026-11-28T18:05:00Z' },
    { id: 'fr4', offerId: 'off7', orn: 'ORN-2026-NIMB-0021-KR7T', companyName: 'Nimbus Analytics Pvt Ltd', reportedCompany: 'Nimbus Analytics Pvt Ltd', reporterId: 'u8', reasonCode: 'TERMS_MISMATCH', description: 'Probation is 9 months, longer than I was told on the call.', evidence: 'Offer letter clause 4.2 shows 9-month probation', status: 'dismissed', adminNote: 'Genuine registered offer — longer probation is disclosed in writing. Candidate advised to negotiate.', createdAt: '2026-11-23T10:00:00Z' },
  ];
}

/** @returns {Array} Demo company blacklist */
function getDemoBlacklist() {
  return [
    { id: 'bl1', companyName: 'GlobalSoft Technologies', reason: 'Fake registration and ₹25,000 training-deposit demand', reasons: ['FAKE_COMPANY', 'UPFRONT_FEE'], severity: 'high', reportCount: 7, confirmedAt: '2026-09-12T11:00:00Z', addedAt: '2026-09-12T11:00:00Z', listedBy: 'admin' },
    { id: 'bl2', companyName: 'QuickRupee Recruiters', reason: 'Collected “processing fees” from 12 freshers, then stopped responding', reasons: ['UPFRONT_FEE', 'IMPERSONATION'], severity: 'high', reportCount: 12, confirmedAt: '2026-10-30T15:20:00Z', addedAt: '2026-10-30T15:20:00Z', listedBy: 'admin' },
  ];
}

/** @returns {Array} Demo audit log entries */
function getDemoAuditLog() {
  return [
    { id: 'al1',  userId: 'u2', actor: 'hr@demo.com',       action: 'OFFER_CREATED',    resource: 'offers',  detail: 'ORN-2024-TECH-0001-XJ7K issued to Arjun Sharma', timestamp: '2026-10-02T10:30:00Z' },
    { id: 'al2',  userId: 'u1', actor: 'candidate@demo.com', action: 'OFFER_ACCEPTED',   resource: 'offers',  detail: 'ORN-2024-TECH-0001-XJ7K', timestamp: '2026-10-06T14:00:00Z' },
    { id: 'al3',  userId: 'u1', actor: 'candidate@demo.com', action: 'CONSENT_GRANTED',  resource: 'consent', detail: 'salary_band, company_name, role_title, joining_date (exact CTC withheld)', timestamp: '2026-10-07T10:05:00Z' },
    { id: 'al4',  userId: 'u4', actor: 'admin@demo.com',     action: 'FRAUD_CONFIRMED',  resource: 'fraud',   detail: 'GlobalSoft Technologies added to blacklist', timestamp: '2026-09-12T11:00:00Z' },
    { id: 'al5',  userId: 'u4', actor: 'admin@demo.com',     action: 'FRAUD_CONFIRMED',  resource: 'fraud',   detail: 'QuickRupee Recruiters added to blacklist', timestamp: '2026-10-30T15:20:00Z' },
    { id: 'al6',  userId: 'u2', actor: 'hr@demo.com',        action: 'DUPLICATE_BLOCKED', resource: 'offers', detail: 'Identical terms already issued as ORN-2026-TECH-0102-MN8Q', timestamp: '2026-10-21T09:10:00Z' },
    { id: 'al7',  userId: 'u2', actor: 'hr@demo.com',        action: 'OFFER_REVOKED',    resource: 'offers',  detail: 'ORN-2026-TECH-0110-SI4K — role closed (reason recorded)', timestamp: '2026-11-10T16:00:00Z' },
    { id: 'al8',  userId: 'u3', actor: 'company@demo.com',   action: 'STATUS_JOINED',    resource: 'offers',  detail: 'ORN-2026-TECH-0087-RV2L — Rahul Verma joined', timestamp: '2026-11-03T09:30:00Z' },
    { id: 'al9',  userId: 'u9', actor: 'hr2@demo.com',       action: 'STATUS_DELAYED',   resource: 'offers',  detail: 'ORN-2026-NIMB-0025-SI9P — joining moved by 2 weeks', timestamp: '2026-11-27T11:00:00Z' },
    { id: 'al10', userId: 'u4', actor: 'admin@demo.com',     action: 'FRAUD_DISMISSED',  resource: 'fraud',   detail: 'Nimbus Analytics — genuine offer, terms disclosed in writing', timestamp: '2026-11-23T15:00:00Z' },
    { id: 'al11', userId: 'u5', actor: 'meera@demo.com',     action: 'FRAUD_REPORTED',   resource: 'fraud',   detail: 'QuickHire Jobs — upfront fee, evidence attached', timestamp: '2026-11-24T08:40:00Z' },
    { id: 'al12', userId: null, actor: 'hr@quickrupee.example', action: 'APPEAL_FILED',  resource: 'appeals', detail: 'QuickRupee Recruiters (AP-DEMO01)', timestamp: '2026-11-26T13:00:00Z' },
  ];
}


/** @returns {Array} Demo blacklist appeals (one pending, for the admin queue) */
function getDemoAppeals() {
  return [
    { id: 'AP-DEMO01', companyName: 'QuickRupee Recruiters', statement: 'The fee requests came from a look-alike domain (quickrupee-jobs.example). Our official domain never charges candidates.', evidence: 'WHOIS records for both domains, our HR policy (no fees), police complaint copy against the impersonator', fileName: 'whois_and_policy.pdf', fileHash: 'e3b98a4da31a127d4bde6e43033f66ba274cab0eb7eb1c70ec41402bf6273dd8', by: 'hr@quickrupee.example', submittedAt: '2026-11-26T13:00:00Z', status: 'pending', decisionNote: null },
  ];
}

/* =========================================================
   STATE MANAGER
   ========================================================= */

/** @type {Object} In-memory state */
let _state = null;

/** @type {Map<string, Set<Function>>} Subscriber map keyed by slice */
const _subscribers = new Map();

/**
 * Loads state from localStorage, falling back to defaults.
 * @returns {Object} Loaded state
 */
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed._dataVersion !== DATA_VERSION) {
        // Old demo data: start from the new seed but keep the visitor's display settings
        _state = getDefaultState();
        KEPT_ON_UPGRADE.forEach(k => { if (k in parsed) _state[k] = parsed[k]; });
      } else {
        // Merge defaults so new keys are always present
        _state = Object.assign({}, getDefaultState(), parsed);
      }
    } else {
      _state = getDefaultState();
    }
  } catch {
    _state = getDefaultState();
  }
  return _state;
}

/**
 * Persists current state to localStorage.
 */
function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(_state));
  } catch {
    // Storage full — degrade silently
  }
}

/**
 * Returns current state (or a named slice).
 * @param {string} [slice] - Optional top-level key
 * @returns {*}
 */
function get(slice) {
  if (!_state) load();
  return slice ? _state[slice] : _state;
}

/**
 * Updates state, persists, and notifies subscribers.
 * @param {string} slice - Top-level key to update
 * @param {*} value - New value (or updater function)
 */
function set(slice, value) {
  if (!_state) load();
  const prev = _state[slice];
  _state[slice] = typeof value === 'function' ? value(prev) : value;
  persist();
  notify(slice, _state[slice], prev);
}

/**
 * Patches a plain-object slice (shallow merge).
 * @param {string} slice
 * @param {Object} patch
 */
function patch(slice, patch) {
  set(slice, prev => ({ ...prev, ...patch }));
}

/**
 * Resets all state to demo defaults and notifies all subscribers.
 */
function reset() {
  _state = getDefaultState();
  persist();
  for (const [slice] of _subscribers) {
    notify(slice, _state[slice], null);
  }
  console.info('[OfferVault] State reset to demo defaults');
}

/**
 * Subscribes to changes on a named slice.
 * @param {string} slice
 * @param {Function} fn - Called with (newValue, oldValue)
 * @returns {Function} Unsubscribe function
 */
function subscribe(slice, fn) {
  if (!_subscribers.has(slice)) _subscribers.set(slice, new Set());
  _subscribers.get(slice).add(fn);
  return () => _subscribers.get(slice).delete(fn);
}

/**
 * Notifies subscribers for a slice.
 * @param {string} slice
 * @param {*} newVal
 * @param {*} oldVal
 */
function notify(slice, newVal, oldVal) {
  const subs = _subscribers.get(slice);
  if (subs) subs.forEach(fn => fn(newVal, oldVal));
}

/* =========================================================
   CONVENIENCE HELPERS
   ========================================================= */

/**
 * Finds a user by email (case-insensitive).
 * @param {string} email
 * @returns {Object|null}
 */
function findUserByEmail(email) {
  const users = get('users') || [];
  return users.find(u => u.email.toLowerCase() === email.toLowerCase()) || null;
}

/**
 * Finds an offer by ORN.
 * @param {string} orn
 * @returns {Object|null}
 */
function findOfferByOrn(orn) {
  return (get('offers') || []).find(o => o.orn === orn) || null;
}

/**
 * Appends an audit log entry.
 * @param {string} action
 * @param {string} resource
 * @param {string} detail
 */
function addAuditEntry(action, resource, detail) {
  const user = get('currentUser');
  const entry = {
    id: 'al' + Date.now(),
    userId: user ? user.id : 'anonymous',
    action,
    resource,
    detail,
    timestamp: new Date().toISOString(),
    ip: 'client',
  };
  set('auditLog', prev => [entry, ...(prev || [])]);
}

/**
 * Appends a lifecycle event for an offer.
 * @param {string} offerId
 * @param {string} event
 * @param {string} note
 */
function addLifecycleEvent(offerId, event, note = '') {
  const user = get('currentUser');
  const entry = {
    id: 'll' + Date.now(),
    offerId,
    event,
    timestamp: new Date().toISOString(),
    actor: user ? user.name : 'System',
    note,
  };
  set('lifecycleLogs', prev => [...(prev || []), entry]);
}

// Initialize on first import
if (!_state) load();

// Export public API
window.OfferVaultState = {
  get,
  set,
  patch,
  subscribe,
  reset,
  persist,
  load,
  findUserByEmail,
  findOfferByOrn,
  addAuditEntry,
  addLifecycleEvent,
};

})();
