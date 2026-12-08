/**
 * @fileoverview OfferVault — Offer Verification Module
 * SHA-256 fingerprinting, duplicate detection, ORN generation,
 * Offer Gap risk scanner (promised offer vs binding written terms).
 * Identifiers keep the historical `naitei` prefix for backwards compatibility.
 * @module verification
 */

'use strict';

/* =========================================================
   SHA-256 FINGERPRINTING (Web Crypto API)
   ========================================================= */

/** @type {Map<string, Promise<string>>} memoised digests (bounded LRU-style) */
const _shaCache = new Map();
const SHA_CACHE_MAX = 500;

/**
 * Computes SHA-256 hash of a string using the Web Crypto API (memoised).
 * Used for duplicate offer letter detection.
 * @param {string} text - Canonicalized offer content
 * @returns {Promise<string>} Hex-encoded SHA-256 digest
 */
async function sha256(text) {
  const key = String(text);
  const hit = _shaCache.get(key);
  if (hit) return hit;
  const pending = crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
    .then(buffer => Array.from(new Uint8Array(buffer)).map(b => b.toString(16).padStart(2, '0')).join(''));
  _shaCache.set(key, pending);
  if (_shaCache.size > SHA_CACHE_MAX) _shaCache.delete(_shaCache.keys().next().value);
  return pending;
}

/**
 * Builds a canonical string from offer fields for fingerprinting.
 * Order is deterministic — independent of key insertion order.
 * @param {Object} offer
 * @returns {string} Canonical string
 */
function canonicalizeOffer(offer) {
  const fields = [
    offer.companyName,
    offer.role,
    offer.location,
    offer.ctcHeadline,
    offer.joiningDate,
  ].map(f => String(f ?? '').toLowerCase().trim());
  return fields.join('|');
}

/**
 * Generates a SHA-256 fingerprint for an offer.
 * @param {Object} offer
 * @returns {Promise<string>} "sha256-<hex>"
 */
async function fingerprintOffer(offer) {
  const canonical = canonicalizeOffer(offer);
  const hex = await sha256(canonical);
  return `sha256-${hex}`;
}

/**
 * Checks whether a fingerprint already exists in the offer store.
 * @param {string} fingerprint
 * @param {string} [excludeId] - Offer ID to exclude (self-check)
 * @returns {{ isDuplicate: boolean, matchedOffer: Object|null }}
 */
function checkDuplicate(fingerprint, excludeId) {
  const offers = window.OfferVaultState.get('offers') || [];
  const match = offers.find(o => o.fingerprint === fingerprint && o.id !== excludeId);
  return { isDuplicate: !!match, matchedOffer: match || null };
}

/* =========================================================
   ORN GENERATION
   ORN-YYYY-COMP-XXXX-XXXX  (India GST IRN model applied to offers)
   ========================================================= */

/**
 * Generates an Offer Registration Number (ORN).
 * Format: ORN-{YEAR}-{COMP4}-{RAND4}-{RAND4}
 * @param {string} companyName
 * @returns {string} e.g. "ORN-2024-TECH-A3F2-9K7M"
 */
function generateOrn(companyName) {
  const year = new Date().getFullYear();
  const comp = (companyName || 'CORP')
    .replace(/[^A-Z0-9]/gi, '')
    .toUpperCase()
    .slice(0, 4)
    .padEnd(4, 'X');
  const rand = () => Math.random().toString(36).toUpperCase().slice(2, 6).padEnd(4, '0');
  return `ORN-${year}-${comp}-${rand()}-${rand()}`;
}

/* =========================================================
   SALARY BAND COMPUTATION
   ========================================================= */

/**
 * Computes a salary band string from an exact CTC (in rupees) for selective disclosure.
 * Uses standard Indian salary bands (LPA). Raw CTC is never returned.
 * @param {number|null} ctcRupees - Exact CTC in rupees (e.g. 1200000 = ₹12 LPA)
 * @returns {string} Human-readable band label (e.g. '₹10–15 LPA')
 */
function computeSalaryBand(ctcRupees) {
  if (!ctcRupees || ctcRupees <= 0) return 'Not disclosed';
  const lpa = ctcRupees / 100000;
  if (lpa < 3)  return 'Below ₹3 LPA';
  if (lpa < 6)  return '₹3–6 LPA';
  if (lpa < 10) return '₹6–10 LPA';
  if (lpa < 15) return '₹10–15 LPA';
  if (lpa < 20) return '₹15–20 LPA';
  return 'Above ₹20 LPA';
}

