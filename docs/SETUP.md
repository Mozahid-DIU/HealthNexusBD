# HealthNexus BD — Setup & Run

> How to get the project running from zero. Prerequisites, install, migrate, seed, run.

## Prerequisites

- **Node.js 22** (the backend and admin `engines` field is `22.x`) and **npm**.
- A **PostgreSQL** database — Neon (cloud, free). No local install needed.
- Accounts/keys ready (see [ENV.md](./ENV.md)):
  - PostgreSQL `DATABASE_URL`
  - Cloudinary account (lab report uploads)
  - Gemini API key (AI features; optional for a first run)
  - BulkSMSBD API key + Sender ID (+ small balance), or run with `OTP_MODE=demo`
  - For password-reset email: the Gmail relay (`backend/scripts/email-relay.gs`, since Render's free plan blocks SMTP), or Gmail + App Password locally
- Optional: Python + a Modal account for the prescription model (see `ml/GUIDE.md`), and a
  Firebase project for push notifications.

## 1. Get a database (Neon example)

1. Sign up at neon.tech → create a project.
2. Copy the **pooled** connection string → this is `DATABASE_URL`.

## 2. Backend

```bash
cd backend
cp .env.example .env               # then fill real values
npm install

# generate secrets
node -e "console.log('AES', require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('JWT', require('crypto').randomBytes(32).toString('hex'))"

# database
npx prisma generate
npx prisma migrate deploy           # applies every migration in prisma/migrations
npm run db:seed                     # loads demo data (see SEED.md)

# run
npm run dev                         # API on http://localhost:4000
```

Verify: open `http://localhost:4000/api/health` → `{ "status": "ok", "database": "connected", … }`.

For local work set `CORS_ORIGIN=http://localhost:5173,http://localhost:5174` so both the public
site and the admin console can call the API.

## 3. Frontend (public site)

```bash
cd frontend
echo "VITE_API_URL=http://localhost:4000/api" > .env
npm install
npm run dev                         # site on http://localhost:5173
```

## 4. Admin console

The admin console is a separate site that reuses `frontend/src` and the frontend's packages,
so install the frontend first. See [admin/README.md](../admin/README.md).

```bash
cd admin
npm run setup                       # once: installs ../frontend packages and links them
cp .env.example .env                # VITE_API_URL=http://localhost:4000/api
npm run dev                         # console on http://localhost:5174
```

## 5. Log in with demo accounts

See [SEED.md](./SEED.md). Shared demo password: `Demo@1234`.
- Patient: `rahim@hn.bd` (UHID `BD-2026-01234`), or your own account if `SEED_OWNER_*` is set in `.env` (has records, allergies, an active consent session)
- Doctor: `ayesha.karim@hn.bd` (BMDC-verified)
- Lab: `pathcare@hn.bd` (PathCare Diagnostics)
- Admin: `admin@healthnexus.bd` — sign in on the admin console (`/admin/login`), not the public site

## 6. Demo the consent flow

1. Log in as **Doctor** (`ayesha.karim@hn.bd`) → Find Patient → search `BD-2026-01234` → Request Access.
2. The patient gets a 6-digit code by SMS (BulkSMSBD) — but only if that patient is your own
   number via `SEED_OWNER_*` and `OTP_MODE=real`. Seeded demo numbers are never texted; their
   code is shown on the doctor's screen instead.
3. Enter the code on the doctor's screen → records open.
4. As **Patient**, open Audit Log → see the access recorded.

> If SMS/network fails during defense, set `OTP_MODE=demo` in backend `.env` and restart —
> the code is shown instead of sent, so the demo never blocks. In production
> (`NODE_ENV=production`) a real patient's code is never shown on screen.

## 7. Useful scripts

From `backend/`:

| Command | What |
|---------|------|
| `npx prisma studio` | Visual DB browser (see encrypted rows) |
| `npm run db:seed` | Re-load demo data (idempotent) |
| `npm run db:seed:registry` | Add only the mock BMDC/DGHS registry entries |
| `npx prisma migrate reset` | Wipe + re-migrate + re-seed (careful) |
| `npm run check:consent` | Live walk-through of the OTP consent flow against the real DB (needs `OTP_MODE=demo`; cleans up after itself) |
| `npm run reminders` | Send any due follow-up reminders now. The API also does this hourly; on a host that sleeps idle apps, run it from an external cron. |
| `npm run typecheck` | TypeScript check (`npm run build` does the same; the server runs TypeScript directly with `tsx`) |

From `frontend/`: `npm run build` (site), `npm run build:app` (app-mode build used for the APK).
From `admin/`: `npm run build`.

## 8. Tests

**Frontend** (from `frontend/`):
- `npm test` runs the Vitest + Testing Library suite in jsdom (`src/**/*.test.{ts,tsx}`).
- It covers routing guards (public site and admin console routes), the API client (refresh, session-ending codes, offline), both languages (key parity, no English leaking into Bangla), forms, the UI kit, and the patient, doctor, lab, admin, command bar, face ID and push features.
- The admin console has no tests of its own; its pages are tested here.

**Backend**, run these from `backend/`:

| Command | What |
|---------|------|
| `npm test` | Run the whole suite once |
| `npm run test:watch` | Re-run tests on file changes |
| `npm run test:coverage` | Run with a coverage report (`coverage/index.html`). Fails below the floor in `vitest.config.ts` (90% lines, statements and functions; 75% branches). |

- **No setup needed.** The suite starts its own throwaway PostgreSQL (`embedded-postgres`, UTF-8) on port `54329`. It applies every migration, runs the tests, and deletes the database afterwards. The first run downloads the Postgres binaries.
- **Never touches Neon or real services.** `tests/setup-env.ts` sets the database URL, secrets and every external-service key explicitly, so nothing from `.env` leaks in. Cloudinary is replaced by an in-memory fake, SMS and email run in demo mode, Gemini and the prescription model are unset, and the push test stubs Firebase. `resetDb()` refuses to run against any non-local database.
- **Layout:**
  - `tests/unit/`: pure logic (crypto, OTP, env, SMS, email, AI rules, assistant safety, prescription parser and rules, chart search, command bar, reminders, storage guards)
  - `tests/integration/`: real HTTP requests through the Express app (auth, phone verification, consent/OTP, emergency access and its admin review, face ID, RBAC matrix, doctor, Ask the chart, prescription parser, patient, notifications, push, lab reports, assistant, command bar, admin, audit-log immutability, error codes, session revocation)
  - `tests/helpers/`: DB reset, user factories, fake storage

## 9. Deploy (automatic on push)

Push to `main` and every part updates itself:

| Part | Host | What happens on a push to `main` |
|---|---|---|
| Backend | Render, service `healthnexus-bd-api` (root `backend`) | Rebuilds only when something under `backend/` changed. Build: `npm ci && npx prisma generate && npx prisma migrate deploy`, so new migrations reach the database before the new code starts. Start: `npm start`. `CORS_ORIGIN` lists both production sites. |
| Public site | Vercel, project `healthnexus-bd` (root `frontend`) — https://healthnexus-bd.vercel.app | Rebuilds on every push to `main`; other branches get preview URLs. `VITE_API_URL` is set in the Vercel project. |
| Admin console | Vercel, project `healthnexus-bd-admin` (root `admin`) — https://healthnexus-bd-admin.vercel.app | Rebuilds on every push to `main`. `admin/vercel.json` installs `../frontend` packages and links them before the build. `VITE_API_URL` is set in the Vercel project. |
| Patient Android app | GitHub Actions (`.github/workflows/android-app.yml`) → Releases `app-latest` → `HealthNexusBD.apk` | Builds a new APK when `frontend/` or the workflow changes. The app shows the live website, so installed apps update on every Vercel deploy; a new APK is only needed when the app shell itself changes (icon, permissions, native plugins). |
| Prescription model | Modal, app `healthnexus-med` | Not tied to git: redeploy with `python -m modal deploy ml/serve/modal_app.py` only when the model or server changes. |

**Push notifications (Android app).** Firebase project with the Android app `bd.healthnexus.app`.
Two secrets, never committed:
- GitHub → Settings → Secrets → Actions → `GOOGLE_SERVICES_JSON`: the contents of
  `google-services.json`. Without it, the APK is built without push.
- Render → Environment → `FIREBASE_SERVICE_ACCOUNT`: the service-account key JSON. Without it,
  the backend sends no push. The inbox still works either way.

**Keep-alive.** `.github/workflows/keep-alive.yml` pings `/api/health` every 5 minutes, so the
free Render service does not sleep.

Check a deploy: Render → service → Events; Vercel → project → Deployments; GitHub → Actions.
If a Render build fails (for example a migration error), the previous version stays live.

## Troubleshooting

- **Migrate fails** → check `DATABASE_URL` and `sslmode=require`.
- **AI errors** → check `GEMINI_API_KEY`; records still save (AI is non-blocking).
- **No SMS** → check BulkSMSBD balance/sender ID and `SMS_DAILY_LIMIT`, or use `OTP_MODE=demo`.
- **No reset email on Render** → set `EMAIL_SCRIPT_URL` + `EMAIL_SCRIPT_SECRET` (SMTP is blocked there).
- **Lab upload fails** → check the `CLOUDINARY_*` variables.
- **CORS error** → add the site's origin to `CORS_ORIGIN` (comma-separated).
- **Admin console: "admin/node_modules is a real folder"** → delete it and run `npm run setup` again.
