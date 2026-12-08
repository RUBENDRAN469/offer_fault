/**
 * @fileoverview OfferVault agents — two rule-based, explainable assistants.
 *
 *   Offer Check Agent  (candidate): registry → fingerprint → blacklist → risk flags → verdict
 *   Fraud Triage Agent (admin):     evidence → fee-scam signals → registry → corroboration → priority
 *
 * Each agent runs a fixed sequence of tool-like steps over local data and returns a verdict,
 * a score, the reasons and a step-by-step trace, so every recommendation can be explained.
 * Agents never act on their own: a person always makes the final decision (human in the loop).
 * Pure functions — no network, no randomness, safe to unit-test in Node.
 * @module agents
 */
/* global module */
(function (root) {
  'use strict';

  const ORN_RE = /^ORN-\d{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
  const FEE_WORDS = /(deposit|fee|payment|upi|transfer|pay\b|₹\s?\d|rs\.?\s?\d|security amount|refundable)/i;
  const SEVERE_FLAGS = ['UPFRONT_FEE'];
  const norm = s => String(s || '').trim().toLowerCase();

  /**
   * Is a company on the confirmed blacklist?
   * @param {string} company
   * @param {Array<{companyName:string}>} blacklist
   * @returns {boolean}
   */
  function isBlacklisted(company, blacklist) {
    return (blacklist || []).some(b => norm(b.companyName) === norm(company));
  }

  /**
   * Offer Check Agent — explains whether a candidate can trust one offer.
   * @param {Object} offer - Offer record (orn, companyName, fingerprint, diffFlags, verificationStatus)
   * @param {{offers?: Array, blacklist?: Array}} ctx - Registry data the agent may consult
   * @returns {{verdict: 'SAFE'|'REVIEW'|'HIGH_RISK', score: number, reasons: string[], steps: string[]}}
   */
  function offerCheck(offer, ctx = {}) {
    const steps = [];
    const reasons = [];
    let risk = 0;

    const inRegistry = ORN_RE.test(offer.orn || '') && (ctx.offers || []).some(o => o.orn === offer.orn);
    steps.push(`Looked up ORN ${offer.orn || '(none)'} in the registry → ${inRegistry ? 'found' : 'not found'}`);
    if (!inRegistry) { risk += 40; reasons.push('The ORN is missing or not registered on OfferVault.'); }

    const twins = (ctx.offers || []).filter(o => o.fingerprint && o.fingerprint === offer.fingerprint && o.id !== offer.id);
    steps.push(`Compared the SHA-256 fingerprint with ${(ctx.offers || []).length} registered offers → ${twins.length ? `${twins.length} duplicate(s)` : 'unique'}`);
    if (twins.length) { risk += 25; reasons.push(`The same terms were already issued as ${twins.map(t => t.orn).join(', ')}.`); }

    const banned = isBlacklisted(offer.companyName, ctx.blacklist);
    steps.push(`Checked "${offer.companyName}" against the public blacklist → ${banned ? 'LISTED' : 'not listed'}`);
    if (banned) { risk += 60; reasons.push(`${offer.companyName} is on the fraud blacklist.`); }

    const flags = offer.diffFlags || [];
    const severe = flags.filter(f => SEVERE_FLAGS.includes(f));
    steps.push(`Read the risk scan → ${flags.length ? flags.join(', ') : 'no flags'}`);
    if (severe.length) { risk += 50; reasons.push('The offer asks the candidate to pay money — genuine employers never do.'); }
    if (flags.length - severe.length > 0) { risk += 12 * (flags.length - severe.length); reasons.push(`${flags.length - severe.length} term(s) need a closer look: ${flags.filter(f => !severe.includes(f)).join(', ')}.`); }

    if (offer.verificationStatus === 'rejected') { risk += 30; reasons.push('This offer previously failed verification.'); }

    const score = Math.min(100, risk);
    const verdict = score >= 60 ? 'HIGH_RISK' : score >= 10 ? 'REVIEW' : 'SAFE';
    if (verdict === 'SAFE') reasons.push('Registered, unique, issuer in good standing and no risky terms found.');
    steps.push(`Decision → ${verdict} (risk ${score}/100)`);
    return { verdict, score, reasons, steps };
  }

  /**
   * Fraud Triage Agent — ranks a fraud report for the admin review queue.
   * @param {Object} report - Fraud report (companyName/reportedCompany, description, evidence, evidenceFileHash, orn)
   * @param {{offers?: Array, blacklist?: Array, fraudReports?: Array}} ctx
   * @returns {{priority: 'HIGH'|'MEDIUM'|'LOW', score: number, recommendation: 'confirm'|'investigate'|'request-evidence', reasons: string[], steps: string[]}}
   */
  function fraudTriage(report, ctx = {}) {
    const steps = [];
    const reasons = [];
    let score = 0;
    const company = report.reportedCompany || report.companyName || '';
    const evidence = Array.isArray(report.evidence) ? report.evidence.join(', ') : String(report.evidence || '');

    const strongText = evidence.length >= 60;
    steps.push(`Measured the evidence → ${evidence.length} characters${report.evidenceFileHash ? ' + fingerprinted file' : ''}`);
    if (strongText) { score += 25; reasons.push('Detailed written evidence was provided.'); } else { reasons.push('Evidence is thin — ask the reporter for documents.'); }
    if (report.evidenceFileHash) { score += 15; reasons.push('A supporting file was attached (SHA-256 recorded).'); }

    const feeSignal = FEE_WORDS.test(`${report.description} ${evidence}`);
    steps.push(`Scanned for fee-scam language (deposit, fee, UPI, transfer …) → ${feeSignal ? 'found' : 'none'}`);
    if (feeSignal) { score += 25; reasons.push('Describes a request for money — the most common fake-offer pattern.'); }

    if (report.orn) {
      const registered = (ctx.offers || []).some(o => o.orn === report.orn);
      steps.push(`Looked up the quoted ORN ${report.orn} → ${registered ? 'registered' : 'NOT registered'}`);
      if (!registered) { score += 15; reasons.push('The ORN on the letter does not exist in the registry.'); }
    } else {
      steps.push('No ORN quoted in the report');
    }

    const others = (ctx.fraudReports || []).filter(r => r !== report && r.id !== report.id && norm(r.reportedCompany || r.companyName) === norm(company));
    const listed = isBlacklisted(company, ctx.blacklist);
    steps.push(`Checked history for "${company}" → ${others.length} other report(s)${listed ? ', already blacklisted' : ''}`);
    if (others.length) { score += Math.min(20, others.length * 10); reasons.push(`${others.length} other report(s) name the same company.`); }
    if (listed) { score += 10; reasons.push('The company is already on the blacklist.'); }

    score = Math.min(100, score);
    const priority = score >= 60 ? 'HIGH' : score >= 35 ? 'MEDIUM' : 'LOW';
    const recommendation = score >= 60 ? 'confirm' : score >= 35 ? 'investigate' : 'request-evidence';
    steps.push(`Decision → ${priority} priority, recommend "${recommendation}" (score ${score}/100) — admin decides`);
    return { priority, score, recommendation, reasons, steps };
  }

  /**
   * Run the triage agent over a queue and sort by priority (highest first).
   * @param {Array} reports
   * @param {Object} ctx
   * @returns {Array<{report: Object, result: ReturnType<typeof fraudTriage>}>}
   */
  function triageQueue(reports, ctx) {
    return (reports || []).map(report => ({ report, result: fraudTriage(report, ctx) }))
      .sort((a, b) => b.result.score - a.result.score);
  }

  const api = { offerCheck, fraudTriage, triageQueue, isBlacklisted };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.OfferVaultAgents = api;
})(typeof window !== 'undefined' ? window : null);
