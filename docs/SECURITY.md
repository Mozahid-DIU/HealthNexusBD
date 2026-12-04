# HealthNexus BD — Security

> Security controls, how each is implemented, and a pre-commit checklist.
> Health data is sensitive → security is a first-class requirement, not an add-on.

## 1. Security goals (map to the project pitch)

| Goal | Control |
|------|---------|
| Data ownership | Patient-controlled, OTP consent, session-scoped access |
| Confidentiality | AES-256 encryption at rest + TLS in transit |
| Integrity | Immutable append-only audit log |
| Authenticity | JWT auth + BMDC/DGHS verification |
| Accountability | Every access logged (who/what/when/IP) |

---

## 2. Authentication

- **Passwords** hashed with **bcrypt** (cost ≥ 12) or argon2. Never stored or logged in plaintext; encryption is *not* used for passwords (one-way hashing only).
- **JWT**: short-lived **access token** (~15 min) + longer **refresh token** (~7 days). Both carry the user's `tokenVersion` (access: `{ sub, role, ver }`).
- **Instant revocation**: every authenticated request re-reads the user (one primary-key lookup). A token whose `ver` is older than the user's `tokenVersion` gets `401`, and a suspended account gets `403`. The role is taken from the database, not the token.
  - Suspend, reject (doctor/lab), logout and password reset all bump `tokenVersion`, so the user is signed out on their **next request**, not when the token expires.
  - Reinstating a suspended user does not revive their old tokens; they must log in again.
- Secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`) live in `.env`, min 32 random chars, never in code.
- Doctor/lab accounts stay `pending` and **cannot act** until admin approval.

## 3. Authorization (RBAC)

- `rbac` middleware enforces role per route (`requireRole('doctor')`).
- Doctors can read a patient's records **only with an active `AccessSession`** — checked in the service layer, not just the route.
- Labs can upload only against an existing **prescribed test**; they cannot read patient history.
- Admin actions are restricted to `role=admin` and fully audited.

## 4. Consent & OTP

- Consent OTP is **6 digits**, **hashed** (bcrypt) before storage — never stored in plaintext (`OtpToken.codeHash`).
- **Expiry** enforced (`expiresAt`, e.g. 5 min) and **attempt limit** (`attempts`, e.g. 5) → lockout on exceed.
- OTP is single-use (`isUsed`) and tied to one `AccessSession`.
- Access is **session-scoped**: `expiresAt` auto-expires; patient can `revoke` early.
- OTP delivery: **BulkSMSBD** to the patient's phone; the doctor enters the shared code.

### 4a. Emergency access (v2)

A patient who cannot share the code (unconscious, in surgery) must still be treatable, so emergency access is
**never refused**; instead nothing about it is hidden.

- **Nominee path:** the code goes to up to two people the patient named and who proved their phone with an SMS
  code. The doctor gets a normal 30-minute session. The patient is told by SMS.
- **Break-glass:** read-only for 30 minutes (writes answer `EMERGENCY_READ_ONLY`), a reason of at least 20
  characters is required, and beyond the daily allowance (2, or 10 for emergency-department doctors) a 60-character
  reason and an instant flag on the admin dashboard.
- **Visibility:** the patient (with the reason) and every confirmed nominee get an SMS at once; nominees are not
  told the clinical reason. The audit log records `emergency` entries (append-only). The patient can report an
  access as not right.
- **Review:** every break-glass waits for an admin, with warning signs computed for them. "Misuse" suspends the
  doctor and signs them out.

## 5. Encryption

- **At rest:** medical record content (`content_encrypted`) and lab file references (`file_ref_encrypted`) encrypted with **AES-256-GCM**.
  - The patient's **NID** (optional since v2) is AES-256-GCM encrypted too. Duplicates are found through `nid_hash`, an HMAC-SHA256 with a key derived from `AES_SECRET_KEY`, so the small space of NIDs cannot be brute-forced from a database dump. NIDs stored in plain text by v1 are encrypted at API startup (`encryptLegacyNids`). Rotating `AES_SECRET_KEY` therefore needs a re-encryption job that also recomputes every `nid_hash`, or duplicate checks stop matching.
  - Lab report **PDF bytes** are also AES-256-GCM encrypted *before* upload, so Cloudinary only ever holds ciphertext. A leaked storage URL is useless on its own.
  - Files are never handed out as links: the backend decrypts and streams them through authenticated endpoints (`/patient/lab-reports/:id/file`, `/lab/reports/:id/file`) with `Cache-Control: no-store`.
  - Random 12-byte **IV per record**; GCM **auth tag** stored to detect tampering.
  - Key from `AES_SECRET_KEY` (32 bytes / 64 hex) in `.env` — **never** in the database, so a DB dump alone is unreadable.
  - Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
- **In transit:** HTTPS/TLS everywhere; AI (Gemini), SMS, and email calls over TLS.
- Data sent to Gemini is **de-identified** (strip name/UHID/NID) — only clinical text.

## 6. Input validation & injection

- **Zod** schema on every route (body/params/query) → fail fast with safe messages.
- **Prisma** parameterizes all queries → SQL injection prevented by design (no raw string concatenation).
- File uploads: validate MIME type (PDF only) and size cap; store outside web root; never trust the original filename.

## 7. Transport & headers

- **Helmet** for secure headers (`X-Content-Type-Options`, `X-Frame-Options: DENY`, HSTS, etc.).
- **CORS** locked to the known frontend origin(s).
- Cookies (if used for refresh token): `httpOnly`, `secure`, `sameSite`.

## 8. Rate limiting & abuse

- `express-rate-limit` on `/auth/login`, `/auth/forgot-password`, `/consent/request`, `/consent/verify`, `/consent/resend`.
- Generic auth errors ("Invalid credentials") — no user enumeration.
- OTP resend throttled; lockout after repeated failures.

## 9. Audit log (integrity)

- **Append-only**: insert only; no update/delete API, admin has no delete permission.
- **Enforced by the database**, not just the code: triggers on `audit_logs` reject every
  `UPDATE`, `DELETE` and `TRUNCATE` (migration `20261019120000_audit_log_append_only`).
  A bug or a stray query cannot rewrite history. Deleting a patient who has audit history
  is blocked too.
- Dev/test tooling (seed refresh, check scripts) clears its own demo rows via
  `prisma/audit-purge.ts`, which unlocks deletes for one transaction only and refuses to
  run when `NODE_ENV=production`.
- Limit: the DB owner role can still drop the triggers. A production deployment should
  connect the app with a separate role that has no `UPDATE`/`DELETE`/`TRIGGER` rights on
  `audit_logs`.
- Records actor, action, subject patient, resource, IP, timestamp.
- Optional hardening: hash-chain each entry (store hash of previous) to make tampering detectable.

## 10. Secrets & config

- All secrets in `.env` (git-ignored). `.env.example` documents keys with **no real values**.
- Validate presence of required secrets at startup (`config/env.ts` with Zod) — fail fast if missing.
- Rotate any key that may have leaked.

## 11. Error handling & logging

- Global error middleware maps errors to safe JSON; stack traces never sent to clients.
- Server logs (Pino/Winston) exclude secrets, passwords, OTPs, and decrypted content.

---

## ✅ Pre-commit security checklist

- [ ] No hardcoded secrets / API keys / passwords (grep before commit).
- [ ] `.env` git-ignored; `.env.example` has placeholders only.
- [ ] All new routes: auth + rbac + Zod validation.
- [ ] Passwords hashed (bcrypt); OTPs hashed; nothing sensitive logged.
- [ ] Medical content & lab files AES-256 encrypted before store.
- [ ] Doctor record access checks an active AccessSession.
- [ ] Rate limiting on auth/OTP endpoints.
- [ ] Errors don't leak internals; generic auth failures.
- [ ] Audit written for login, view, create, grant, revoke.
- [ ] Data to Gemini de-identified.

---

## OTP_MODE (defense safety net)

`OTP_MODE=real` sends via BulkSMSBD/email. `OTP_MODE=demo` returns/prints the OTP
(no external send) so a live demo never fails on network/balance issues. **Security note:**
demo mode is for local demo only — never enable it in a real deployment.
