# Security Policy

## Reporting a vulnerability
Please **do not open a public issue**. Report privately through
[GitHub Security Advisories](https://github.com/G-Jayakiruthika/Offer_Vault/security/advisories/new).
We aim to acknowledge reports within 72 hours and to ship a fix or mitigation within 14 days.
A machine-readable contact is published at `/.well-known/security.txt` (RFC 9116).

## Supported versions
Only the latest `main` branch (deployed at https://offervault-theta.vercel.app) receives security fixes.

## Security model (summary)
| Area | Control |
|---|---|
| Passwords | Argon2id (m = 64 MiB, t = 3, p = 4), salted, rehash on parameter change |
| Sessions | HS256 tokens signed with `JWT_SECRET` (env only), `alg` pinned, expiry enforced; `HttpOnly; Secure; SameSite=Strict` cookie |
| Access control | Role + ownership checks on every API route; admin accounts cannot be self-registered |
| CSRF / CORS | JSON-only writes, Origin/Referer check for cookie auth; explicit origin allow-list (no `*`) |
| Abuse | Per-IP rate limits on every API, login lockout after 5 failures |
| Input | Allow-list validation (ORN, email, numeric ranges, sizes), prototype-pollution keys rejected, 16 KB body limit |
| Files | Evidence files: type allow-list, magic-byte check, ≤ 2 MB; only a SHA-256 is stored |
| Browser | CSP without inline scripts, Subresource Integrity on the only third-party script, HSTS, X-Frame-Options DENY, nosniff, Permissions-Policy, COOP/CORP |
| Output | User data rendered with `textContent`; APIs return JSON only; errors never include stack traces |
| Secrets | Only via environment variables; `.env*` git-ignored; automated secret scan in `npm test` |

The full report with the matching tests is in [README.md → Security report](README.md#7-security-report).
