/**
 * @fileoverview OfferVault — API Client Module
 * Wraps Vercel serverless function calls with AbortController timeouts,
 * error normalization, and localStorage demo fallbacks.
 * @module api
 */

'use strict';

/** @type {string} Base URL for Vercel serverless functions */
const API_BASE = '/api';

/** @type {number} Default request timeout in ms */
const DEFAULT_TIMEOUT = 6_000; // fail fast → local demo fallback, UI never hangs

/* =========================================================
   CORE FETCH WRAPPER
   ========================================================= */

/**
 * Performs an authenticated fetch with AbortController timeout.
 * Falls back to demo state if the server is unreachable (Vercel preview / offline).
 * @param {string} path - API path e.g. '/api/offers'
 * @param {RequestInit} [options={}]
 * @param {number} [timeout=DEFAULT_TIMEOUT]
 * @returns {Promise<{ data: any, ok: boolean, status: number }>}
 */
async function apiFetch(path, options = {}, timeout = DEFAULT_TIMEOUT) {
  // Protected endpoints need a server session token. The browser demo has none, so skip the
  // round-trip (no 401 noise, instant response) and let the caller use the local demo store.
  const sessionUser = window.OfferVaultState?.get('currentUser');
  if (!path.startsWith('/auth') && !sessionUser?.token) {
    return { data: null, ok: false, status: 0, isDemoFallback: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  const url = path.startsWith('http') ? path : API_BASE + path;

  const defaults = {
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',  // CSRF hint
    },
    signal: controller.signal,
    // The browser demo authenticates with its own session; never let a stray
    // server cookie switch the UI to a different data source.
    credentials: 'omit',
  };

  // Attach session token if available
  const user = window.OfferVaultState?.get('currentUser');
  if (user?.token) defaults.headers['Authorization'] = `Bearer ${user.token}`;

  try {
    const response = await fetch(url, { ...defaults, ...options, headers: { ...defaults.headers, ...options.headers } });
    clearTimeout(timer);

    let data;
    const contentType = response.headers.get('Content-Type') || '';
    if (contentType.includes('application/json')) {
      data = await response.json();
    } else {
      data = { message: await response.text() };
    }

    return { data, ok: response.ok, status: response.status };
  } catch (err) {
    clearTimeout(timer);

    if (err.name === 'AbortError') {
      return { data: { error: 'Request timed out.' }, ok: false, status: 408 };
    }

    // Network error — activate demo mode
    console.warn('[OfferVault API] Network error, using demo fallback:', err.message);
    return { data: null, ok: false, status: 0, isDemoFallback: true };
  }
}

/* =========================================================
   AUTH ENDPOINTS
   ========================================================= */

/**
 * Calls the backend login endpoint.
 * Falls back to in-browser auth on network failure.
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{ success: boolean, user?: Object, error?: string }>}
 */
async function apiLogin(email, password) {
  const { data, ok, isDemoFallback } = await apiFetch('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });

  if (isDemoFallback) {
    // Use in-browser auth (demo mode)
    return window.OfferVaultAuth.login(email, password);
  }

  if (ok) return { success: true, user: data.user };
  return { success: false, error: data?.error || 'Login failed.' };
}

/**
 * Calls the backend signup endpoint.
 * @param {Object} userData
 * @returns {Promise<{ success: boolean, error?: string }>}
 */
async function apiSignup(userData) {
  const { data, ok, isDemoFallback } = await apiFetch('/auth/signup', {
    method: 'POST',
    body: JSON.stringify(userData),
  });

  if (isDemoFallback) {
    return window.OfferVaultAuth.signup(userData);
  }

  if (ok) return { success: true };
  return { success: false, error: data?.error || 'Signup failed.' };
}

/* =========================================================
   OFFERS ENDPOINTS
   ========================================================= */

/** Demo accounts have no server session, so auth/availability failures use local demo state. */
function isDemoStatus(ok, status) {
  return !ok && [401, 403, 404, 405, 500, 502, 503].includes(status);
}

/**
 * Fetches all offers visible to the current user.
 * @returns {Promise<Object[]>}
 */
async function getOffers() {
  const { data, ok, isDemoFallback } = await apiFetch('/offers');

  if (isDemoFallback || !ok) {
    // Return from local state
    return filterOffersForCurrentUser(window.OfferVaultState.get('offers') || []);
  }

  return data?.offers || [];
}

/**
 * Creates a new offer record.
 * @param {Object} offerData
 * @returns {Promise<{ success: boolean, offer?: Object, error?: string }>}
 */
async function createOffer(offerData) {
  const { data, ok, status: httpStatus, isDemoFallback } = await apiFetch('/offers', {
    method: 'POST',
    body: JSON.stringify(offerData),
  });

  if (isDemoFallback || isDemoStatus(ok, httpStatus)) {
    // Local demo create (no real session token / API unavailable)
    const { generateOrn, fingerprintOffer } = window.OfferVaultVerification;
    const orn = offerData.orn || generateOrn(offerData.companyName);
    const candidate = window.OfferVaultState.findUserByEmail
      ? window.OfferVaultState.findUserByEmail(offerData.candidateEmail) : null;
    const fingerprint = await fingerprintOffer(offerData);
    const existing = (window.OfferVaultState.get('offers') || []).find(o => o.fingerprint === fingerprint
      || (o.candidateEmail && offerData.candidateEmail && o.candidateEmail.toLowerCase() === offerData.candidateEmail.toLowerCase()
        && String(o.role || '').trim().toLowerCase() === String(offerData.role || offerData.roleTitle || '').trim().toLowerCase()
        && String(o.companyName || '').toLowerCase() === String(offerData.companyName || '').toLowerCase()
        && Number(o.ctcLpa || o.ctcHeadline) === Number(offerData.ctcLpa) && o.joiningDate === offerData.joiningDate));
    if (existing) {
      window.OfferVaultState.addAuditEntry('DUPLICATE_BLOCKED', 'offer', existing.orn);
      return { success: false, error: `Duplicate offer detected — identical terms already issued as ${existing.orn}.` };
    }
    const banned = (window.OfferVaultState.get('blacklist') || []).some(b => String(b.companyName || '').toLowerCase() === String(offerData.companyName || '').toLowerCase());
    if (banned) return { success: false, error: 'This company is on the fraud blacklist and cannot issue offers.' };
    const newOffer = {
      ...offerData,
      candidateId: offerData.candidateId || (candidate ? candidate.id : null),
      ctcHeadline: offerData.ctcHeadline || offerData.ctcLpa,
      role: offerData.role || offerData.roleTitle,
      id: 'off' + Date.now(),
      orn,
      fingerprint,
      status: 'pending',
      verificationStatus: 'pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    window.OfferVaultState.set('offers', prev => [newOffer, ...(prev || [])]);
    window.OfferVaultState.addLifecycleEvent(newOffer.id, 'offered', 'Offer created via demo mode');
    return { success: true, offer: newOffer };
  }

  if (ok) return { success: true, offer: data.offer };
  return { success: false, error: data?.error || 'Failed to create offer.' };
}

/**
 * Updates an existing offer's status.
 * @param {string} offerId
 * @param {string} status
 * @param {string} [note]
 * @returns {Promise<{ success: boolean }>}
 */
async function updateOfferStatus(offerId, status, note = '') {
  const { data, ok, status: httpStatus, isDemoFallback } = await apiFetch(`/offers/${offerId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status, note }),
  });

  if (isDemoFallback || isDemoStatus(ok, httpStatus)) {
    window.OfferVaultState.set('offers', prev =>
      (prev || []).map(o => o.id === offerId ? { ...o, status, updatedAt: new Date().toISOString() } : o)
    );
    window.OfferVaultState.addLifecycleEvent(offerId, status, note);
    return { success: true };
  }

  return { success: ok, error: data?.error };
}

/* =========================================================
   VERIFICATION ENDPOINTS
   ========================================================= */

/**
 * Submits an offer for ORN registration and verification.
 * @param {string} offerId
 * @returns {Promise<{ success: boolean, orn?: string, flags?: Array }>}
 */
async function submitForVerification(offerId) {
  const { data, ok, status: httpStatus, isDemoFallback } = await apiFetch(`/verify/${offerId}`, {
    method: 'POST',
  });

  if (isDemoFallback || isDemoStatus(ok, httpStatus)) {
    const offers = window.OfferVaultState.get('offers') || [];
    const offer = offers.find(o => o.id === offerId);
    if (!offer) return { success: false, error: 'Offer not found.' };

    const result = await window.OfferVaultVerification.verifyOffer(offer);
    window.OfferVaultState.set('offers', prev =>
      (prev || []).map(o => o.id === offerId
        ? { ...o, orn: result.orn, fingerprint: result.fingerprint, diffFlags: result.flags.map(f => f.code), verificationStatus: result.isDuplicate ? 'rejected' : 'verified' }
        : o
      )
    );
    return { success: true, orn: result.orn, flags: result.flags, isDuplicate: result.isDuplicate };
  }

  if (ok) return { success: true, ...data };
  return { success: false, error: data?.error };
}

/* =========================================================
   FRAUD REPORTING ENDPOINTS
   ========================================================= */

/**
 * Submits a fraud report.
 * @param {Object} report
 * @returns {Promise<{ success: boolean }>}
 */
async function submitFraudReport(report) {
  const { data, ok, status: httpStatus, isDemoFallback } = await apiFetch('/fraud', {
    method: 'POST',
    body: JSON.stringify(report),
  });

  if (isDemoFallback || isDemoStatus(ok, httpStatus)) {
    const newReport = {
      ...report,
      id: 'fr' + Date.now(),
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    window.OfferVaultState.set('fraudReports', prev => [newReport, ...(prev || [])]);
    window.OfferVaultState.addAuditEntry('FRAUD_REPORTED', 'fraud', `Offer: ${report.offerId}`);
    return { success: true };
  }

  if (ok) return { success: true };
  return { success: false, error: data?.error };
}

/* =========================================================
   HELPERS
   ========================================================= */

/**
 * Filters offers based on current user's role.
 * @param {Object[]} offers
 * @returns {Object[]}
 */
function filterOffersForCurrentUser(offers) {
  const user = window.OfferVaultState.get('currentUser');
  if (!user) return [];

  switch (user.role) {
    case 'candidate': return offers.filter(o => o.candidateId === user.id);
    case 'hr':        return offers.filter(o => o.hrId === user.id);
    case 'company':   return offers.filter(o => o.companyId === user.id);
    case 'admin':     return offers;
    default:          return [];
  }
}

// Export public API
window.OfferVaultAPI = {
  apiFetch,
  apiLogin,
  apiSignup,
  getOffers,
  createOffer,
  updateOfferStatus,
  submitForVerification,
  submitFraudReport,
};