/* =========================================================
   OFFER GAP RISK SCANNER
   Promised (verbal / WhatsApp) offer vs binding written terms — a common
   fake-offer pattern in India
   Flags gaps between headline CTC and fixed pay, hidden clawbacks,
   excessive probation, work-mode switches, etc.
   ========================================================= */

/**
 * @typedef {Object} DiffFlag
 * @property {string} code - Machine-readable flag code
 * @property {string} severity - 'high' | 'medium' | 'low'
 * @property {string} title - Short title
 * @property {string} description - Human-readable explanation
 */

/**
 * Runs the Naitei diff scan on an offer object.
 * Compares headline vs fixed pay, detects clawbacks, long probation,
 * work-mode mismatches and other common red flags.
 * @param {Object} offer
 * @returns {DiffFlag[]} Array of detected flags (empty = clean)
 */
function naiteiDiffScan(offer) {
  const flags = [];

  // 1. LOW_FIXED_RATIO — headline CTC ≫ fixed pay (variable-heavy offer)
  // Support both field naming conventions: ctcHeadline/ctcFixed and ctc/fixedCtc
  const headline = offer.ctcHeadline || offer.ctc;
  const fixed    = offer.ctcFixed    || offer.fixedCtc;
  if (headline && fixed) {
    const ratio = fixed / headline;
    if (ratio < 0.60) {
      flags.push({
        flag: 'LOW_FIXED_RATIO',
        code: 'LOW_FIXED_RATIO',
        severity: 'high',
        title: 'Variable-heavy CTC',
        description: `Fixed pay is only ${Math.round(ratio * 100)}% of headline CTC. Variable component may not be guaranteed.`,
      });
    }
  }

  // 2. LONG_PROBATION — probation > 6 months is a red flag
  if (offer.probationMonths && offer.probationMonths > 6) {
    flags.push({
      flag: 'LONG_PROBATION',
      code: 'LONG_PROBATION',
      severity: 'medium',
      title: 'Extended probation period',
      description: `Probation is ${offer.probationMonths} months. Industry norm is 3–6 months. Performance terms during this period may differ from confirmed employment.`,
    });
  }

  // 3. JOINING_BONUS_CLAWBACK — joining bonus present (clawback risk) or flagged in diffFlags
  const hasJoiningBonus = (offer.joiningBonus && offer.joiningBonus > 0) || offer.hasJoiningBonus === true ||
    (Array.isArray(offer.diffFlags) && offer.diffFlags.includes('JOINING_BONUS_CLAWBACK'));
  if (hasJoiningBonus) {
    flags.push({
      flag: 'JOINING_BONUS_CLAWBACK',
      code: 'JOINING_BONUS_CLAWBACK',
      severity: 'high',
      title: 'Joining bonus clawback clause',
      description: 'The offer contains a joining/relocation bonus. These typically include a clawback clause — if you leave within a specified period, you may be required to repay this amount.',
    });
  }

  // 4. HIDDEN_OFFICE_CLAUSE — office location missing (undisclosed) or flagged in diffFlags
  const hasHiddenOffice = !offer.officeLocation ||
    (Array.isArray(offer.diffFlags) && offer.diffFlags.includes('HIDDEN_OFFICE_CLAUSE'));
  if (hasHiddenOffice) {
    flags.push({
      flag: 'HIDDEN_OFFICE_CLAUSE',
      code: 'HIDDEN_OFFICE_CLAUSE',
      severity: 'medium',
      title: 'Work location not specified',
      description: 'The written terms do not clearly state an office location. This may hide a future mandatory-attendance clause. Verify work mode commitment in the final appointment letter.',
    });
  }

  // 5. ZERO_VARIABLE — ctcVariable = 0 but headline implies variable
  if (offer.ctcHeadline && offer.ctcFixed === offer.ctcHeadline && offer.ctcVariable > 0) {
    flags.push({
      code: 'VARIABLE_DISCREPANCY',
      severity: 'medium',
      title: 'Variable pay discrepancy',
      description: 'Offer letter lists variable component but contract shows fixed=headline. Confirm variable eligibility criteria.',
    });
  }

  return flags;
}

/* =========================================================
   OFFER VERIFICATION WORKFLOW
   ========================================================= */

/**
 * Full verification pipeline for an offer:
 * 1. Fingerprint & duplicate check
 * 2. ORN assignment
 * 3. Naitei diff scan
 * 4. Status update
 * @param {Object} offerData - Raw offer fields
 * @returns {Promise<{ orn: string, fingerprint: string, flags: DiffFlag[], isDuplicate: boolean }>}
 */
