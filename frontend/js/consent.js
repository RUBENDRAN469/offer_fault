/**
 * @fileoverview OfferVault — DPDP Act 2023 consent & selective disclosure module
 * Field-level consent management (DigiLocker-style consent artefacts) for offer data sharing.
 * Candidates choose exactly which fields to disclose; companies request fields;
 * the module enforces consent checks before any data leaves.
 * @module consent
 */

'use strict';

/**
 * All disclosable fields with display names and sensitivity levels.
 * @type {Array<{key: string, label: string, sensitivity: 'low'|'medium'|'high'}>}
 */
const DISCLOSABLE_FIELDS = [
  { key: 'salary_band',   label: 'Salary Band (range)',   sensitivity: 'medium' },
  { key: 'ctc_exact',     label: 'Exact CTC',              sensitivity: 'high'   },
  { key: 'company_name',  label: 'Company Name',           sensitivity: 'low'    },
  { key: 'role_title',    label: 'Role/Designation',       sensitivity: 'low'    },
  { key: 'joining_date',  label: 'Joining Date',           sensitivity: 'low'    },
  { key: 'work_mode',     label: 'Work Mode',              sensitivity: 'low'    },
  { key: 'location',      label: 'Work Location',          sensitivity: 'low'    },
  { key: 'orn',           label: 'Offer Registration Number (ORN)', sensitivity: 'low' },
  { key: 'diff_flags',    label: 'Risk / Diff Flags',      sensitivity: 'medium' },
];

/* =========================================================
   CONSENT RECORD MANAGEMENT
   ========================================================= */

/**
 * Creates a new consent request (company → candidate).
 * @param {string} offerId
 * @param {string} requesterId - HR/company user ID
 * @param {string} candidateId
 * @param {string[]} requestedFields - Array of field keys
 * @returns {Object} Consent request record
 */
