# HealthNexus BD — REST API

> All endpoints prefixed with `/api`. All responses use one envelope:
> `{ "success": boolean, "data": <payload|null>, "error": <message|null>, "meta": {...} }`
> Auth via `Authorization: Bearer <accessToken>`. All input validated with Zod.

Legend — 🔓 public · 🔒 auth required · roles in `[ ]`.

---

## Auth — `/api/auth`

| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| POST | `/register/phone` | 🔓 | Patient sign-up step 1: `{ phone }` → a 6-digit code by SMS. 409 if an account already uses the number. At most 1 code a minute and 5 an hour per number. `devOtp` only when no real SMS is sent (demo mode). |
| POST | `/register/phone/verify` | 🔓 | Step 2: `{ phone, code }` → `{ phoneToken, expiresInMinutes: 30 }`. 5 wrong guesses lock the code. |
| POST | `/register` | 🔓 | Register (role: patient/doctor/lab). Doctor/lab start `pending` until admin approval. Patient gets a UHID; needs the `phoneToken` from step 2 (single use; 400 `PHONE_NOT_VERIFIED` otherwise). |
| POST | `/phone/code` | 🔒 | An account made before phone verification asks for a code to its own number (409 if already verified). |
| POST | `/phone/verify` | 🔒 | `{ code }` → marks the number verified (`phoneVerifiedAt`). Audited. |
| POST | `/login` | 🔓 | Email/phone + password → access + refresh JWT. The admin console also sends `portal: "admin"`: a non-admin then gets the same 401 as a wrong password. |
| POST | `/refresh` | 🔓 | Refresh token → new access token. |
| POST | `/logout` | 🔒 | Invalidate refresh token. |
| GET | `/me` | 🔒 | Current user + role profile. |
| POST | `/forgot-password` | 🔓 | `{ identifier }`: an email (code by email) or a mobile number, any of `01…`, `+880…`, Bangla digits (code by SMS). Same answer whether or not the account exists. At most 1 code a minute and 5 an hour per account. |
| POST | `/reset-password` | 🔓 | `{ identifier, code, newPassword }`: verify the code + set the new password (signs out every session). |

**Register body (patient):** `{ fullName, phone, phoneToken, password, email?, nid?, dateOfBirth?, gender?, bloodGroup? }`. Email and NID are optional; the NID is stored encrypted.
**Register body (doctor):** `{ fullName, email, phone, password, bmdcNumber, specialization }`
**Register body (lab):** `{ centerName, email, phone, password, licenseNumber, address }`

---

## Consent Engine — `/api/consent` (the core feature)

| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| POST | `/request` | 🔒 [doctor] | Doctor requests access to a patient (by UHID). Creates session + **sends SMS OTP to patient's phone** (BulkSMSBD). `devOtp` is returned only when no real SMS went out (demo mode, or a seeded demo patient). `503 SMS_UNAVAILABLE` if the gateway refuses (e.g. no balance); the request is then withdrawn. |
| POST | `/verify` | 🔒 [doctor] | Doctor submits the OTP the patient shared → grants session. `{ sessionId, otp }` |
| POST | `/resend` | 🔒 [doctor] | Resend OTP (respects attempt/rate limits). |
| GET | `/sessions` | 🔒 [doctor] | Doctor's active sessions. |
| GET | `/pending` | 🔒 [patient] | Patient's pending/active consent requests (inbox). |
| POST | `/:id/approve` | 🔒 [patient] | Patient approves → triggers OTP send. |
| POST | `/:id/deny` | 🔒 [patient] | Patient denies the request. |
| POST | `/:id/revoke` | 🔒 [patient] | Patient revokes an active session early. |

> OTP is **entered on the doctor's screen** (patient shares the code). Attempts capped,
> expiry enforced, session auto-expires. Every grant/revoke is audited.

**Emergency access (v2)**, for a patient who cannot share the code. Never refused, always visible:

| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| POST | `/emergency/nominee` | 🔒 [doctor] | `{ uhid, reason }` (reason ≥ 20 chars, ≥ 3 words). Texts a code to the patient's **confirmed nominees**; the doctor enters it at `/verify` and gets a normal session (`kind: "nominee"`). `409 NO_NOMINEE` if none. |
| POST | `/emergency/break-glass` | 🔒 [doctor] | `{ uhid, reason }`. Opens a **30-minute, read-only** session at once (`kind: "emergency"`). Beyond the daily allowance (2; 10 for emergency-department doctors) the reason must be ≥ 60 chars (`400 DETAILED_REASON_REQUIRED`), then access opens and is flagged `overLimit`. The patient (with the reason) and nominees get an SMS; the patient also gets an in-app notice. |

> Break-glass is read-only: recording a visit, a prescription or an AI summary answers `403 EMERGENCY_READ_ONLY`
> unless a consent or nominee session is also open. Every use waits for an admin's review.

---

