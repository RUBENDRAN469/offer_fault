/**
 * @fileoverview Renders the OfferVault agents (js/agents.js) inside the dashboards.
 * Every value is written with textContent — no user data ever reaches innerHTML.
 */
(function () {
  'use strict';

  const VERDICT = {
    SAFE: { label: 'Safe', cls: 'success' },
    REVIEW: { label: 'Review', cls: 'warning' },
    HIGH_RISK: { label: 'High risk', cls: 'danger' },
    HIGH: { label: 'High priority', cls: 'danger' },
    MEDIUM: { label: 'Medium priority', cls: 'warning' },
    LOW: { label: 'Low priority', cls: 'secondary' },
  };
  const ACTION = { confirm: 'Recommend: confirm & blacklist', investigate: 'Recommend: investigate', 'request-evidence': 'Recommend: request more evidence' };

  /** Create an element with optional class and text. */
  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /**
   * One result card: title, badge, reasons, collapsible step trace.
   * @param {string} title @param {string} key - verdict/priority key @param {Object} result
   * @param {string} [extra] - extra line under the badge
   * @returns {HTMLElement}
   */
  function card(title, key, result, extra) {
    const v = VERDICT[key];
    const box = el('article', 'agent-card');
    const head = el('div', 'agent-card__head');
    head.append(el('h3', 'agent-card__title', title), el('span', `badge badge-${v.cls}`, `${v.label} · ${result.score}/100`));
    box.appendChild(head);
    if (extra) box.appendChild(el('p', 'agent-card__action', extra));
    const ul = el('ul', 'agent-card__reasons');
    result.reasons.forEach(r => ul.appendChild(el('li', '', r)));
    box.appendChild(ul);
    const details = el('details', 'agent-card__trace');
    details.appendChild(el('summary', '', `How the agent decided (${result.steps.length} steps)`));
    const ol = el('ol');
    result.steps.forEach(s => ol.appendChild(el('li', '', s)));
    details.appendChild(ol);
    box.appendChild(details);
    return box;
  }

  /** Show a short "thinking" state, then render — keeps the run visible to the user. */
  function run(button, out, render) {
    return window.OfferVaultUI.withBusy(button, () => new Promise(resolve => {
      out.textContent = '';
      out.appendChild(el('p', 'agent-status', 'Agent is checking the registry, fingerprints and blacklist…'));
      setTimeout(() => { out.textContent = ''; render(); resolve(); }, 450);
    }), 'Running…');
  }

  /**
   * Candidate dashboard: Offer Check Agent over the signed-in candidate's offers.
   * @param {HTMLElement} section
   */
  function mountOfferCheck(section) {
    if (!section) return;
    const btn = section.querySelector('[data-agent-run]');
    const out = section.querySelector('[data-agent-output]');
    btn.addEventListener('click', () => run(btn, out, () => {
      const S = window.OfferVaultState;
      const user = S.get('currentUser');
      const ctx = { offers: S.get('offers') || [], blacklist: S.get('blacklist') || [] };
      const mine = ctx.offers.filter(o => o.candidateId === user.id);
      if (!mine.length) { out.appendChild(el('p', 'empty-state', 'You have no offers to check yet.')); return; }
      mine.forEach(o => {
        const r = window.OfferVaultAgents.offerCheck(o, ctx);
        out.appendChild(card(`${o.companyName} — ${o.role}`, r.verdict, r));
      });
    }));
  }

  /**
   * Admin dashboard: Fraud Triage Agent over pending fraud reports.
   * @param {HTMLElement} section
   */
  function mountTriage(section) {
    if (!section) return;
    const btn = section.querySelector('[data-agent-run]');
    const out = section.querySelector('[data-agent-output]');
    btn.addEventListener('click', () => run(btn, out, () => {
      const S = window.OfferVaultState;
      const ctx = { offers: S.get('offers') || [], blacklist: S.get('blacklist') || [], fraudReports: S.get('fraudReports') || [] };
      const pending = ctx.fraudReports.filter(r => r.status === 'pending');
      if (!pending.length) { out.appendChild(el('p', 'empty-state', 'No pending reports — the queue is clear.')); return; }
      window.OfferVaultAgents.triageQueue(pending, ctx).forEach(({ report, result }) => {
        out.appendChild(card(report.reportedCompany || report.companyName, result.priority, result, `${ACTION[result.recommendation]} — you make the final decision in the Fraud Report Queue.`));
      });
    }));
  }

  document.addEventListener('DOMContentLoaded', () => {
    const offerAgent = document.getElementById('offer-agent');
    const triageAgent = document.getElementById('triage-agent');
    mountOfferCheck(offerAgent);
    mountTriage(triageAgent);
    // Agents run automatically when the dashboard opens; the button re-runs them.
    [offerAgent, triageAgent].forEach(sec => {
      const btn = sec && sec.querySelector('[data-agent-run]');
      if (btn) { setTimeout(() => btn.click(), 300); btn.textContent = btn.textContent.replace(/^Run /, 'Re-run '); }
    });
  });

  window.OfferVaultAgentsUI = { mountOfferCheck, mountTriage, card, VERDICT, ACTION };
})();
