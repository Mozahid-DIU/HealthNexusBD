# HealthNexus BD — Architecture

> System design and folder structure. Pairs with
> [SRS](../HealthNexus-BD-SRS.md), [Database](../HealthNexus-BD-Database.md),
> [UML](../HealthNexus-BD-UML.md), and the Prisma schema. The schema the app uses is
> `backend/prisma/schema.prisma`; the copy at the repository root (`prisma/schema.prisma`) is
> the older v1 design and is not kept in step.

## 1. Stack

| Layer | Technology |
|-------|------------|
| Public site | React 19 + Vite + TypeScript + Tailwind CSS v4, React Router, TanStack Query, Zustand, i18next (English/Bangla) — `frontend/` |
| Admin console | Separate Vite site in `admin/` that mounts only the admin routes from `frontend/src` (shared through the `@/` alias) |
| Patient Android app | Capacitor 9 shell around the live public site (`frontend/capacitor.config.ts`); APK built in GitHub Actions |
| Backend | Node.js 22 + Express + TypeScript (run with `tsx`) |
| ORM / DB | Prisma + PostgreSQL (Neon) |
| Auth | JWT (access + refresh) with a per-user `tokenVersion`, bcrypt password hashing (cost 10) |
| Encryption | AES-256-GCM for record notes, NIDs, face descriptors and lab files at rest |
| AI | Google Gemini API (`services/gemini.ts`: summaries, Health Assistant, Ask the chart, command bar, embeddings) |
| Prescription model | HealthNexus-Med (fine-tuned Qwen3 1.7B, 4-bit GGUF) on Modal (`ml/serve/modal_app.py`), with Gemini and built-in rules as fallbacks |
| SMS | BulkSMSBD (consent, registration, nominee and password-reset codes; emergency-access notices) |
| Email | Password-reset codes via a Google Apps Script relay (`backend/scripts/email-relay.gs`), or Brevo's HTTPS API, or Gmail SMTP (local) |
| Push | Firebase Cloud Messaging HTTP v1 (`services/push.ts`) to the Android app |
| File storage | Cloudinary, raw files; lab PDFs are encrypted before upload |
| Validation | Zod at every API boundary |

## 2. High-level flow

```
Public site (Vercel) ─┐
Admin console (Vercel)├──HTTPS/JWT──►  Express API (Render)  ──Prisma──►  PostgreSQL (Neon)
Android app (WebView) ┘                     │
                                            ├─► AES-256-GCM util  (records, NIDs, faces, lab files)
                                            ├─► Cloudinary        (encrypted lab PDFs)
                                            ├─► Gemini API        (summaries, assistant, chart Q&A, command bar)
                                            ├─► Modal             (HealthNexus-Med prescription parser)
                                            ├─► BulkSMSBD         (one-time codes, emergency notices)
                                            ├─► Apps Script relay / Brevo / SMTP  (password-reset email)
                                            ├─► Firebase FCM      (push to the Android app)
                                            └─► Audit logger      (append-only, enforced by DB triggers)
```

CORS allows the origins listed in `CORS_ORIGIN` (comma-separated; in production the public
site and the admin console) plus the Android app's own origins (`https://localhost`,
`capacitor://localhost`), which `app.ts` adds itself.

## 3. Backend folder structure