## Patient — `/api/patient` 🔒 [patient]

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/profile` | Own profile (UHID, allergies, chronic diseases, blood group). |
| PATCH | `/profile` | Update editable fields. |
| GET | `/nominees` | The patient's emergency nominees (at most 2). |
| POST | `/nominees` | `{ name, relation, phone }`: name a nominee; a code goes to **their** phone. Counts only once confirmed. |
| POST | `/nominees/:id/code` | Send the nominee a new code. |
| POST | `/nominees/:id/verify` | `{ code }`: confirm the nominee. |
| DELETE | `/nominees/:id` | Remove a nominee. |
| POST | `/emergency/:id/flag` | "This was not right": report an emergency session to the admin (once). |
| POST | `/profile/nid` | `{ nid }` (10–17 digits): add an NID to an account made without one. Set once (409 if already saved, or used by another account). Stored encrypted; audited. |
| GET | `/records` | Own medical records (paginated, decrypted). |
| GET | `/records/:id` | One record + prescription + AI summary. |
| GET | `/lab-reports` | Own lab reports. Each item has a `fileUrl` pointing to the endpoint below; no storage link is exposed. |
| GET | `/lab-reports/:id/file` | The report PDF, decrypted server-side (`application/pdf`, `Cache-Control: no-store`). 404 if not the patient's own report. |
| GET | `/audit` | Own audit log — who accessed data & when (paginated). |
| GET | `/notifications` | Inbox (FR-21): new lab reports and follow-up reminders, newest first, paginated. Returns `{ notifications, unreadCount }`. |
| POST | `/notifications/:id/read` | Mark one notification read. 404 if it isn't the patient's. |
| POST | `/notifications/read-all` | Mark all read. |

> **Notifications (FR-21).** Each is stored in-app and also sent by SMS (best-effort; a failed SMS never blocks the action). SMS text is deliberately generic — test names and diagnoses appear only inside the app.
> - **New lab report:** sent when a lab uploads a report.
> - **Follow-up reminder:** sent once per record, from 09:00 Bangladesh time on the day before `followUpDate`. The API runs this hourly; `npm run reminders` triggers it manually or from an external cron.

---

## Health Assistant — `/api/assistant` 🔒 [patient]

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/chat` | One AI turn. Body `{ consent: true, lang: 'en' \| 'bn', messages: [{ role: 'user' \| 'model', text }], attachment?: { kind: 'record' \| 'labReport', id } }` → `{ reply, emergency, model, attachment }`. |

- **Stateless.** The conversation lives in the browser and is sent whole, up to 16 turns or 16 000 characters, ending with the patient's turn. Nothing the patient types is stored.
- **De-identified.** Gemini receives age, sex, allergies and long-term conditions. With an attachment it also receives the visit or the lab-report text (read from the PDF). The name, UHID, NID, phone and email are removed first, including from free text.
- **Own data only.** Another patient's record or report returns 404 and is never read. Each attachment is audited as `view` with `ai_assistant:<record|lab_report>:<id>`, so it appears in the patient's own access log.
- **Safety.** The system prompt forbids diagnosing, prescribing and any change to a medicine or its dose. Emergency signs (English, Bangla, Banglish) set `emergency: true`. If the AI is down, emergencies still get the built-in 999 advice (`model: "safety-rule"`).
- **Errors.** `503 AI_UNAVAILABLE` when Gemini is busy or not configured. Each patient may send 20 messages per 10 minutes.

---