async function verifyOffer(offerData) {
  const fingerprint = await fingerprintOffer(offerData);
  const { isDuplicate, matchedOffer } = checkDuplicate(fingerprint, offerData.id);
  const orn = offerData.orn || generateOrn(offerData.companyName);
  const flags = naiteiDiffScan(offerData);

  // Log to audit
  window.OfferVaultState.addAuditEntry(
    'OFFER_VERIFIED',
    'verification',
    `ORN: ${orn}, Flags: ${flags.map(f => f.code).join(', ') || 'none'}`
  );

  return { orn, fingerprint, flags, isDuplicate, matchedOffer };
}

/**
 * Renders diff flags into a container element.
 * Uses textContent exclusively to prevent XSS.
 * @param {DiffFlag[]} flags
 * @param {HTMLElement} container
 */
function renderDiffFlags(flags, container) {
  if (!container) return;
  container.innerHTML = '';  // Safe — we're not inserting user strings here

  if (flags.length === 0) {
    const el = document.createElement('div');
    el.className = 'diff-flag diff-flag--clean';
    el.textContent = '✓ No issues detected — offer matches written terms.';
    container.appendChild(el);
    return;
  }

  flags.forEach(flag => {
    const wrap = document.createElement('div');
    wrap.className = `diff-flag diff-flag--${flag.severity}`;

    const header = document.createElement('div');
    header.className = 'diff-flag__header';

    const badge = document.createElement('span');
    badge.className = `badge badge-${flag.severity === 'high' ? 'rejected' : flag.severity === 'medium' ? 'pending' : 'offered'}`;
    badge.textContent = flag.severity.toUpperCase();

    const title = document.createElement('span');
    title.className = 'diff-flag__title';
    title.textContent = flag.title;  // XSS-safe

    const code = document.createElement('code');
    code.className = 'diff-flag__code';
    code.textContent = flag.code;  // XSS-safe

    header.appendChild(badge);
    header.appendChild(title);
    header.appendChild(code);

    const desc = document.createElement('p');
    desc.className = 'diff-flag__desc';
    desc.textContent = flag.description;  // XSS-safe

    wrap.appendChild(header);
    wrap.appendChild(desc);
    container.appendChild(wrap);
  });
}

/**
 * Turn pasted offer-letter text into an offer object for the risk scanner.
 * Amounts are read in LPA; nothing is stored or sent anywhere.
 */
function parseOfferText(text) {
  const t = String(text || '');
  const num = re => { const m = t.match(re); return m ? parseFloat(m[1]) : 0; };
  const headline = num(/(?:ctc|package|total\s*compensation)[^\d]{0,25}(\d+(?:\.\d+)?)\s*(?:lpa|lac|lakh)/i) ||
                   num(/(\d+(?:\.\d+)?)\s*(?:lpa|lac|lakh)/i);
  const fixed = num(/fixed[^\d]{0,25}(\d+(?:\.\d+)?)\s*(?:lpa|lac|lakh)/i);
  const variable = num(/variable[^\d]{0,25}(\d+(?:\.\d+)?)\s*(?:lpa|lac|lakh)/i);
  const probation = num(/probation[^\d]{0,40}(\d+)\s*month/i) || num(/(\d+)\s*[- ]?months?\s*probation/i);
  const hasLocation = /(office|location|based)\s*(at|in|:)\s*[a-z]{3,}/i.test(t) || /(bengaluru|bangalore|mumbai|delhi|gurugram|noida|hyderabad|chennai|pune|kolkata|coimbatore)/i.test(t);
  return {
    ctcHeadline: headline || undefined,
    ctcFixed: fixed || undefined,
    ctcVariable: variable || undefined,
    probationMonths: probation,
    hasJoiningBonus: /joining\s*bonus|relocation\s*bonus|sign-?on/i.test(t) || /claw\s*-?back|repay/i.test(t),
    officeLocation: hasLocation ? 'stated' : '',
  };
}

/** Salary band label for an offer in any field convention (never exact CTC). */
function salaryBandLabel(offer) {
  let v = Number(offer && (offer.ctcHeadline || offer.ctcLpa || offer.ctc)) || 0;
  if (v > 0 && v < 1000) v = v * 100000; // value was in LPA
  return computeSalaryBand(v);
}

// Export public API
window.OfferVaultVerification = {
  parseOfferText,
  salaryBandLabel,
  sha256,
  fingerprintOffer,
  checkDuplicate,
  generateOrn,
  computeSalaryBand,
  naiteiDiffScan,
  offerGapScan: naiteiDiffScan,
  verifyOffer,
  renderDiffFlags,
};
