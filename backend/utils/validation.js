/**
 * @fileoverview Input validation helpers for OfferVault API endpoints.
 * All user-supplied strings are sanitized before use to prevent injection attacks.
 * Uses an allowlist-based approach (validate then accept, not reject then block).
 */

'use strict';

/**
 * Validate and sanitize an email address.
 * @param {string} email - Raw email input
 * @returns {{ valid: boolean, value: string, error?: string }}
 */
function validateEmail(email) {
  if (typeof email !== 'string') return { valid: false, error: 'Email must be a string' };
  const trimmed = email.trim().toLowerCase();
  if (trimmed.length === 0) return { valid: false, error: 'Email is required' };
  if (trimmed.length > 254) return { valid: false, error: 'Email too long' };
  // RFC 5322 simplified pattern
  const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  if (!EMAIL_RE.test(trimmed)) return { valid: false, error: 'Invalid email format' };
  return { valid: true, value: trimmed };
}

/**
 * Validate password strength.
 * @param {string} password - Raw password input
 * @returns {{ valid: boolean, error?: string }}
 */
function validatePassword(password) {
  if (typeof password !== 'string') return { valid: false, error: 'Password must be a string' };
  if (password.length < 8) return { valid: false, error: 'Password must be at least 8 characters' };
  if (password.length > 128) return { valid: false, error: 'Password too long (max 128 chars)' };
  if (!/[A-Za-z]/.test(password)) return { valid: false, error: 'Password must contain at least one letter' };
  if (!/[0-9]/.test(password)) return { valid: false, error: 'Password must contain at least one digit' };
  return { valid: true };
}

/**
 * Validate a role string against allowed roles.
 * @param {string} role - Role identifier
 * @returns {{ valid: boolean, value?: string, error?: string }}
 */
function validateRole(role) {
  const ALLOWED_ROLES = ['candidate', 'hr', 'company', 'admin'];
  if (typeof role !== 'string') return { valid: false, error: 'Role must be a string' };
  const r = role.trim().toLowerCase();
  if (!ALLOWED_ROLES.includes(r)) return { valid: false, error: `Role must be one of: ${ALLOWED_ROLES.join(', ')}` };
  return { valid: true, value: r };
}

/**
 * Validate an ORN (Offer Registration Number).
 * Format: ORN-YYYY-COMP-XXXX-XXXX
 * @param {string} orn - ORN string to validate
 * @returns {{ valid: boolean, value?: string, error?: string }}
 */
