# HealthNexus BD — REST API

> All endpoints prefixed with `/api`. All responses use one envelope:
> `{ "success": boolean, "data": <payload|null>, "error": <message|null>, "meta"?: {...}, "code"?: string }`
> Auth via `Authorization: Bearer <accessToken>`. All input validated with Zod.
> Routes live in `backend/src/modules/*/*.routes.ts`.

Legend — 🔓 public · 🔒 auth required · roles in `[ ]`.

---

## Auth — `/api/auth`

| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| POST | `/register/phone` | 🔓 | Patient sign-up step 1: `{ phone }` → a 6-digit code by SMS. 409 if an account already uses the number. At most 1 code a minute and 5 an hour per number. `devOtp` only when no real SMS is sent (demo mode). |
| POST | `/register/phone/verify` | 🔓 | Step 2: `{ phone, code }` → `{ phoneToken, expiresInMinutes: 30 }`. 5 wrong guesses lock the code. |
| POST | `/register` | 🔓 | Register (`role`: patient/doctor/lab). Doctor/lab start `pending` until admin approval; the BMDC/DGHS number must be in the registry and unclaimed. Patient gets a UHID; needs the `phoneToken` from step 2 (single use; 400 `PHONE_NOT_VERIFIED` otherwise). |
| POST | `/phone/code` | 🔒 | An account made before phone verification asks for a code to its own number (409 if already verified). |
| POST | `/phone/verify` | 🔒 | `{ code }` → marks the number verified (`phoneVerifiedAt`). Audited. |
| POST | `/login` | 🔓 | `{ identifier, password }` (email or phone) → access + refresh JWT. Audited as `login`. The admin console also sends `portal: "admin"`: a non-admin then gets the same 401 as a wrong password. |
| POST | `/refresh` | 🔓 | `{ refreshToken }` → new access token. |
| POST | `/logout` | 🔒 | Invalidate refresh token (bumps `tokenVersion`). |
| GET | `/me` | 🔒 | Current user + role profile. |
| POST | `/forgot-password` | 🔓 | `{ identifier }`: an email (code by email) or a mobile number, any of `01…`, `+880…`, Bangla digits (code by SMS). Same answer whether or not the account exists. At most 1 code a minute and 5 an hour per account. |
| POST | `/reset-password` | 🔓 | `{ identifier, code, newPassword }`: verify the code + set the new password (signs out every session). |

**Register body (patient):** `{ role: "patient", fullName, phone, phoneToken, password, email?, nid?, dateOfBirth?, gender?, bloodGroup? }`. Email and NID are optional; the NID is stored encrypted.
**Register body (doctor):** `{ role: "doctor", fullName, email, phone, password, bmdcNumber, specialization? }`
**Register body (lab):** `{ role: "lab", centerName, email, phone, password, licenseNumber, address? }`

Passwords are 8–72 characters. Phones are Bangladeshi mobiles (`01XXXXXXXXX`).

---

## Consent Engine — `/api/consent` (the core feature)

| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| POST | `/request` | 🔒 [doctor] | `{ uhid, reason? }`. Texts a 6-digit code to the patient's phone (BulkSMSBD) and puts a notice in the patient's inbox → `{ requestId, patient, reason, expiresAt, otpMode, smsSent }`. 409 if the doctor already has consent or nominee access; 429 if a code went to this patient in the last minute. A new request cancels the doctor's earlier unused code. `devOtp` is returned only when no real SMS went out and the patient is a seeded demo number or the server is not in production. `503 SMS_UNAVAILABLE` if the gateway refuses (e.g. no balance); the request is then withdrawn. |
| POST | `/verify` | 🔒 [doctor] | `{ requestId, code }`: the code the patient shared → opens a session for `SESSION_TTL_MINUTES` (default 30) → `{ sessionId, patient, grantedAt, expiresAt, kind }`. After `OTP_MAX_ATTEMPTS` wrong guesses (default 5) the code is spent (429). A code sent to a nominee opens `kind: "nominee"`. Ends any read-only emergency session the doctor had to this patient. |
| GET | `/sessions` | 🔒 [doctor] | Doctor's active sessions. |
| GET | `/requests` | 🔒 [patient] | `{ pendingRequests, activeSessions }`: codes still waiting, and sessions open now (with `kind` and `reason`). |
| POST | `/requests/:id/deny` | 🔒 [patient] | Cancel a pending request; its code stops working. Audited as `revoke`. |
| POST | `/sessions/:id/revoke` | 🔒 [patient] | Patient ends an active session early. Audited as `revoke`. |