```
backend/
├── prisma/
│   ├── schema.prisma          # the database schema
│   ├── migrations/            # applied in order by `prisma migrate deploy`
│   ├── seed.ts                # demo data (see SEED.md)
│   ├── seed-clinical.ts       # demo records, prescriptions, lab reports, audit rows
│   ├── registry.ts            # mock BMDC / DGHS registries
│   ├── seed-registry.ts       # registry entries only (npm run db:seed:registry)
│   └── audit-purge.ts         # dev-only: clear demo audit rows (refuses in production)
├── scripts/
│   ├── check-consent.ts       # live walk-through of the consent flow
│   ├── send-reminders.ts      # run due follow-up reminders once
│   └── email-relay.gs         # Google Apps Script email relay (deployed in Google, not here)
├── src/
│   ├── config/
│   │   ├── env.ts             # typed, validated env (Zod)
│   │   ├── prisma.ts          # PrismaClient singleton
│   │   └── demoNumbers.ts     # seeded phone numbers that never get a real SMS
│   ├── middleware/
│   │   ├── auth.ts            # verify JWT + tokenVersion, attach req.user
│   │   ├── rbac.ts            # requireRole('doctor'), etc.
│   │   ├── rateLimit.ts       # global, login, auth/OTP, SMS, search, AI limiters
│   │   ├── upload.ts          # multer: one PDF in memory, MAX_UPLOAD_MB
│   │   ├── error.ts           # global error handler
│   │   └── validate.ts        # Zod schema runner
│   ├── modules/
│   │   ├── auth/              # phone-verified registration, login, refresh, forgot/reset password
│   │   ├── patient/           # profile, NID, records, lab reports, audit, notifications, nominees
│   │   ├── doctor/            # search, chart, records, prescriptions, parser, AI overview, chart/ (Ask the chart)
│   │   ├── lab/               # search, prescribed tests, upload report
│   │   ├── consent/           # OTP request/verify, sessions, deny/revoke, emergency (nominee, break-glass)
│   │   ├── face/              # emergency face ID: enrol/remove, doctor face search
│   │   ├── push/              # Android push-token register/remove
│   │   ├── command/           # natural-language command bar
│   │   ├── assistant/         # patient Health Assistant (Gemini chat)
│   │   ├── admin/             # verify doctors/labs, users, audit, trends, emergency review
│   │   └── health/            # GET /api/health
│   │       # most modules: *.routes.ts, *.controller.ts, *.service.ts, *.schema.ts
│   ├── services/
│   │   ├── gemini.ts          # the one Gemini client (model list, timeouts, embeddings)
│   │   ├── ai.ts              # clinical summary + de-identification
│   │   ├── sideEffects.ts     # medicine side effects (AI, with a built-in fallback)
│   │   ├── rx/                # prescription parser: HealthNexus-Med → Gemini → rules, DGDA drug list
│   │   ├── sms.ts             # BulkSMSBD client (+ OTP_MODE demo, daily SMS cap)
│   │   ├── email.ts           # relay / Brevo / SMTP / demo
│   │   ├── push.ts            # Firebase Cloud Messaging
│   │   ├── notifications.ts   # in-app inbox (+ push), follow-up reminders
│   │   ├── storage.ts         # Cloudinary raw upload/download
│   │   └── reportFiles.ts     # encrypt → store, fetch → decrypt lab PDFs
│   ├── jobs/
│   │   └── reminderScheduler.ts  # hourly follow-up reminders inside the API process
│   ├── utils/
│   │   ├── crypto.ts          # AES-256-GCM encrypt/decrypt (text and buffers)
│   │   ├── nid.ts             # NID encryption + keyed hash, legacy NID migration
│   │   ├── jwt.ts             # sign/verify tokens
│   │   ├── password.ts        # bcrypt (cost 10, rehash of older hashes)
│   │   ├── otp.ts             # generate, hash, verify OTP
│   │   ├── uhid.ts            # UHID generator (BD-YYYY-XXXXX)
│   │   ├── audit.ts           # writeAudit(...), search audit
│   │   ├── age.ts, identifier.ts, pagination.ts, testName.ts, …
│   │   └── logger.ts          # Pino (secrets redacted)
│   ├── app.ts                 # express app + middleware wiring
│   └── server.ts              # start, legacy-NID encryption, reminder scheduler, shutdown
├── tests/                     # Vitest: unit/, integration/, helpers/ (see SETUP.md)
├── .env                       # secrets (never commit)
├── .env.example               # template (see ENV.md)
└── package.json
```

## 4. Frontend and admin structure

```
frontend/
├── src/
│   ├── app/                   # routers (routes.tsx = public site, adminRoutes.tsx = admin console), guards
│   ├── features/              # one folder per area: landing, auth, patient, doctor, lab, admin,
│   │                          #   clinical, command (voice/text bar), face (face ID), push, app, account
│   ├── components/            # UI kit, layout, file viewers (PdfPages: pdf.js on phones and in the app)
│   ├── lib/                   # API client, sites.ts (site/admin URLs), platform.ts (app mode), formatting
│   ├── stores/                # Zustand auth store (persisted in localStorage)
│   └── i18n/                  # English and Bangla strings
├── capacitor.config.ts        # Android app: appId bd.healthnexus.app, loads the live site
└── vercel.json                # SPA rewrite + security headers
admin/
├── src/main.tsx               # mounts only frontend/src/app/adminRoutes.tsx
├── vite.config.ts             # `@/` → ../frontend/src; dev server on port 5174
├── scripts/link-deps.mjs      # links admin/node_modules to ../frontend/node_modules
└── vercel.json                # stricter headers: noindex, no camera/microphone, no referrer
```