function validateOrn(orn) {
  if (typeof orn !== 'string') return { valid: false, error: 'ORN must be a string' };
  const upper = orn.trim().toUpperCase();
  const ORN_RE = /^ORN-\d{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
  if (!ORN_RE.test(upper)) return { valid: false, error: 'Invalid ORN format. Expected: ORN-YYYY-COMP-XXXX-XXXX' };
  return { valid: true, value: upper };
}

/**
 * Sanitize a free-text string — strip control characters, limit length.
 * Does NOT strip HTML tags (responses should use textContent client-side).
 * @param {string} text - Raw text input
 * @param {number} [maxLen=500] - Maximum allowed length
 * @returns {{ valid: boolean, value?: string, error?: string }}
 */
function sanitizeText(text, maxLen = 500) {
  if (typeof text !== 'string') return { valid: false, error: 'Text must be a string' };
  // Strip null bytes and other dangerous control chars (keep newlines and tabs)
  // eslint-disable-next-line no-control-regex -- intentionally strips control characters
  const cleaned = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
  if (cleaned.trim().length === 0) return { valid: false, error: 'Text cannot be empty' };
  if (cleaned.length > maxLen) return { valid: false, error: `Text exceeds ${maxLen} character limit` };
  return { valid: true, value: cleaned.trim() };
}

/**
 * Validate a numeric CTC value in LPA (Lakhs Per Annum).
 * @param {any} ctc - Raw CTC input
 * @returns {{ valid: boolean, value?: number, error?: string }}
 */
function validateCtc(ctc) {
  const num = Number(ctc);
  if (isNaN(num)) return { valid: false, error: 'CTC must be a number' };
  if (num <= 0) return { valid: false, error: 'CTC must be greater than 0' };
  if (num > 500) return { valid: false, error: 'CTC value seems unrealistically high (max 500 LPA)' };
  return { valid: true, value: parseFloat(num.toFixed(2)) };
}

/**
 * Validate a date string in ISO 8601 format.
 * @param {string} dateStr - Date string
 * @returns {{ valid: boolean, value?: string, error?: string }}
 */
function validateDate(dateStr) {
  if (typeof dateStr !== 'string') return { valid: false, error: 'Date must be a string' };
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return { valid: false, error: 'Invalid date format. Use ISO 8601 (YYYY-MM-DD)' };
  return { valid: true, value: d.toISOString() };
}

/**
 * Validate an offer creation payload.
 * Fields match the offer data model: companyName, candidateEmail, roleTitle, ctc (raw rupees).
 * @param {Object} body - Request body
 * @returns {{ valid: boolean, errors: string[], sanitized?: Object }}
 */
function validateOfferPayload(body) {
  const errors = [];
  const sanitized = {};

  // companyName (required)
  const companyRes = sanitizeText(body.companyName, 200);
  if (!companyRes.valid) errors.push(`companyName: ${companyRes.error}`);
  else sanitized.companyName = companyRes.value;

  // candidateEmail (required)
  const emailRes = validateEmail(body.candidateEmail);
  if (!emailRes.valid) errors.push(`candidateEmail: ${emailRes.error}`);
  else sanitized.candidateEmail = emailRes.value;

  // roleTitle (required)
  const roleRes = sanitizeText(body.roleTitle, 100);
  if (!roleRes.valid) errors.push(`roleTitle: ${roleRes.error}`);
  else sanitized.roleTitle = roleRes.value;

  // ctc in raw rupees (required; max 10 crore = 100,000,000 ≈ 100 LPA)
  const ctcNum = Number(body.ctc);
  if (isNaN(ctcNum) || ctcNum <= 0) {
    errors.push('ctc: Must be a positive number (in rupees)');
  } else if (ctcNum > 100000000) {
    errors.push('ctc: CTC value seems unrealistically high (max ₹10 crore)');
  } else {
    sanitized.ctc = ctcNum;
  }

  // joiningDate (optional)
  if (body.joiningDate) {
    const dateRes = validateDate(body.joiningDate);
    if (!dateRes.valid) errors.push(`joiningDate: ${dateRes.error}`);
    else sanitized.joiningDate = dateRes.value;
  }

  // probationMonths (optional)
  if (body.probationMonths !== undefined) {
    const prob = Number(body.probationMonths);
    if (isNaN(prob) || prob < 0 || prob > 24) errors.push('probationMonths: Must be 0–24');
    else sanitized.probationMonths = Math.floor(prob);
  }

  // notes (optional)
  if (body.notes) {
    const notesRes = sanitizeText(body.notes, 1000);
    if (!notesRes.valid) errors.push(`notes: ${notesRes.error}`);
    else sanitized.notes = notesRes.value;
  }

  return { valid: errors.length === 0, errors, sanitized };
}

/**
 * Validate a fraud report payload.
 * @param {Object} body - Request body
 * @returns {{ valid: boolean, errors: string[], sanitized?: Object }}
 */
function validateFraudReportPayload(body) {
  const errors = [];
  const sanitized = {};

  // reportedCompany is the field name used in the fraud report payload and store
  const companyRes = sanitizeText(body.reportedCompany, 200);
  if (!companyRes.valid) errors.push(`reportedCompany: ${companyRes.error}`);
  else sanitized.reportedCompany = companyRes.value;

  const descRes = sanitizeText(body.description, 2000);
  if (!descRes.valid) errors.push(`description: ${descRes.error}`);
  else sanitized.description = descRes.value;

  if (body.orn) {
    const ornRes = validateOrn(body.orn);
    if (!ornRes.valid) errors.push(`orn: ${ornRes.error}`);
    else sanitized.orn = ornRes.value;
  }

  return { valid: errors.length === 0, errors, sanitized };
}

module.exports = {
  validateEmail,
  validatePassword,
  validateRole,
  validateOrn,
  sanitizeText,
  validateCtc,
  validateDate,
  validateOfferPayload,
  validateFraudReportPayload,
};