> OTP is **entered on the doctor's screen** (patient shares the code). There is no separate resend
> endpoint: the doctor calls `/request` again. Attempts capped, expiry enforced (`OTP_TTL_MINUTES`,
> default 5), session auto-expires. Every grant/revoke is audited.

**Emergency access (v2)**, for a patient who cannot share the code. Never refused, always visible:

| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| POST | `/emergency/nominee` | 🔒 [doctor] | `{ uhid, reason }` (reason ≥ 20 chars, ≥ 3 words). Texts a code to the patient's **confirmed nominees**; the doctor enters it at `/verify` and gets a normal session (`kind: "nominee"`). `409 NO_NOMINEE` if none. At most 1 a minute per patient, 3 an hour for the same patient and 10 an hour per doctor. `503 SMS_UNAVAILABLE` if no nominee could be texted. Audited as `emergency`. |
| POST | `/emergency/face-search` | 🔒 [doctor] | `{ descriptor }` (128 numbers, computed in the browser; no photo is sent) → `{ uhid }` of the one enrolled patient who clearly matches (distance ≤ 0.5 and at least 0.06 closer than the next). 404 when no one clearly matches. 10 searches an hour per doctor; every search is audited as `emergency`. The doctor then uses the nominee or break-glass path. |
| POST | `/emergency/break-glass` | 🔒 [doctor] | `{ uhid, reason }`. Opens a **read-only** session at once (`kind: "emergency"`, `SESSION_TTL_MINUTES`, default 30). Beyond the daily allowance (2; 10 for emergency-department doctors) the reason must be ≥ 60 chars (`400 DETAILED_REASON_REQUIRED`), then access opens and is flagged `overLimit`. The patient (with the reason) and nominees get an SMS; the patient also gets an in-app notice. |

> Break-glass is read-only: recording a visit, a prescription or an AI summary answers `403 EMERGENCY_READ_ONLY`
> unless a consent or nominee session is also open. Every use waits for an admin's review.
> The emergency endpoints are not behind the strict auth limit, so an emergency is never slowed down.

---

## Patient — `/api/patient` 🔒 [patient]

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/profile` | Own profile (UHID, allergies, chronic diseases, blood group). |
| PATCH | `/profile` | Update editable fields. |
| POST | `/profile/nid` | `{ nid }` (10–17 digits): add an NID to an account made without one. Set once (409 if already saved, or used by another account). Stored encrypted; audited. |
| PUT | `/face` | `{ descriptor }` (128 numbers): turn on emergency face ID. Only the descriptor is stored, AES-256-GCM encrypted; never a photo. Audited. |
| DELETE | `/face` | Turn face ID off (the descriptor is deleted). Audited. |
| PUT | `/push-token` | `{ token, lang? }` (`bn` default, or `en`): the Android app registers its Firebase push token after sign-in. A token already registered moves to this patient. |
| DELETE | `/push-token` | `{ token }`: remove this patient's install (on sign-out). |
| GET | `/nominees` | The patient's emergency nominees (at most 2). |
| POST | `/nominees` | `{ name, relation, phone }`: name a nominee; a code goes to **their** phone. Counts only once confirmed. |
| POST | `/nominees/:id/code` | Send the nominee a new code. |
| POST | `/nominees/:id/verify` | `{ code }`: confirm the nominee. |
| DELETE | `/nominees/:id` | Remove a nominee. |
| POST | `/emergency/:id/flag` | "This was not right": report an emergency session to the admin (once). |
| GET | `/records` | Own medical records (paginated, decrypted). |
| GET | `/records/:id` | One record + prescription + AI summary. |
| GET | `/lab-reports` | Own lab reports. Each item has a `fileUrl` pointing to the endpoint below; no storage link is exposed. |
| GET | `/lab-reports/:id/file` | The report PDF, decrypted server-side (`application/pdf`, `Cache-Control: no-store`). 404 if not the patient's own report. |
| GET | `/audit` | Own audit log — who accessed data & when (paginated). |
| GET | `/notifications` | Inbox (FR-21), newest first, paginated. Returns `{ notifications, unreadCount }`. |
| POST | `/notifications/:id/read` | Mark one notification read. 404 if it isn't the patient's. |
| POST | `/notifications/read-all` | Mark all read. |

> **Notifications (FR-21).** Types: `lab_report`, `follow_up`, `consent_request`, `access_granted`, `new_record`,
> `emergency_access`. Each is stored in the in-app inbox and, when `FIREBASE_SERVICE_ACCOUNT` is set, also sent as a
> push notification to the patient's Android app (best-effort; a failure never blocks the action). The push text
> names who did what, never a test name, result, diagnosis or emergency reason. Inbox notifications are not sent
> by SMS; SMS carries one-time codes and the emergency-access notices.
> - **New lab report:** when a lab uploads a report.
> - **Follow-up reminder:** once per record, from 09:00 Bangladesh time on the day before `followUpDate`. The API runs this hourly; `npm run reminders` triggers it manually or from an external cron.

---

## Health Assistant — `/api/assistant` 🔒 [patient]

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/chat` | One AI turn. Body `{ consent: true, lang: 'en' \| 'bn', messages: [{ role: 'user' \| 'model', text, sig? }], attachment?: { kind: 'record' \| 'labReport', id } }` → `{ reply, sig, emergency, medicineCaution, model, attachment }`. |