- The public site does not bundle admin pages. An old `/admin/...` link on it forwards to the
  same page on the admin console (`frontend/src/lib/sites.ts`).
- In the Android app (or with `VITE_APP=android`) the site runs in app mode: no landing page,
  a tile home for patients, push registration and the native speech recogniser.
- Times are shown in 12-hour format (Bangla: সকাল/রাত).
- A doctor's unsaved visit drafts are kept in `sessionStorage` (this tab only) and wiped on
  every sign-out or ended session.

## 5. Request lifecycle (every protected route)

```
1. apiLimiter        → 120 requests/min per IP across /api
2. authenticate      → verify JWT, re-read the user, check tokenVersion and status
3. requireRole       → check role is allowed
4. route limiter     → stricter limit where needed (auth/OTP, SMS, search, AI)
5. validate (Zod)    → validate body/params/query
6. controller        → thin: parse req, call service
7. service           → business logic + Prisma + services/utils; consent check; audit write
8. error middleware  → catch, map to safe JSON response
```

Public routes (register, login, refresh, forgot/reset password, health) skip steps 2–3.

## 6. Layering rule (keep it clean)

- **Routes** → wiring only.
- **Controllers** → HTTP in/out only, no business logic.
- **Services** → all business logic, DB, encryption, external calls.
- **Utils** → pure, reusable helpers.
- Files stay small with one responsibility each; the largest service files are about 300–420 lines.

## 7. Consent flow (the core mechanism)

```
Doctor: POST /consent/request  { uhid, reason? }
   → hash + store OtpToken (bound to this doctor and patient, expires in OTP_TTL_MINUTES),
     SMS the 6-digit code to the patient's phone (BulkSMSBD), in-app notice to the patient
Patient shares the code with the doctor (or denies: POST /consent/requests/:id/deny)
Doctor: POST /consent/verify  { requestId, code }
   → check hash + expiry + attempts (OTP_MAX_ATTEMPTS), create AccessSession
     (status=active, kind=consent, expires in SESSION_TTL_MINUTES), mark the code used,
     write audit(grant) → doctor can now read and write records
Auto-expire: expiresAt passes → status=expired (flipped lazily on the next read)
Patient: POST /consent/sessions/:id/revoke  → status=revoked, audit(revoke)
```

**Emergency (v2).** When the patient cannot share the code:
- **Nominee:** `POST /consent/emergency/nominee` texts the code to the patient's confirmed
  nominees; the doctor verifies it as above and gets `kind=nominee`.
- **Break-glass:** `POST /consent/emergency/break-glass` opens a read-only `kind=emergency`
  session at once; the patient and nominees are texted; an admin reviews every use.
- **Face ID:** `POST /consent/emergency/face-search` finds the UHID of an enrolled patient
  from a face descriptor computed in the browser; the doctor then uses one of the two paths above.

## 8. Deployment

| Piece | Host |
|-------|------|
| Public site | Vercel, project `healthnexus-bd` (root `frontend`) — https://healthnexus-bd.vercel.app |
| Admin console | Vercel, project `healthnexus-bd-admin` (root `admin`) — https://healthnexus-bd-admin.vercel.app |
| Backend | Render, service `healthnexus-bd-api` (root `backend`) |
| Patient Android app | GitHub Actions (`.github/workflows/android-app.yml`) → GitHub Releases `app-latest` |
| Prescription model | Modal, app `healthnexus-med` |
| Database | Neon (PostgreSQL) |
| Files | Cloudinary (ciphertext only) |

A second workflow (`.github/workflows/keep-alive.yml`) pings `/api/health` every 5 minutes so
the free Render service does not sleep. Deploy steps are in [SETUP.md](./SETUP.md#9-deploy-automatic-on-push).