## Doctor — `/api/doctor` 🔒 [doctor, verified]

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/search?uhid=` or `?phone=` | Find a patient to request access. |
| GET | `/patients` | Patients with active sessions. |
| GET | `/patients/:id/records` | Read patient records **(requires active session)**. Audited as `view`. |
| GET | `/patients/:id/ai-overview` | UC-06: AI briefing on the whole history → `{ summary, alerts, model, visitCount, generatedAt }` **(requires active session)**. The AI sees only de-identified facts (no name, IDs or clinical notes). Cached while the history is unchanged; audited as `view` (`ai_overview`) at most once per 10 min. |
| POST | `/patients/:id/ask` | v2 "Ask the chart": `{ question }` (3–500 characters, Bangla or English) → `{ mode, found, answer, citations: [{ n, kind, sourceId, recordId, date, title, excerpt }] }` **(requires an active consent, nominee or emergency session: asking only reads)**. The answer comes from this patient's profile, visits, prescriptions and lab report text only, with `[n]` after every point; `kind` is `profile`, `visit`, `prescription` or `lab`. Sources are found by words (BM25) and meaning (Gemini embeddings, stored per record piece without text in `record_chunks`). Citation numbers the AI invents are removed, a line with no valid source is dropped, and an answer with no valid source becomes `found: false`; silence in the record is never answered "no". Without Gemini, `mode: "search"` returns the matching sources only. The AI sees de-identified text, the question included. Audited as `view` (`chart_question`) without the question text. Rate limit: 30 per 15 min per doctor. |
| GET | `/patients/:id/lab-reports` | The patient's lab reports, each with a `fileUrl` **(requires active session)**. Audited as `view`. |
| GET | `/patients/:id/lab-reports/:reportId/file` | Decrypted report PDF **(requires active session)**. Audited as `view`. 404 if the report belongs to a different patient. |
| POST | `/records` | Create a medical record (diagnosis, symptoms) → AES-256 encrypted. |
| POST | `/records/:id/prescription` | Add prescription (medications, recommended tests). Each medication may also carry the optional structure the prescription parser produced: `generic`, `schedule` (doses per time of day, e.g. `[1,0,1]`), `timing` (`before_food` / `after_food`), `asNeeded`. The patient sees these as a plain schedule ("Morning 1 · Night 1 · after food"). |
| POST | `/prescriptions/parse` | v2: `{ text }` (up to 15 lines of up to 300 characters) → `{ lines: [{ line, source, meds }] }`. Reads prescription lines written the usual way ("Napa 500 1+1+1 খাবার পরে ৫ দিন") into fields for the doctor to check. Each line goes to HealthNexus-Med (our fine-tuned model, when `RX_MODEL_URL` is set), then Gemini, then built-in rules; `source` says which answered. Each med is checked against the DGDA drug list: `verified` is true when the brand is listed and the generic is the list's own (a generic the list does not give is never returned). Saves nothing, reads no patient data, not audited. Rate limit: 60 per 15 min per IP. |
| POST | `/records/:id/ai-summary` | Generate AI clinical summary (Gemini), plus `sideEffects`: per prescribed medicine `{ drug, en, bn }` with `common`, `serious` and `advice` for the patient. Falls back to a built-in list when Gemini is unavailable. |

---

## Lab — `/api/lab` 🔒 [lab, approved]

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/search?uhid=` or `?phone=` | Find patient + their **prescribed tests** (not full history). |
| POST | `/reports` | Upload a report PDF for a prescribed test → AES-256 encrypted, linked to prescription. |
| GET | `/uploads` | Lab's own uploaded reports (paginated), each with a `fileUrl`. |
| GET | `/reports/:id/file` | Decrypted PDF of one of this lab's own uploads. Audited as `view`. 404 for another lab's report. |

---

## Admin — `/api/admin` 🔒 [admin]

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/dashboard` | Stats (counts, pending verifications, activity). |
| GET | `/doctors?status=pending` | Doctor verification queue. |
| POST | `/doctors/:id/approve` | Approve → mark BMDC-verified, status active. |
| POST | `/doctors/:id/reject` | Reject with reason. |
| GET | `/labs?status=pending` | Lab verification queue. |
| POST | `/labs/:id/approve` | Approve lab. |
| POST | `/labs/:id/reject` | Reject with reason. |
| GET | `/users` | All users (filter by role/status, paginated). |
| POST | `/users/:id/suspend` | Suspend / reactivate a user. |
| GET | `/audit` | System-wide audit log (paginated, filterable). |
| GET | `/emergency?status=pending\|reviewed\|all` | Break-glass review queue with warning signs: over the limit, reported by the patient, same patient again within 30 days, no visit recorded within a day, a night-time pattern. |
| POST | `/emergency/:id/review` | `{ outcome: "ok" \| "misuse", note? }`. Misuse needs a note, suspends the doctor (signed out at once) and ends that access. Reviewed once. |
| POST | `/doctors/:id/emergency-dept` | `{ enabled }`: mark a doctor as emergency department (higher daily allowance). |

---

## Utility

| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| GET | `/api/health` | 🔓 | Liveness/readiness check. |

---

## Conventions

- **Pagination:** `?page=1&limit=20` → `meta: { total, page, limit }`.
- **Errors:** never leak internals — `{ success:false, error:"Human-safe message" }` + proper HTTP status (400/401/403/404/409/429/500).
- **Error codes:** some errors also carry a stable `code`. Clients should branch on the code, never on the message text, which is for humans and may change. `code` is omitted when there is none.

  | `code` | Status | Meaning | Client should |
  |---|---|---|---|
  | `TOKEN_INVALID` | 401 | Access token missing, malformed or expired | Refresh once, then retry |
  | `SESSION_INVALID` | 401 | Session revoked (logout, password reset, suspension) or refresh token invalid | Sign out; ask the user to log in |
  | `ACCOUNT_SUSPENDED` | 403 | Suspended by an admin (login, refresh, any authenticated call) | Sign out and say why |
  | `ACCOUNT_PENDING` | 403 | Doctor/lab not yet verified | Show the "pending verification" screen |

- **Rate limits:**
  - `/auth/login`, `/auth/register` (with its phone steps), `/auth/phone/*`, `/auth/forgot-password` and `/patient/profile/nid` share the strict auth limit (20 per 15 min per IP), as do the consent endpoints.
  - `/auth/refresh` has its own limit (300 per 15 min per IP), so many users behind one clinic IP are never signed out together.
- **Audit-written actions:** login, record view, record create, consent grant/revoke.