- **Stateless.** The conversation lives in the browser and is sent whole, up to 16 turns or 16 000 characters, ending with the patient's turn. Nothing the patient types is stored.
- **Signed answers.** Each reply carries a `sig` (HMAC bound to the patient). A `model` turn sent back without a valid `sig` is rejected (400), so a client cannot put words in the assistant's mouth.
- **De-identified.** Gemini receives age, sex, allergies, long-term conditions and the medicines the patient's doctors prescribed in the last 90 days. With an attachment it also receives the visit or the lab-report text (read from the PDF). The name, UHID, NID, phone and email are removed first, including from free text.
- **Own data only.** Another patient's record or report returns 404 and is never read. Each attachment is audited as `view` with `ai_assistant:<record|lab_report>:<id>`, so it appears in the patient's own access log.
- **Safety.** The system prompt forbids diagnosing, prescribing and any change to a medicine or its dose. Emergency signs (English, Bangla, Banglish) set `emergency: true`. A reply that mentions doses or stopping a medicine sets `medicineCaution: true`. If the AI is down, emergencies still get the built-in 999 advice (`model: "safety-rule"`).
- **Errors.** `503 AI_UNAVAILABLE` when Gemini is busy or not configured. Each patient may send 20 messages per 10 minutes (an emergency is still answered over the limit).

---