function createConsentRequest(offerId, requesterId, candidateId, requestedFields) {
  const { set } = window.OfferVaultState;

  const fields = {};
  requestedFields.forEach(k => { fields[k] = false; }); // default: not approved

  const record = {
    id: 'cr' + Date.now(),
    offerId,
    requesterId,
    candidateId,
    fields,
    status: 'pending',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  set('consentRequests', prev => [...(prev || []), record]);
  window.OfferVaultState.addAuditEntry('CONSENT_REQUESTED', 'consent', `Fields: ${requestedFields.join(', ')}`);

  return record;
}

/**
 * Candidate approves or modifies a consent request.
 * @param {string} requestId
 * @param {Object.<string, boolean>} fieldDecisions - Per-field approval
 * @returns {{ success: boolean }}
 */
function respondToConsent(requestId, fieldDecisions) {
  const { get, set } = window.OfferVaultState;
  const requests = get('consentRequests') || [];
  const idx = requests.findIndex(r => r.id === requestId);

  if (idx === -1) return { success: false, error: 'Consent request not found.' };

  const updated = {
    ...requests[idx],
    fields: { ...requests[idx].fields, ...fieldDecisions },
    status: 'responded',
    updatedAt: new Date().toISOString(),
  };

  const allApproved = Object.values(updated.fields).every(Boolean);
  const anyApproved = Object.values(updated.fields).some(Boolean);
  updated.status = allApproved ? 'approved' : anyApproved ? 'partial' : 'declined';

  set('consentRequests', prev => prev.map((r, i) => i === idx ? updated : r));

  const approvedKeys = Object.entries(updated.fields).filter(([, v]) => v).map(([k]) => k);
  window.OfferVaultState.addAuditEntry('CONSENT_RESPONDED', 'consent', `Status: ${updated.status}. Approved: ${approvedKeys.join(', ')}`);

  return { success: true, record: updated };
}

/* =========================================================
   SELECTIVE DISCLOSURE ENGINE
   ========================================================= */

/**
 * Returns only the fields the candidate has consented to share.
 * Never leaks non-consented fields — returns undefined for each.
 * @param {Object} offer - Full offer data
 * @param {Object} consentRecord - Consent request with field decisions
 * @returns {Object} Filtered offer with only consented fields
 */
function applySelectiveDisclosure(offer, consentRecord) {
  if (!consentRecord || consentRecord.status === 'declined') {
    return { _disclosed: [], _note: 'No consent granted.' };
  }

  const result = { _disclosed: [] };
  const { fields } = consentRecord;

  // Map consent keys to offer fields
  const fieldMap = {
    salary_band:  () => {
      const band = window.OfferVaultVerification?.computeSalaryBand(offer.ctcHeadline);
      return band ? band.label : null;
    },
    ctc_exact:    () => offer.ctcHeadline,
    company_name: () => offer.companyName,
    role_title:   () => offer.role,
    joining_date: () => offer.joiningDate,
    work_mode:    () => offer.workMode,
    location:     () => offer.location,
    orn:          () => offer.orn,
    diff_flags:   () => offer.diffFlags,
  };

  DISCLOSABLE_FIELDS.forEach(({ key }) => {
    if (fields[key] && fieldMap[key]) {
      const value = fieldMap[key]();
      if (value !== null && value !== undefined) {
        result[key] = value;
        result._disclosed.push(key);
      }
    }
  });

  return result;
}

/**
 * Gets consent requests for the current candidate.
 * @returns {Object[]}
 */
function getCandidateConsentRequests() {
  const user = window.OfferVaultState.get('currentUser');
  if (!user) return [];
  return (window.OfferVaultState.get('consentRequests') || [])
    .filter(r => r.candidateId === user.id);
}

/**
 * Gets consent requests made by an HR/company user.
 * @returns {Object[]}
 */
function getRequesterConsentHistory() {
  const user = window.OfferVaultState.get('currentUser');
  if (!user) return [];
  return (window.OfferVaultState.get('consentRequests') || [])
    .filter(r => r.requesterId === user.id);
}

/* =========================================================
   CONSENT UI RENDERING
   ========================================================= */

/**
 * Renders consent toggle fields into a form container.
 * Uses textContent for all user-facing strings (XSS-safe).
 * @param {HTMLElement} container
 * @param {Object.<string, boolean>} currentValues - Current field consent values
 * @param {Function} onChange - Called with (fieldKey, boolean)
 */
function renderConsentFields(container, currentValues = {}, onChange) {
  if (!container) return;
  container.innerHTML = '';

  DISCLOSABLE_FIELDS.forEach(({ key, label, sensitivity }) => {
    const row = document.createElement('div');
    row.className = 'consent-field';

    const info = document.createElement('div');
    info.className = 'consent-field__info';

    const labelEl = document.createElement('span');
    labelEl.className = 'consent-field__label';
    labelEl.textContent = label;  // XSS-safe

    const sensEl = document.createElement('span');
    sensEl.className = `badge badge-${sensitivity === 'high' ? 'rejected' : sensitivity === 'medium' ? 'pending' : 'verified'} consent-field__sensitivity`;
    sensEl.textContent = sensitivity;  // XSS-safe

    info.appendChild(labelEl);
    info.appendChild(sensEl);

    const toggle = document.createElement('label');
    toggle.className = 'toggle';
    toggle.setAttribute('aria-label', `Share ${label}`);

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = !!currentValues[key];
    input.setAttribute('data-field', key);
    input.addEventListener('change', () => {
      if (typeof onChange === 'function') onChange(key, input.checked);
    });

    const slider = document.createElement('span');
    slider.className = 'toggle__slider';
    slider.setAttribute('aria-hidden', 'true');

    toggle.appendChild(input);
    toggle.appendChild(slider);

    row.appendChild(info);
    row.appendChild(toggle);
    container.appendChild(row);
  });
}

/**
 * Renders a read-only disclosure summary card.
 * Shows what was shared vs withheld.
 * @param {HTMLElement} container
 * @param {Object} disclosedData - Result of applySelectiveDisclosure()
 */
function renderDisclosureSummary(container, disclosedData) {
  if (!container) return;
  container.innerHTML = '';

  const { _disclosed = [], _note } = disclosedData;

  if (_note) {
    const note = document.createElement('p');
    note.className = 'text-warning';
    note.textContent = _note;  // XSS-safe
    container.appendChild(note);
    return;
  }

  DISCLOSABLE_FIELDS.forEach(({ key, label }) => {
    const row = document.createElement('div');
    row.className = 'consent-field consent-field--summary';

    const labelEl = document.createElement('span');
    labelEl.textContent = label;  // XSS-safe

    const valueEl = document.createElement('span');
    if (_disclosed.includes(key)) {
      const val = disclosedData[key];
      valueEl.textContent = Array.isArray(val) ? val.join(', ') : String(val);  // XSS-safe
      valueEl.className = 'text-success';
    } else {
      valueEl.textContent = '— withheld';
      valueEl.className = 'text-muted';
    }

    row.appendChild(labelEl);
    row.appendChild(valueEl);
    container.appendChild(row);
  });
}

// Export public API
window.OfferVaultConsent = {
  DISCLOSABLE_FIELDS,
  createConsentRequest,
  respondToConsent,
  applySelectiveDisclosure,
  getCandidateConsentRequests,
  getRequesterConsentHistory,
  renderConsentFields,
  renderDisclosureSummary,
};
