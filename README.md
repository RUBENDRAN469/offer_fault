# OfferVault 🛡️ — India's Offer Letter Trust & Verification Platform

**PromptWars 2026 · Hack2Skill · Codex Monarch Community**

[![CI](https://github.com/G-Jayakiruthika/Offer_Vault/actions/workflows/ci.yml/badge.svg)](https://github.com/G-Jayakiruthika/Offer_Vault/actions/workflows/ci.yml) ![Tests](https://img.shields.io/badge/tests-792%20passing-brightgreen) ![Coverage](https://img.shields.io/badge/backend%20coverage-97%25-brightgreen) ![Lighthouse a11y](https://img.shields.io/badge/accessibility-100-brightgreen) ![License](https://img.shields.io/badge/license-MIT-blue)

🔗 **Live app:** https://offervault-theta.vercel.app  
▶️ **Live demo (no sign-up):** https://offervault-theta.vercel.app/pages/demo.html — one-click dashboards, guided 5-step story and a captioned demo video  
📦 **Repository:** https://github.com/G-Jayakiruthika/Offer_Vault

---

## Table of contents
1. [Problem](#1-problem)
2. [Solution](#2-solution)
3. [Demo credentials](#3-demo-credentials)
4. [PromptWars requirement coverage](#4-promptwars-requirement-coverage)
5. [Architecture](#5-architecture)
6. [API reference](#6-api-reference)
7. [Security report](#7-security-report)
8. [Verification report (tests, Lighthouse, accessibility)](#8-verification-report)
9. [Run locally](#9-run-locally)
10. [Deploying to Vercel](#10-deploying-to-vercel)
11. [Known limitations](#11-known-limitations)

---

## 1. Problem
Fake job offers are a common scam in India. Candidates receive letters on forged letterheads, are asked for a "training deposit", or find out that the WhatsApp promise (₹15 LPA, Bengaluru) differs from the written terms (30% fixed pay, 12-month probation, clawback on the joining bonus). Candidates have no neutral place to check an offer, and genuine employers have no way to prove an offer is real.

## 2. Solution
OfferVault gives every offer letter an **ORN (Offer Registration Number)**, modelled on India's GST IRN, plus a **SHA-256 fingerprint** of its binding terms. Then:

| Who | What they get |
|---|---|
| **Candidate** | All their offers with a **salary band** only (exact CTC never shown unless they consent), accept/decline, DPDP-style consent controls, evidence-backed fraud reports, data export and account erasure |
| **HR** | Issue offers with a live **fake-offer risk pre-scan**, automatic ORN + fingerprint, duplicate blocking, pipeline tracking |
| **Company** | Company-wide pipeline across all lifecycle stages, SHA-256 column, audit log, can **appeal** a blacklist listing with evidence |
| **Admin** | User management, fraud-report review queue, blacklist decisions, **appeals queue**, system audit log |
| **Public (no login)** | **Check an Offer** (ORN lookup, file fingerprint, risk scanner), **A11y Lens** (accessibility lab), **AI Agents** page, **Scam Alerts** (public blacklist + appeals), **Public Stats** (transparency dashboard), **Try Demo** |
| **Everyone** | Home, About, Services, Prices and Contact pages explaining the platform |

## 3. Demo credentials
Every demo account uses the password **`demo123`**. On the [Live Demo page](https://offervault-theta.vercel.app/pages/demo.html) every account also has a one-click **Sign in** button.

| Role | Name | Email | What judges will see |
|---|---|---|---|
| Candidate | Arjun Sharma | `candidate@demo.com` | 2 offers (one with risk flags) · a **pending consent request** · Offer Check Agent |
| Candidate | Meera Nair | `meera@demo.com` | Pre-joining at TechCorp · declined Nimbus offer · filed a fraud report |
| Candidate | Rahul Verma | `rahul@demo.com` | Joined — full lifecycle timeline |
| Candidate | Sneha Iyer | `sneha@demo.com` | One revoked offer (reason recorded) · one delayed joining |
| Candidate | Karthik Raja | `karthik@demo.com` | New offer with a long-probation flag |
| HR | Priya Mehra (TechCorp India Ltd) | `hr@demo.com` | 4 offers (accepted, pre-joining, joined, revoked) · issue + risk pre-scan |
| HR | Vikram Rao (Nimbus Analytics Pvt Ltd) | `hr2@demo.com` | 3 offers at a second company |
| Company | TechCorp India | `company@demo.com` | Pipeline tabs, SHA-256 fingerprints, audit log |
| Company | Nimbus Analytics | `company2@demo.com` | Second company pipeline |
| Admin | Admin User | `admin@demo.com` | 2 pending fraud reports, 1 pending appeal, **Fraud Triage Agent**, audit log |

**Sample data:** 10 users, 9 offers covering every stage (offered, accepted, pre-joining, joined, delayed, declined, revoked and one fake), consent requests, lifecycle timelines, 4 fraud reports (strong and weak evidence), 2 blacklisted companies, 1 appeal and a full audit trail. ORNs `ORN-2024-TECH-0001-XJ7K` and `ORN-2026-TECH-0087-RV2L` are genuine; `ORN-2024-FAKE-0099-ZZ0Z` belongs to a blacklisted issuer. **Settings → Reset Demo Data** restores everything.

You can also create your own Candidate, HR or Company account on **Sign Up**. Admin accounts cannot be self-registered.

### December 2026 redesign
- **SaaS look:** teal-blue `#0F4C5C` and peach-beige `#F7D7B8` on white and light-blue backgrounds, dark navy text, and peach call-to-action buttons with teal text (no other accent colour). Headings use JetBrains Mono, body text Plus Jakarta Sans. Every colour is a CSS variable in `frontend/css/saas.css`, with a matching dark mode.
- **Navbar:** white, rounded and sticky. Home · About · Services · Prices · Pages (dropdown with every tool) · Contact, plus **Sign In** and a peach **Get a Demo** button. Once you sign in, Sign In becomes a chip with your name, role and a sign-out button. Above the navbar, a one-click bar opens any demo role (Candidate, HR, Company, Admin). It shrinks and gains a shadow on scroll, and becomes a hamburger menu on tablets and phones.
- **Hero:** a large teal section with an organic SVG wave cutting into the white section below, a word-by-word headline reveal, a peach button with an underline accent, and a line-art illustration of a person at a dashboard with floating doodles. A switch shows the **second hero variant**: a glossy chrome sphere on a teal-blue gradient (also used on the Services page).
- **New pages:** About (mission, values, timeline), Services (six service cards, split section with the product-tour video and a play button, checklist, pricing, testimonials), Prices (monthly/annual switch, plan comparison, FAQ) and Contact (form + help routes).
- **Motion:** GSAP + ScrollTrigger and Lenis smooth scrolling, all **self-hosted** (`frontend/js/vendor/`, so the strict CSP still allows only `'self'`). Fade-up and stagger reveals on every section, a morphing and self-drawing wave, floating doodles, parallax blobs, counting numbers, card lift with a soft peach glow, sliding-fill buttons and a page-load intro. Everything switches off for `prefers-reduced-motion` and the site's own *Reduce motion* setting. Endless loops start only after the page has loaded, so they don't slow the first paint.
- **Shared chrome:** the navbar and footer live once in `scripts/partials/` and are stamped into every public page by `npm run build` (`scripts/layout.js`), which also marks the current page.

### HR verification (anti-impersonation)
Many job scams start with someone *pretending* to be a company's HR. On OfferVault an HR account **cannot issue offers until it is verified**.
- **Sign-up:** HR accounts give their work email, designation and the company's CIN (GSTIN optional).
- **Automatic checks** (`frontend/js/hr-verify.js`, shared by the browser and the API): work email is not free webmail (Gmail, Yahoo, Outlook, Rediffmail …), the email domain matches the company, the CIN has the MCA format, the GSTIN format, and the company is not on Scam Alerts. Each account gets a risk level and a recommendation.
- **Who decides:** the company approves or rejects its own HR team (*My HR Team* on the company dashboard); platform admins see every HR account (*HR Verification* on the admin dashboard). Every decision is written to the audit log.
- **Locked until verified:** pending or rejected HR accounts see why on their dashboard, and the issue form is disabled. The API enforces the same rule (`403 HR_NOT_VERIFIED`).
- **Anyone can check a recruiter:** *Check an Offer → Verify a Recruiter* looks up an email as you type and warns about free-mail strangers. ORN results also show whether the issuer was a verified recruiter.
- **Demo:** `anita.hr@demo.com` (honest, waiting for approval) and `kiran.hr@demo.com` (claims TechCorp with a Gmail address and a fake CIN). Password `demo123`.
- **API:** `GET /api/recruiters/check?email=` (public, masked), `GET /api/recruiters/me`, `GET /api/recruiters/queue` (admin/company), `PATCH /api/recruiters/:email` `{ decision, note }`.

### A11y Lens (new feature)
Developers often skip accessibility. **A11y Lens** (`pages/a11y-lens.html`) lets anyone paste a URL or paste/upload HTML and CSS and see a **split-screen live preview**: the original page next to a simulation of **protanopia, deuteranopia, tritanopia, cataracts or dyslexia**.
- **Grading:** every text/background colour pair (including `var()`, gradients, media queries, `<style>` blocks and inline `style=""`) gets a WCAG 2.1 contrast ratio for normal vision and for each colour-blindness type, and the page gets a 0–100 score.
- **Auto-fix:** each failing text colour is moved to the nearest shade of the same hue that reaches 4.5:1 for normal vision *and* all three simulations. The tool outputs the exact fixed CSS (a `:root` palette plus per-selector rules) that you can copy or download.
- **Database role:** scanned URLs, audit scores and saved colour-safe palettes are stored through `backend/utils/lens-store.js`. The matching PostgreSQL tables are in `backend/db/schema.sql`, and the browser keeps a local copy of your history.
- **Safety:** URLs are fetched server-side with an SSRF guard (`backend/utils/safe-fetch.js`): http/https only, standard ports, no credentials, and every DNS answer must be a public address. The socket connects to the checked address (no DNS rebinding), redirects are re-checked (max 3), and there are size and time limits. Previews are sanitised (no scripts, handlers, frames or `javascript:` links) and served with a `sandbox` CSP that only OfferVault can frame.
- **Engine:** `frontend/js/a11y-lens-core.js` runs in both the browser and Node. Colour-blindness uses the Machado, Oliveira & Fernandes (2009) matrices in linear RGB.

### What's new in the final version
- **Plain-language menus:** *Check an Offer · AI Agents · Scam Alerts · Public Stats · Try Demo* (were Verify / Transparency / Blacklist / Demo).
- **AI Agents page** (`pages/agents.html`) — the agents are now visible to everyone: type or paste an ORN and the Offer Check Agent runs by itself; the Fraud Triage Agent ranks the demo queue on load.
- **Help 24/7 assistant** on every page (`js/chatbot.js`) — answers from a built-in knowledge base of 29 topics (fee scams, risk flags, salary bands, appeals, your data, demo logins…) and runs the Offer Check Agent when you paste an ORN. Works offline, no API key.
- **Automatic scanners** — ORN lookup, fingerprinting, the risk scanner, HR pre-scan and Scam Alerts search run as you type or paste; no extra button clicks.
- **Dashboard navigation** — sidebar links scroll to and highlight their section (scroll-spy), and public pages show a *Back to my dashboard* bar when you are signed in.
- **New identity** — a "Trust Blue & Verified Green" palette for dark and light mode (blue for trust, green for verified, amber for the main call to action; every text colour passes WCAG AA), Sora + Plus Jakarta Sans type, [Phosphor](https://phosphoricons.com) duotone icons (MIT) instead of emoji, a custom desktop cursor and a slim top-bar preloader that never hides content.

### Agents
Two explainable, rule-based agents (`frontend/js/agents.js`) run entirely in the browser. They need no API keys and give the same answer every time, and **a person always makes the final decision**.

| Agent | Where | What it does |
|---|---|---|
| **Offer Check Agent** | Candidate dashboard | For each offer: looks up the ORN in the registry → compares SHA-256 fingerprints for duplicates → checks the blacklist → reads the risk scan → verdict **Safe / Review / High risk** with reasons and a step-by-step trace |
| **Fraud Triage Agent** | Admin dashboard | For each pending fraud report: measures the evidence → detects fee-scam language → checks the quoted ORN → counts earlier reports and blacklist status → ranks the queue and recommends **confirm / investigate / request evidence** |

## 4. PromptWars requirement coverage

| Requirement | Where | Status |
|---|---|---|
| Candidate portal | `candidate/dashboard.html` — offers, band, consent, lifecycle, fraud report | ✅ |
| HR / Company portals | `hr/dashboard.html`, `company/dashboard.html` | ✅ |
| Admin portal | `admin/dashboard.html` — users, fraud queue, appeals, audit | ✅ |
| All offer statuses | `offered, accepted, declined, withdrawn, pre_joining, joined, delayed, revoked, expired`, enforced by a role-aware state machine (`backend/utils/store.js`) | ✅ |
| Verification statuses | `VERIFIED, REVOKED, EXPIRED, BLACKLISTED_ISSUER, NOT_FOUND, INVALID` (`/api/verify`) | ✅ |
| Duplicate offer detection | SHA-256 over normalised terms. Duplicates are blocked with `409` plus the existing ORN, in both the API and the browser demo | ✅ |
| Fake-offer detection | Risk scanner flags `LOW_FIXED_RATIO, LONG_PROBATION, JOINING_BONUS_CLAWBACK, HIDDEN_OFFICE_CLAUSE, VARIABLE_DISCREPANCY, UPFRONT_FEE` → LOW / MEDIUM / HIGH; blacklisted issuers cannot issue offers | ✅ |
| Consent-gated compensation sharing | Only a band is shown by default. The exact CTC is revealed only after the candidate sets `PATCH /api/offers/:orn/consent {shareExactCtc:true}`, and consent can be withdrawn | ✅ |
| Transparency dashboard | `pages/transparency.html` — status distribution, risk-flag frequency, CTC bands, fraud stats (anonymised) | ✅ |
| Evidence-backed fraud reporting | An evidence description (≥ 20 chars) is required. An optional evidence file is validated (type, magic bytes, ≤ 2 MB) and stored **only as a SHA-256 fingerprint** | ✅ |
| Appeals | The company files an appeal with a statement + evidence → listing shows "Under appeal" → admin upholds (delists) or rejects. Every step is audited | ✅ |
| ISO-aligned Data Privacy tab | `pages/privacy.html` — ISO/IEC 27701 PIMS overview, rights, consent controls, cookies, my data (linked from the footer) | ✅ |
| Legal / consent / deletion controls | Consent required at sign-up; JSON data export; account erasure that pseudonymises offers so ORNs stay verifiable (DPDP Act 2023 §11–12) | ✅ |
| Agents (explainable automation) | Offer Check Agent (candidate) and Fraud Triage Agent (admin); every result shows its reasons and steps, and a human decides | ✅ |
| High-traffic / DB stability | Rate limits, bounded stores, memory guard, `/api/health`; load test: 2,000 concurrent verifications, 300 parallel issuances, 6,000 unique clients | ✅ |

## 5. Architecture

```
frontend/  (static HTML/CSS/JS — no framework)
  index.html · pages/{about,services,pricing,contact,a11y-lens,agents,demo,verification,transparency,blacklist,privacy,login,signup}.html
  candidate/ hr/ company/ admin/ dashboards
  js/        shared modules: state.js (demo store) · auth.js · api.js · verification.js · consent.js · appeals.js · ui.js · display.js · accessibility.js
  js/pages/  one controller per page (no inline <script> anywhere)
  js/motion.js (GSAP + ScrollTrigger + Lenis) · js/site.js (hero switch, pricing, video, contact) · js/a11y-lens-core.js
  js/vendor/ gsap · ScrollTrigger · lenis (self-hosted, not edited)
  css/       design tokens + components + theme layer + saas.css (redesign layer);  css/pages/ page-specific styles
  js/min/, *.min.css  build output from `npm run build` (served to browsers)
backend/  (Vercel serverless functions, Node 18+)
  api/auth.js · offers.js · verify.js · fraud.js · privacy.js · a11y.js
  utils/safe-fetch.js — SSRF-safe fetcher for A11y Lens · utils/lens-store.js — scans + palettes
  db/schema.sql       — PostgreSQL tables for A11y Lens
  utils/security.js  — tokens, cookies, CORS, CSRF, rate limiting, headers, body validation
  utils/store.js     — repository (statuses, transitions, fingerprints, hash-chained audit)
  utils/validation.js · utils/hash.js (Argon2id)
scripts/  build.js (minify + cache-bust) · layout.js + partials/ (shared navbar and footer)
testing/  unit · integration · security · load · e2e (browser) · a11y (axe) · server.js
```

**Two layers:**
- **Hardened REST API** (`/api/*`): the production security model. It is fully covered by the integration, security and load tests.
- **Browser demo mode:** the UI keeps demo data in `localStorage` so judges can click through every role with no backend state. When the API returns `401` (no session), the UI falls back to this demo store. All user text is rendered with `textContent`.

## 6. API reference

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth` | — | Login → signed token + HttpOnly cookie |
| POST | `/api/auth/register` | — | Register (candidate / hr / company; consent required) |
| POST | `/api/auth/logout` · GET `/api/auth/me` | cookie/Bearer | Session |
| GET | `/api/offers` · `/api/offers/:orn` | any role (scoped) | List / read (exact CTC only for issuer/company/admin) |
| POST | `/api/offers` | hr, company | Issue offer (ORN + SHA-256, duplicate + blacklist checks) |
| PATCH | `/api/offers/:orn` | role-aware | Lifecycle transition |
| PATCH | `/api/offers/:orn/consent` | candidate (owner) | Grant / withdraw exact-CTC sharing |
| GET | `/api/verify?orn=` · `?fingerprint=` | public | Verification status |
| POST | `/api/verify/offer-gap` (alias `/naitei`) | public | Fake-offer risk scan |
| GET | `/api/fraud?q=` | public | Blacklist (reporter identity never exposed) |
| POST | `/api/fraud` | candidate, hr | Evidence-backed report |
| GET | `/api/fraud/queue` · PATCH `/api/fraud/:id` | admin | Review (decision note required) |
| POST | `/api/fraud/:id/appeal` | company, hr | Appeal with statement + evidence |
| GET | `/api/privacy/export` · DELETE `/api/privacy/erase` | owner | DPDP access / erasure |
| GET | `/api/privacy/audit` | admin | Hash-chained audit log |
| GET | `/api/health` | public | Liveness |
| POST | `/api/a11y/scan` | public | A11y Lens audit of `{ url }` or `{ html, css }` → score, graded pairs, fixed CSS; the scan is stored |
| GET | `/api/a11y/scans` · `/api/a11y/palettes` | public | Recent scans · saved palettes |
| GET | `/api/recruiters/check?email=` | public | Is this a verified recruiter? (masked, no CIN) |
| GET | `/api/recruiters/me` · `/api/recruiters/queue` | HR · admin/company | My verification · review queue |
| PATCH | `/api/recruiters/:email` | admin / own company | Approve or reject a recruiter |
| POST | `/api/a11y/palettes` | public | Save a colour-safe palette `{ name, colors, css }` |
| POST | `/api/a11y/preview` | public (same-origin form) | Sanitised, sandboxed preview HTML with an optional vision simulation |

## 7. Security report

| Control | Implementation | Verified by |
|---|---|---|
| **Secrets** | No secrets in code. `JWT_SECRET`, `ALLOWED_ORIGIN` and `DEMO_PASSWORD` come from environment variables (`.env.example` lists placeholders only). If `JWT_SECRET` is missing, a random per-instance key is generated, so tokens can never be signed with a known value | `security.test.js` scans every tracked file for AWS/GitHub/Slack/Google/Stripe keys and private keys; `.env`/`*.pem` are git-ignored |
| **Password hashing** | **Argon2id**, m = 65,536 KiB, t = 3, p = 4 (OWASP), salted, automatic rehash. Demo users are hashed at cold start. The old plaintext "stub" fallback was removed (memory-hard scrypt is used only if native argon2 cannot load) | Hash format and params asserted; salts differ |
| **Tokens** | HS256 JWT signed with HMAC-SHA256, `alg` pinned (blocks `alg:none`), `exp` enforced, timing-safe comparison, role allow-list | Forged role-escalation token → 401; `alg:none` and expired tokens rejected |
| **Cookies** | `ov_session`: `HttpOnly; Secure; SameSite=Strict; Path=/api` | Asserted on login |
| **CSRF** | Cookie-authenticated writes must be `application/json` (HTML forms can't send it cross-site) **and** come from an allowed Origin/Referer | Form-post and foreign-Referer attacks → 403 |
| **Auth / RBAC** | Every route checks role + ownership. No admin self-registration. Candidates can only read/act on their own offers (IDOR blocked) | 403 tests for each role boundary |
| **Brute force** | 10 login attempts/min/IP (429 + `Retry-After`); account lockout after 5 failures for 15 min (423); identical errors and timing for unknown user vs wrong password | Rate-limit + lockout tests |
| **Rate limits** | Per-IP sliding window on every API (auth 10/min, fraud 20/min, offers 60/min, verify/blacklist 120/min); bucket memory guard | Load test: single-IP flood throttled at exactly 120 |
| **CORS** | Explicit allow-list (no `*`) plus strict same-origin; disallowed origins → 403 | CORS tests |
| **HTTPS / headers** | HSTS (2 years, preload), CSP with **no inline scripts or styles** (`script-src 'self'`, `style-src 'self'` + one pinned CDN file loaded with **Subresource Integrity**), `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`, `upgrade-insecure-requests`; CORP/COOP, X-Permitted-Cross-Domain-Policies, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, COOP; API responses `Cache-Control: no-store` | Header tests (API + `vercel.json`) |
| **SQLi** | No SQL is built from strings anywhere; all lookups are keyed by validated values. A future DB adapter must use parameterised queries | `store.js` scanned for SQL strings; SQLi payloads rejected by validators |
| **XSS** | Strict allow-list validation (ORN regex, email, lengths); APIs return JSON only; UI renders user data with `textContent` (never `innerHTML`); CSP | XSS payload tests |
| **Input / price validation** | CTC must be a positive number ≤ ₹10 crore; bonus ≤ CTC; probation 0–24; body ≤ 16 KB; JSON object only; `__proto__`/`constructor` keys rejected | Negative/huge/non-numeric CTC, oversized body, prototype-pollution tests |
| **File validation** | Evidence files: PDF/PNG/JPEG only, ≤ 2 MB, **magic bytes must match** the declared type; only the SHA-256 is stored; verify-page uploads ≤ 10 MB and hashed locally | Spoofed `.pdf` rejected in E2E |
| **Error handling / debug** | `NODE_ENV=production`; every handler is wrapped so errors return a generic 500 with no stack trace; no `console.log`, `debugger` or `eval` in API code | Static checks |
| **Audit** | Hash-chained audit log (each entry stores the previous entry's SHA-256) for logins, issuance, duplicates blocked, status changes, consent, fraud decisions, appeals, export, erasure | Chain-integrity test |
| **Privacy** | Salary bands by default; exact CTC only with candidate consent; reporter identity hidden; erasure pseudonymises personal data while keeping the public ORN registry intact | Consent + erasure tests |

## 8. Verification report

**Automated tests — `npm test` (ESLint with zero warnings, then 792 checks, all passing):**

| Suite | File | Checks |
|---|---|---|
| Unit — verification, consent, state (frontend) | `testing/unit/{verification,consent,state}.test.js` | 81 |
| Unit — validation, hashing, store indexes, security helpers (backend) | `testing/unit/backend-utils.test.js` | 62 |
| Unit — Offer Check + Fraud Triage agents | `testing/unit/agents.test.js` | 15 |
| Unit — Help assistant retrieval + ORN answers | `testing/unit/chatbot.test.js` | 13 |
| Unit — A11y Lens engine (colour maths, simulations, fixes, CSS extraction, sanitiser, dyslexia view) | `testing/unit/a11y-lens.test.js` | 30 |
| Unit — HR verification engine (free-mail list, domain match, CIN/GSTIN, blacklist, risk score) | `testing/unit/hr-verify.test.js` | 27 |
| API integration — full OfferTrust workflows | `testing/integration/api.test.js` | 78 |
| API integration — A11y Lens scans, palettes, previews, URL scans of a stub site | `testing/integration/a11y.test.js` | 34 |
| Security — tokens, RBAC/IDOR, CORS/CSRF, injection, rate limit, headers, secrets, CSP / no inline or third-party scripts, SSRF guard, sandboxed previews | `testing/security/security.test.js` | 87 |
| Load & resilience | `testing/load/load.test.js` | 11 |
| Browser E2E (real Chrome) — sign-up → HR issue → duplicate block → candidate band → fraud report with evidence → public verify → admin blacklist → company appeal → admin uphold → export → erasure → theme / A+ → menus, AI Agents page, Help assistant, auto ORN check, toast close, sidebar highlight, back bar → new navbar, Pages dropdown, hero variants, GSAP/Lenis, pricing switch, video, contact form, mobile menu → Sign In, one-click role bar, breadcrumbs, no duplicate pricing/video on Home → HR verification: unverified HR locked out, admin rejects an impersonator, company HR team, public recruiter check → A11y Lens scan, previews, simulations, saved palette, SSRF refusal | `testing/e2e/workflow.test.js` | 100 |
| Accessibility — axe-core WCAG 2.1 A/AA on 18 pages × light/dark × desktop/mobile, plus zero console errors, meta description, favicon, no mobile horizontal scroll | `testing/a11y/a11y.test.js` | 254 |

**Continuous integration:** `.github/workflows/ci.yml` checks the build is up to date, then runs lint, every suite (including headless-Chrome E2E and axe) and coverage on each push and pull request.

**Backend coverage (`npm run test:coverage`, c8):** 97.5% lines · 99.0% functions · 81.0% branches.

**Lighthouse 12 (mobile + desktop) on the public pages:**
- Accessibility **100**
- SEO **100**
- Best Practices **100**
- Performance **84–100** (home page 84–92 with its GSAP intro, other pages 89–100), measured on an uncompressed local server (Vercel adds Brotli in production)

The four signed-in dashboards are audited with axe-core in the a11y suite (0 WCAG A/AA violations, 0 console errors).

Fixes made: favicon, meta descriptions, non-blocking Google Fonts (`media="print"` swap; the CSS `@import` was removed), three.js lazy-loaded after idle (skipped on mobile and reduced-motion), non-composited `ovGradientShift` animations removed, ARIA role / label-name / contrast / focusable-scroll-region issues.

### Code quality & efficiency
- **Lint:** ESLint (`eslint:recommended` + `eqeqeq`, `prefer-const`, `no-var`, `no-eval`) across backend, tests, build script and frontend JS. It runs first in `npm test` with `--max-warnings 0`.
- **Structure:** one shared security module and one repository module for all API functions (no copy-pasted auth/CORS/header code). Handlers are small, single-purpose and documented with JSDoc.
- **Indexed data access:** O(1) hash-map indexes for duplicate fingerprints and per-candidate / per-issuer offers, so no full-registry scans on hot paths. The blacklist is memoised as a Set and invalidated on every fraud-report change.
- **Lean payloads:** `GET /api/offers` returns summary fields only (no lifecycle / notes). Full detail comes from `GET /api/offers/:orn`, and public verification returns a band-only record.
- **Never-hanging UI:** every API call has a 6-second `AbortController` timeout with an instant rule-based local fallback. Core actions (issue offer, report fraud, verify ORN) lock their button with a busy label and ignore double clicks (`OfferVaultUI.withBusy`).
- **Caching in the browser:** SHA-256 digests are memoised (bounded cache). The blacklist table re-renders only when its data changes (`OfferVaultUI.renderIfChanged`).
- **Build:** `npm run build` (esbuild) minifies CSS 216 KB → 166 KB (7 requests → 3) and JS 283 KB → 172 KB (GSAP, ScrollTrigger and Lenis ship pre-minified from `js/vendor/`). Pages load content-hashed URLs, so Vercel serves them with a one-year `immutable` cache and Brotli compression.
- **Front-end performance:** non-blocking web fonts; three.js is loaded only on desktop, after idle and never with reduced motion; the demo video uses `preload="none"`; animations are composited-only.

## 9. Run locally

You need Node.js 18 or newer and Git.

```bash
git clone https://github.com/G-Jayakiruthika/Offer_Vault.git
cd OfferVault
npm install                      # argon2 + test tooling
cp .env.example .env             # set JWT_SECRET (node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
node testing/server.js 8080      # production-like server (frontend + real API + vercel.json headers)
npm run build                    # minify CSS/JS + update asset URLs (after editing frontend/css or frontend/js)
npm test                         # lint + all suites (browser suites use your installed Chrome; set CHROME_PATH if needed)
```

Then open <http://localhost:8080>. Try **Get a Demo** for the four dashboards, and **Pages → A11y Lens → Load a sample with problems** for the accessibility lab.
To change the navbar or footer, edit `scripts/partials/header.html` or `footer.html` and run `npm run build`.

## 10. Deploying to Vercel
Pushing to `main` deploys automatically. In **Vercel → Project → Settings → Environment Variables** set:
- `JWT_SECRET` — 64 random hex characters. **Required** so tokens issued by `/api/auth` verify in the other functions.
- `ALLOWED_ORIGIN` — optional, extra comma-separated origins.

## Responsible disclosure
See [SECURITY.md](SECURITY.md) and `/.well-known/security.txt`.

## 11. Known limitations
- The API's repository is **in-memory per serverless instance** (the interface is ready for Postgres via `DATABASE_URL`). The browser demo uses `localStorage`, so data is per-browser. Use **Reset Demo Data** to restore it.
- The browser demo store hashes sign-up passwords with salted PBKDF2-SHA256 (Web Crypto, 210k iterations). Argon2id runs on the server API.
- Rate limits are per instance. A shared store (e.g. Upstash Redis) is the next step for multi-region limits.
- A11y Lens scans and palettes use the same in-memory repository on the server (`backend/db/schema.sql` holds the matching Postgres tables), plus a copy in your browser. URL scans read the page's HTML and up to 6 linked stylesheets; colours set by JavaScript at runtime are not seen. Cataracts and dyslexia views are empathy approximations, not medical simulations.
- Pricing on the Prices page is planned pricing for after the pilot; testimonials are illustrative stories based on the demo accounts.

---
Built for India 🇮🇳 — DPDP Act 2023 · ISO/IEC 27701 · WCAG 2.1 AA · [MIT License](LICENSE)