## Command bar — `/api/command` 🔒 [patient, doctor]

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/` | `{ text, lang?, patientId?, history? }` (`text` 2–300 characters, Bangla or English, typed or spoken; `history` up to 6 earlier turns). Returns one of `{ kind: "go", to, reply, question? }`, `{ kind: "choose", reply, options: [{ label, detail, to }] }` or `{ kind: "say", reply }`. |

- Gemini picks **one action** from a fixed list on the server (`command.catalog.ts`); the server, not the model, builds every page address. No action changes data: consent and emergency steps still need the user's own tap.
- Only the words said are sent to the AI, never record data. A doctor's patient names are matched only among patients with an active session; a UHID or phone goes to Find patient.
- Health questions are handed on (`question`) to the Health Assistant (patients) or Ask the chart (doctors).
- If Gemini has not answered within 9 s, or is not configured, a familiar-words guess answers instead; `503 AI_UNAVAILABLE` only when that finds nothing. 30 requests per 10 minutes per account.

---

## Doctor — `/api/doctor` 🔒 [doctor, verified]

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/search?uhid=` or `?phone=` | Find a patient to request access → `{ patientId, uhid, fullName, gender, age, phone (masked), hasActiveConsent, consentExpiresAt, accessKind, hasNominee }`. Only the age, never the date of birth, before consent. Audited. Rate limit: 60 per 15 min per IP. |
| GET | `/patients` | Patients with active sessions. |
| GET | `/patients/:id` | Clinical profile (date of birth, gender, blood group, allergies, chronic diseases) **(requires active session)**. No NID or phone. Audited as `view` once per session. |
| GET | `/patients/:id/records` | Read patient records **(requires active session)**. Audited as `view`. |
| GET | `/patients/:id/ai-overview` | UC-06: AI briefing on the whole history → `{ summary, alerts, model, visitCount, generatedAt }` **(requires active session)**. The AI sees only de-identified facts (no name, IDs or clinical notes). Cached while the history is unchanged; audited as `view` (`ai_overview`) at most once per 10 min. |
| POST | `/patients/:id/ask` | v2 "Ask the chart": `{ question }` (3–500 characters, Bangla or English) → `{ mode, found, answer, citations: [{ n, kind, sourceId, recordId, date, title, excerpt }] }` **(requires an active consent, nominee or emergency session: asking only reads)**. The answer comes from this patient's profile, visits, prescriptions and lab report text only, with `[n]` after every point; `kind` is `profile`, `visit`, `prescription` or `lab`. Sources are found by words (BM25) and meaning (Gemini embeddings, stored per record piece without text in `record_chunks`). Citation numbers the AI invents are removed, a line with no valid source is dropped, and an answer with no valid source becomes `found: false`; silence in the record is never answered "no". Without Gemini, `mode: "search"` returns the matching sources only. The AI sees de-identified text, the question included. Audited as `view` (`chart_question`) without the question text. Rate limit: 30 per 15 min per doctor. |
| GET | `/patients/:id/lab-reports` | The patient's lab reports, each with a `fileUrl` **(requires active session)**. Audited as `view`. |
| GET | `/patients/:id/lab-reports/:reportId/file` | Decrypted report PDF **(requires active session)**. Audited as `view`. 404 if the report belongs to a different patient. |
| POST | `/records` | `{ patientId, diagnosis, content, symptoms?, followUpDate? }`: create a medical record → note AES-256 encrypted. Needs a consent or nominee session. |
| POST | `/records/:id/prescription` | Add prescription `{ medications, recommendedTests?, notes? }` (at least one medicine or test). Each medication is `{ name, dose, frequency, duration? }` and may also carry the optional structure the prescription parser produced: `generic`, `schedule` (doses per time of day, e.g. `[1,0,1]`), `timing` (`before_food` / `after_food`), `asNeeded`. The patient sees these as a plain schedule ("Morning 1 · Night 1 · after food"). |
| POST | `/prescriptions/parse` | v2: `{ text }` (up to 15 lines of up to 300 characters) → `{ lines: [{ line, source, meds }] }`. Reads prescription lines written the usual way ("Napa 500 1+1+1 খাবার পরে ৫ দিন") into fields for the doctor to check. Each line goes to HealthNexus-Med (our fine-tuned model, when `RX_MODEL_URL` is set), then Gemini, then built-in rules; `source` says which answered. Each med is checked against the DGDA drug list: `verified` is true when the brand is listed and the generic is the list's own (a generic the list does not give is never returned). Saves nothing, reads no patient data, not audited. Rate limit: 60 per 15 min per IP. |
| POST | `/records/:id/ai-summary` | Generate AI clinical summary (Gemini), plus `sideEffects`: per prescribed medicine `{ drug, en, bn }` with `common`, `serious` and `advice` for the patient. The prompt allows only facts written in the record (no invented history or negatives); alerts may reason about interactions and allergy conflicts between listed items. Falls back to a built-in list when Gemini is unavailable. |

---

## Lab — `/api/lab` 🔒 [lab, approved]

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/search?uhid=` or `?phone=` | Find patient + their **prescribed tests** (each `pending` or `uploaded`), not their history. Returns name, gender, age (never the date of birth) and masked phone. Audited. Rate limit: 60 per 15 min per IP. |
| POST | `/reports` | Multipart: `file` (PDF, up to `MAX_UPLOAD_MB`) + `uhid` + `testName`. Only for a prescribed test (`403 TEST_NOT_PRESCRIBED`); the bytes must start with `%PDF-` (`400 INVALID_FILE`). AES-256 encrypted, linked to the visit that ordered it. |
| GET | `/uploads` | Lab's own uploaded reports (paginated), each with a `fileUrl`. |
| GET | `/reports/:id/file` | Decrypted PDF of one of this lab's own uploads. Audited as `view`. 404 for another lab's report. |

---

## Admin — `/api/admin` 🔒 [admin]

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/dashboard` | Stats (counts, pending verifications, activity). |
| GET | `/trends?days=7\|30\|90` | Daily new patients, doctors, labs, records, lab reports and consents (Dhaka days), with totals for this period and the one before. Default 30. |
| GET | `/doctors?status=pending` | Doctor verification queue. |
| POST | `/doctors/:id/approve` | Approve → mark BMDC-verified, status active. |
| POST | `/doctors/:id/reject` | `{ reason }`: reject with reason. |
| GET | `/labs?status=pending` | Lab verification queue. |
| POST | `/labs/:id/approve` | Approve lab. |
| POST | `/labs/:id/reject` | `{ reason }`: reject with reason. |
| GET | `/users` | All users (filter by `role`/`status`, search `q`, paginated). |
| POST | `/users/:id/suspend` | `{ suspend: boolean }`: suspend / reactivate a user. |
| GET | `/audit` | System-wide audit log (paginated; filter by `action`, leave one out with `exclude`, search `q`). |
| GET | `/emergency?status=pending\|reviewed\|all` | Break-glass review queue with warning signs: over the limit, reported by the patient, same patient again within 30 days, no visit recorded within a day, a night-time pattern. |
| POST | `/emergency/:id/review` | `{ outcome: "ok" \| "misuse", note? }`. Misuse needs a note (≥ 10 chars), suspends the doctor (signed out at once) and ends that access. Reviewed once. |
| POST | `/doctors/:id/emergency-dept` | `{ enabled }`: mark a doctor as emergency department (higher daily allowance). |

