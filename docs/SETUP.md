# HealthNexus BD — Setup & Run

> How to get the project running from zero. Prerequisites, install, migrate, seed, run.

## Prerequisites

- **Node.js** ≥ 20 (you have v22 ✅)
- **npm** (you have ✅)
- A **PostgreSQL** database — Neon or Supabase (cloud, free). No local install needed.
- Accounts/keys ready (see [ENV.md](./ENV.md)):
  - PostgreSQL `DATABASE_URL`
  - Gemini API key
  - BulkSMSBD API key + Sender ID (+ small balance)
  - Gmail relay (`backend/scripts/email-relay.gs`, since Render's free plan blocks SMTP), or Gmail + App Password locally

## 1. Get a database (Neon example)

1. Sign up at neon.tech → create a project.
2. Copy the **pooled** connection string → this is `DATABASE_URL`.

## 2. Backend

```bash
cd backend
cp ../docs/.env.example .env      # then fill real values
npm install

# generate secrets
node -e "console.log('AES', require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('JWT', require('crypto').randomBytes(32).toString('hex'))"

# database
npx prisma generate
npx prisma migrate dev --name init   # creates all tables
npm run seed                          # loads demo data (see SEED.md)

# run
npm run dev                           # API on http://localhost:4000
```

Verify: open `http://localhost:4000/api/health` → should return a green status.

## 3. Frontend

```bash
cd frontend
echo "VITE_API_URL=http://localhost:4000/api" > .env
npm install
npm run dev                           # app on http://localhost:5173
```

## 4. Log in with demo accounts

See [SEED.md](./SEED.md). Shared demo password: `Demo@1234`.
- Patient: `rahim@...`, or your own account if `SEED_OWNER_*` is set in `.env` (has records, allergies, an active consent session)
- Doctor: `ayesha.karim@hn.bd` (BMDC-verified)
- Lab: PathCare Diagnostics
- Admin: `admin@healthnexus.bd`

## 5. Demo the consent flow (real SMS)

1. Log in as **Doctor** → Find Patient → search `BD-2026-01234` → Request Access.
2. Patient's phone gets an **SMS OTP** (BulkSMSBD).
3. Enter the OTP on the doctor's screen → records open.
4. As **Patient**, open Audit Log → see the access recorded.

> If SMS/network fails during defense, set `OTP_MODE=demo` in backend `.env` and restart —
> the OTP is shown instead of sent, so the demo never blocks.

## 6. Useful scripts

| Command | What |
|---------|------|
| `npx prisma studio` | Visual DB browser (see encrypted rows) |
| `npm run seed` | Re-load demo data (idempotent) |
| `npx prisma migrate reset` | Wipe + re-migrate + re-seed (careful) |
| `npm run check:consent` | Live walk-through of the OTP consent flow against the real DB (cleans up after itself) |
| `npm run reminders` | Send any due follow-up reminders now. The API also does this hourly; on a host that sleeps idle apps, run it from an external cron. |

## 7. Tests

**Frontend** (from `frontend/`):
- `npm test` runs the Vitest + Testing Library suite in jsdom.
- It covers routing guards, the API client (refresh, session-ending codes, offline), both languages (key parity, no English leaking into Bangla), forms and the UI kit.

**Backend**, run these from `backend/`:

| Command | What |
|---------|------|
| `npm test` | Run the whole suite once |
| `npm run test:watch` | Re-run tests on file changes |
| `npm run test:coverage` | Run with a coverage report (`coverage/index.html`). Fails if coverage drops below the floor set in `vitest.config.ts`. |

- **No setup needed.** The suite starts its own throwaway PostgreSQL (`embedded-postgres`, UTF-8) on port `54329`. It applies every migration, runs the tests, and deletes the database afterwards. The first run downloads the Postgres binaries.
- **Never touches Neon or real services.** `tests/setup-env.ts` overrides every variable from `.env`. Cloudinary is replaced by an in-memory fake, and SMS, email and Gemini run in demo mode. `resetDb()` refuses to run against any non-local database.
- **Layout:**
  - `tests/unit/`: pure logic (crypto, OTP, AI rules, storage guards)
  - `tests/integration/`: real HTTP requests through the Express app (auth, consent/OTP, RBAC matrix, doctor, patient, lab reports, admin, audit-log immutability)
  - `tests/helpers/`: DB reset, user factories, fake storage

## 8. Deploy (automatic on push)

Push to `main` and both halves update themselves:

| Part | Host | What happens on a push to `main` |
|---|---|---|
| Backend | Render, service `healthnexus-bd-api` (root `backend`) | Rebuilds only when something under `backend/` changed. Build: `npm ci && npx prisma generate && npx prisma migrate deploy`, so new migrations reach the database before the new code starts. Start: `npm start`. |
| Frontend | Vercel, project `healthnexus-bd` (root `frontend`) | Rebuilds on every push to `main`; other branches get preview URLs. `VITE_API_URL` is set in the Vercel project. |
| Patient Android app | GitHub Actions → Releases `app-latest` | The app shows the live website, so installed apps update on every Vercel deploy; a new APK is only needed when the app shell itself changes (icon, permissions). |
| Prescription model | Modal, app `healthnexus-med` | Not tied to git: redeploy with `python -m modal deploy ml/serve/modal_app.py` only when the model or server changes. |

**Push notifications (Android app).** Firebase project with the Android app `bd.healthnexus.app`.
Two secrets, never committed:
- GitHub → Settings → Secrets → Actions → `GOOGLE_SERVICES_JSON`: the contents of
  `google-services.json`. Without it, the APK is built without push.
- Render → Environment → `FIREBASE_SERVICE_ACCOUNT`: the service-account key JSON. Without it,
  the backend sends no push. The inbox still works either way.

Check a deploy: Render → service → Events; Vercel → project → Deployments. If a Render build
fails (for example a migration error), the previous version stays live.

## Troubleshooting

- **Migrate fails** → check `DATABASE_URL` and `sslmode=require`.
- **AI errors** → check `GEMINI_API_KEY`; app should still save records (AI is non-blocking).
- **No SMS** → check BulkSMSBD balance/sender ID, or use `OTP_MODE=demo`.
- **CORS error** → set `CORS_ORIGIN` to the frontend URL.
