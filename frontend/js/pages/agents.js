/**
 * @fileoverview AI Agents page: the Offer Check Agent runs automatically as soon as a complete
 * ORN is typed, pasted or picked from the samples; the Fraud Triage Agent ranks the demo queue on load.
 */
'use strict';

(function () {
  const ORN_RE = /^ORN-\d{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
  const S = window.OfferVaultState;
  const UI = window.OfferVaultAgentsUI;

  /** Registry context the agents may consult. */
  const context = () => ({ offers: S.get('offers') || [], blacklist: S.get('blacklist') || [], fraudReports: S.get('fraudReports') || [] });

  /**
   * Run the Offer Check Agent for one ORN and render its explained verdict.
   * @param {string} orn
   */
  function checkOrn(orn) {
    const out = document.getElementById('offer-check-output');
    const ctx = context();
    const offer = ctx.offers.find(o => o.orn === orn) || { id: 'external', orn, companyName: 'Unknown issuer', role: 'Unregistered offer', diffFlags: [] };
    const result = window.OfferVaultAgents.offerCheck(offer, ctx);
    out.textContent = '';
    out.appendChild(UI.card(`${offer.companyName} — ${offer.role}`, result.verdict, result, orn));
  }

  const input = document.getElementById('agent-orn');
  let last = '';
  /** Normalise the field and run the agent once the ORN is complete (no button needed). */
  function onInput() {
    const v = input.value.toUpperCase().replace(/\s+/g, '');
    if (v !== input.value) input.value = v;
    if (ORN_RE.test(v) && v !== last) { last = v; checkOrn(v); }
  }
  input.addEventListener('input', onInput);
  input.addEventListener('paste', () => setTimeout(onInput, 0));
  document.querySelectorAll('[data-sample-orn]').forEach(b => b.addEventListener('click', () => {
    input.value = b.getAttribute('data-sample-orn');
    onInput();
  }));

  // Deep link: agents.html?orn=… runs immediately
  const fromUrl = new URLSearchParams(location.search).get('orn');
  if (fromUrl) { input.value = fromUrl; onInput(); }

  // Fraud Triage Agent: rank the pending demo queue automatically
  const triageOut = document.getElementById('fraud-triage-output');
  const ctx = context();
  const pending = ctx.fraudReports.filter(r => r.status === 'pending');
  if (!pending.length) {
    const p = document.createElement('p');
    p.className = 'empty-state';
    p.textContent = 'No pending reports right now — the queue is clear.';
    triageOut.appendChild(p);
  } else {
    window.OfferVaultAgents.triageQueue(pending, ctx).forEach(({ report, result }) => {
      triageOut.appendChild(UI.card(report.reportedCompany || report.companyName, result.priority, result, `${UI.ACTION[result.recommendation]} — an admin makes the final decision.`));
    });
  }
})();