---

## Utility

| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| GET | `/api/health` | 🔓 | Liveness + database check → `{ status, database, uptime, timestamp }`; 503 if the database is unreachable. |

---

## Conventions

- **Pagination:** `?page=1&limit=20` (limit ≤ 100) → `meta: { total, page, limit }`.
- **Errors:** never leak internals — `{ success:false, error:"Human-safe message" }` + proper HTTP status (400/401/403/404/409/429/500/503).
- **Error codes:** some errors also carry a stable `code` (`backend/src/utils/AppError.ts`). Clients should branch on the code, never on the message text, which is for humans and may change. `code` is omitted when there is none.

  | `code` | Status | Meaning | Client should |
  |---|---|---|---|
  | `TOKEN_INVALID` | 401 | Access token missing, malformed or expired | Refresh once, then retry |
  | `SESSION_INVALID` | 401 | Session revoked (logout, password reset, suspension) or refresh token invalid | Sign out; ask the user to log in |
  | `ACCOUNT_SUSPENDED` | 403 | Suspended by an admin (login, refresh, any authenticated call) | Sign out and say why |
  | `ACCOUNT_PENDING` | 403 | Doctor/lab not yet verified | Show the "pending verification" screen |
  | `CONSENT_REQUIRED` | 403 | The doctor has no live session for this patient | Leave the chart; ask for consent again |
  | `EMERGENCY_READ_ONLY` | 403 | Break-glass access cannot write | Ask for consent to record a visit |
  | `DETAILED_REASON_REQUIRED` | 400 | Break-glass beyond the daily allowance needs a longer reason | Ask for a reason of ≥ 60 characters |
  | `NO_NOMINEE` | 409 | No confirmed nominee | Offer break-glass |
  | `PHONE_NOT_VERIFIED` | 400 | Registration without a valid phone token | Verify the number again |
  | `OTP_LOCKED` | 429 | Too many wrong guesses at a phone-verification code; the code is spent | Request a new code |
  | `SMS_UNAVAILABLE` | 503 | SMS gateway refused or unreachable | Try again later |
  | `AI_UNAVAILABLE` | 503 | AI busy or not configured | Try again later |
  | `TEST_NOT_PRESCRIBED` | 403 | Lab upload for a test nobody prescribed | Check the test name |
  | `INVALID_FILE` / `FILE_TOO_LARGE` / `FILE_REQUIRED` | 400 | Upload not a PDF / over `MAX_UPLOAD_MB` / missing | Choose another file |
  | `NEEDS_VERIFICATION` | 409 | Reactivating a doctor/lab that was never verified | Use the verification queue |

- **Rate limits** (`backend/src/middleware/rateLimit.ts`; all per IP unless stated):
  - Whole API: 120 requests per minute.
  - `/auth/login`: 20 **failed** attempts per 15 min (successful sign-ins are not counted).
  - `/auth/register` (with its phone steps), `/auth/phone/*`, `/auth/forgot-password`, `/auth/reset-password`, `/consent/request`, `/consent/verify`, `/patient/profile/nid`, `PUT /patient/face` and the nominee `POST` endpoints: 20 per 15 min.
  - Endpoints that text a code (`/auth/register/phone`, `/auth/phone/code`, `POST /patient/nominees`, `/patient/nominees/:id/code`): also 10 per 15 min.
  - `/auth/refresh`: 300 per 15 min, so many users behind one clinic IP are never signed out together.
  - Doctor and lab search: 60 per 15 min. Prescription parser: 60 per 15 min.
  - Per account: Ask the chart 30 per 15 min, face search 10 per hour, Health Assistant 20 per 10 min, command bar 30 per 10 min.
- **Audit actions** (`audit_logs.action`): `login`, `view`, `create`, `update`, `grant`, `revoke`, `emergency`. Written for sign-in, record/profile/report views, record and report creation, consent requests, grants, denials and revokes, profile changes (NID, face ID, phone), emergency requests, face searches and break-glass, and admin decisions.
