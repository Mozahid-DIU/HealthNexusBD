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

- **Passwords** hashed with **bcrypt**, cost 10 (OWASP's minimum; `utils/password.ts`). Hashes made at an older cost (v1 used 12) are re-hashed quietly at the next successful sign-in. Never stored or logged in plaintext; encryption is *not* used for passwords (one-way hashing only).
- **Sign-in**: a wrong email/phone or password gets the same `Invalid credentials` answer. The admin console sends `portal: "admin"`, and a non-admin gets that same answer there.
- **JWT**: short-lived **access token** (~15 min) + longer **refresh token** (~7 days). Both carry the user's `tokenVersion` (access: `{ sub, role, ver }`).
- **Instant revocation**: every authenticated request re-reads the user (one primary-key lookup). A token whose `ver` is older than the user's `tokenVersion` gets `401`, and a suspended account gets `403`. The role is taken from the database, not the token.
  - Suspend, reject (doctor/lab), a "misuse" emergency review, logout and password reset all bump `tokenVersion`, so the user is signed out on their **next request**, not when the token expires.
  - Reinstating a suspended user does not revive their old tokens; they must log in again.
- Secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`) live in `.env` (production: the Render environment), never in code. The schema requires at least 16 characters; use 32+ random.
- **Token storage (web client)**: the access and refresh tokens are kept in `localStorage` (Zustand `persist`, key `healthnexus-auth`) and sent as a Bearer header; no cookies are used. Every sign-in, sign-out or ended session clears the React Query cache, and sign-out also wipes the doctor's visit drafts from `sessionStorage`.
- Doctor/lab accounts stay `pending` and **cannot act** until admin approval.

## 3. Authorization (RBAC)

- `rbac` middleware enforces role per route (`requireRole('doctor')`).
- Doctors can read a patient's records **only with an active `AccessSession`** — checked in the service layer, not just the route.
- Break-glass sessions are **read-only**: writing a record, prescription or AI summary needs a consent or nominee session (`EMERGENCY_READ_ONLY`).
- **Before consent**, doctor and lab search return only name, gender, **age** (never the date of birth) and a masked phone (last 3 digits). The date of birth, allergies and conditions appear only with an active session; NID and phone are never shown to doctors.
- Labs can upload only against an existing **prescribed test**; they cannot read patient history.
- The admin console is a separate site (`admin/`) with stricter headers (`noindex`, no referrer, camera/microphone off); the public site does not bundle admin pages.
- Admin actions are restricted to `role=admin` and fully audited.

## 4. Consent & OTP

- Consent OTP is **6 digits** from a CSPRNG (`crypto.randomInt`), **hashed** (bcrypt, cost 8) before storage — never stored in plaintext (`OtpToken.codeHash`).
- **Expiry** enforced (`expiresAt`, e.g. 5 min) and **attempt limit** (`attempts`, e.g. 5) → lockout on exceed.
- OTP is single-use (`isUsed`), bound to the doctor who asked for it, and opens at most one `AccessSession`. A new request cancels the doctor's earlier unused code; at most one request a minute per doctor and patient.
- Access is **session-scoped**: `expiresAt` auto-expires; patient can `revoke` early.
- OTP delivery: **BulkSMSBD** to the patient's phone; the doctor enters the shared code. The patient also sees the request in the app and can deny it.
- Registration, phone-confirmation, nominee and password-reset codes follow the same pattern (hashed, expiring, attempt-limited; 1 a minute and 5 an hour per number or account). A registration code gives a single-use token, stored only as a SHA-256 hash.
- `SMS_DAILY_LIMIT` caps real SMS per Dhaka day, so a flood of requests cannot run up the bill.

### 4a. Emergency access (v2)

A patient who cannot share the code (unconscious, in surgery) must still be treatable, so emergency access is
**never refused**; instead nothing about it is hidden.

- **Nominee path:** the code goes to up to two people the patient named and who proved their phone with an SMS
  code. The doctor gets a normal 30-minute session. The patient is told by SMS.
- **Break-glass:** read-only for 30 minutes (writes answer `EMERGENCY_READ_ONLY`), a reason of at least 20
  characters is required, and beyond the daily allowance (2, or 10 for emergency-department doctors) a 60-character
  reason and an instant flag on the admin dashboard.
- **Visibility:** the patient (with the reason) and every confirmed nominee get an SMS at once. The break-glass
  notice to nominees says only that it happened, not the reason (the nominee-path code SMS does carry the doctor's
  reason, so the nominee can decide whether to pass the code on). Nominee codes are limited to 3 an hour for the
  same patient and 10 an hour per doctor; break-glass is never limited. The audit log records `emergency` entries (append-only). The patient can report an
  access as not right.
- **Review:** every break-glass waits for an admin, with warning signs computed for them. "Misuse" suspends the
  doctor and signs them out.

### 4b. Emergency face ID (v2)

- **Opt-in:** a patient turns it on in their profile. The browser turns one photo into a 128-number descriptor
  (face-api.js); **the photo never leaves the device**. The descriptor is stored AES-256-GCM encrypted
  (`patients.face_encrypted`) and is deleted when the patient turns it off.
- **Search:** only a verified doctor, 10 searches an hour. A UHID is returned only when one patient clearly
  matches (distance ≤ 0.5 and at least 0.06 closer than the next); otherwise 404. A match opens nothing by itself:
  the doctor still has to use the nominee or break-glass path.
- **Audited:** every search is logged as `emergency` (`face_search:found` with the patient, or `face_search:none`),
  so the patient and the admin see it.

## 5. Encryption

- **At rest:** medical record content (`content_encrypted`), lab file references (`file_ref_encrypted`) and face descriptors (`face_encrypted`) encrypted with **AES-256-GCM**.
  - The patient's **NID** (optional since v2) is AES-256-GCM encrypted too. Duplicates are found through `nid_hash`, an HMAC-SHA256 with a key derived from `AES_SECRET_KEY`, so the small space of NIDs cannot be brute-forced from a database dump. NIDs stored in plain text by v1 are encrypted at API startup (`encryptLegacyNids`). Rotating `AES_SECRET_KEY` therefore needs a re-encryption job that also recomputes every `nid_hash`, or duplicate checks stop matching.
  - Lab report **PDF bytes** are also AES-256-GCM encrypted *before* upload, so Cloudinary only ever holds ciphertext. A leaked storage URL is useless on its own.
  - Files are never handed out as links: the backend decrypts and streams them through authenticated endpoints (`/patient/lab-reports/:id/file`, `/lab/reports/:id/file`) with `Cache-Control: no-store`.
  - Ask the chart stores only embeddings and an HMAC of each record piece (`record_chunks`), never the text; the text is rebuilt from the encrypted source when a doctor asks.
  - Random 12-byte **IV per record**; GCM **auth tag** stored to detect tampering.
  - Key from `AES_SECRET_KEY` (32 bytes / 64 hex) in `.env` — **never** in the database, so a DB dump alone is unreadable.
  - Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
- **In transit:** HTTPS/TLS everywhere; Gemini, Modal, SMS, email relay/Brevo, Cloudinary and Firebase calls over TLS. The Gemini key travels in a header, never in the URL.
- Data sent to Gemini is **de-identified** (name, UHID, NID, phone and email removed, also from free text and the doctor's question) — only clinical text. The summary and overview prompts allow only facts written in the record (no invented history, lifestyle or negatives). The command bar sends only the words the user said, never record data.
- **Push notifications** name who did what, never a test name, result, diagnosis or emergency reason.

## 6. Input validation & injection

- **Zod** schema on every route (body/params/query) → fail fast with safe messages.
- **Prisma** parameterizes all queries → SQL injection prevented by design (no raw string concatenation).
- File uploads: one file, PDF MIME type, the first bytes must be `%PDF-`, size cap `MAX_UPLOAD_MB`. Held in memory only (never written to local disk), encrypted, then stored on Cloudinary under a generated name; the original filename is not used.

## 7. Transport & headers

- **Helmet** (defaults) on the API: CSP, HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options`, etc.;
  `x-powered-by` is off.
- The Vercel sites set their own headers (`vercel.json`): `X-Frame-Options: DENY`, `nosniff`, a
  `Permissions-Policy`. The admin console also sends `noindex`, `Referrer-Policy: no-referrer`, HSTS and
  turns camera and microphone off; the public site allows them for itself (face ID, voice).
- **CORS** locked to the origins in `CORS_ORIGIN` (public site and admin console) plus the Android app's
  `https://localhost` / `capacitor://localhost`.
- No cookies: tokens travel in the `Authorization` header (see §2).

## 8. Rate limiting & abuse

- `express-rate-limit` (`middleware/rateLimit.ts`; full list in [API.md](./API.md#conventions)):
  - 120 requests a minute per IP across the API.
  - Sign-in: 20 **failed** attempts per 15 min per IP; correct sign-ins are not counted, so a clinic on one
    network is never locked out.
  - Registration, phone codes, forgot/reset password, consent request/verify, NID, face enrol, nominees:
    20 per 15 min per IP; endpoints that send an SMS code also 10 per 15 min.
  - Patient search (doctor, lab): 60 per 15 min — enough for a counter, too few to walk through UHIDs.
  - Per account: Ask the chart, face search, Health Assistant, command bar.
- Generic auth errors ("Invalid credentials") — no user enumeration; forgot-password gives the same answer
  whether or not the account exists.
- OTP resend throttled (1 a minute, 5 an hour per number/account); lockout after repeated failures.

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
- Server logs (Pino) redact the `Authorization` header, cookies and password fields, and exclude OTPs (outside production only, demo SMS text is logged), decrypted content and what users type to the AI.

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
- [ ] Audit written for login, view, create, update, grant, revoke, emergency.
- [ ] Data to Gemini de-identified.

---

## OTP_MODE (defense safety net)

`OTP_MODE=real` sends SMS via BulkSMSBD. `OTP_MODE=demo` sends no SMS and shows the code on screen
so a live demo never fails on network/balance issues. (Email does not follow `OTP_MODE`: it is sent
whenever an email option is configured.)

- **Unset `OTP_MODE` means `real` in production**, so a forgotten setting fails closed.
- Even in demo mode, a production server shows a consent or nominee code on screen only for seeded
  demo numbers, never for a real patient; the server logs a warning at start when `OTP_MODE=demo` in production.
- Seeded demo numbers are never texted, even in `real` mode.

**Security note:** demo mode is for local demo only — never enable it in a real deployment.
