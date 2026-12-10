# HealthNexus BD — Environment Variables

> Every config value the backend needs. In `backend/`, copy `.env.example` → `.env` and fill real values.
> `.env` is git-ignored and never committed. `src/config/env.ts` validates these at startup and
> stops the server with a clear message if a required one is missing or malformed.

## Reference

| Variable | Purpose | Example / how to get |
|----------|---------|----------------------|
| `NODE_ENV` | Environment. **Unset means `production`**, so dev-only shortcuts stay off unless asked for | `development` / `production` (`test` is set by the test suite) |
| `PORT` | API port | `4000` |
| `DATABASE_URL` | PostgreSQL connection (must start with `postgresql://` or `postgres://`) | Neon dashboard → connection string (pooled) |
| `JWT_ACCESS_SECRET` | Sign access tokens (also keys the Health Assistant's answer signatures) | at least 16 chars; use 32+ random (`openssl rand -hex 32`) |
| `JWT_REFRESH_SECRET` | Sign refresh tokens | a different random value |
| `ACCESS_TOKEN_TTL` | Access token lifetime | `15m` |
| `REFRESH_TOKEN_TTL` | Refresh token lifetime | `7d` |
| `AES_SECRET_KEY` | AES-256-GCM key for record notes, NIDs, face descriptors and lab files; NID and chart-chunk hashes use keys derived from it | 64 hex chars — `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `GEMINI_API_KEY` | AI: clinical summaries, Health Assistant, Ask the chart, command bar | ai.google.dev → Get API key. Empty: AI features answer `503 AI_UNAVAILABLE` or use their fallbacks |
| `GEMINI_MODELS` | Optional: Gemini models to try in order, comma-separated (switch models without a code change when one is slow) | default `gemini-3.5-flash-lite,gemini-3.8-flash,gemini-4-hydrogen,gemini-flash-lite-latest` |
| `RX_MODEL_URL` | Optional: HealthNexus-Med server (Modal, `ml/serve/modal_app.py`) for the quick prescription entry. Unset or empty → Gemini, then rules | `https://<workspace>--healthnexus-med.us-east.modal.run` |
| `RX_MODEL_API_KEY` | Shared key the backend sends to that server; `modal deploy` copies it into the server | `openssl rand -hex 32` |
| `FIREBASE_SERVICE_ACCOUNT` | Optional: Firebase service-account key JSON (one line), for push notifications to the Android app. Empty: no push; the in-app inbox still works | Firebase console → Project settings → Service accounts → Generate new private key |
| `OTP_MODE` | `real` or `demo`. Governs **all** SMS: consent, registration, phone-confirmation, nominee and password-reset codes, and emergency-access notices. `demo` sends nothing (the code is shown on screen outside production). **Unset: `real` when `NODE_ENV=production`, else `demo`.** Seeded demo numbers (`src/config/demoNumbers.ts`) are never texted, even in `real` mode. | `real` in production; `demo` locally |
| `OTP_TTL_MINUTES` | OTP validity window | `5` |
| `OTP_MAX_ATTEMPTS` | Wrong-OTP lockout (consent codes) | `5` |
| `SESSION_TTL_MINUTES` | Consent, nominee and break-glass session lifetime | `30` |
| `SMS_API_KEY` | BulkSMSBD API key (required when `OTP_MODE=real`) | bulksmsbd.net dashboard |
| `SMS_SENDER_ID` | BulkSMSBD sender ID (required when `OTP_MODE=real`) | from BulkSMSBD (non-masking ok for capstone) |
| `SMS_API_URL` | BulkSMSBD endpoint (HTTPS, so the key is encrypted in transit) | `https://bulksmsbd.net/api/smsapi` |
| `SMS_DAILY_LIMIT` | Most real SMS sent per Dhaka day (cost guard), shared by every kind of SMS | `200` |
| `EMAIL_SCRIPT_URL` | Gmail relay web app URL (`…/exec`) for the forgot-password code. **Use this on Render**: the free plan blocks SMTP. Wins over Brevo and SMTP when set | deploy `backend/scripts/email-relay.gs` (steps in the file) |
| `EMAIL_SCRIPT_SECRET` | Shared secret; same value as the script's `RELAY_SECRET` property | any long random string |
| `BREVO_API_KEY` | Optional: Brevo HTTPS email API key, an alternative to the relay. Wins over SMTP | brevo.com → SMTP & API → API Keys |
| `EMAIL_USER` | Gmail address (SMTP, local dev) | project gmail |
| `EMAIL_APP_PASSWORD` | Gmail App Password | myaccount.google.com/apppasswords (needs 2FA on) |
| `EMAIL_FROM` | From name/address (with Brevo: a sender verified in Brevo) | `HealthNexus BD <you@gmail.com>` |
| | *With none of the three email options set, no email is sent; outside production the code is logged and returned so the flow can be tested.* | |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary account for lab report files (stored encrypted) | cloudinary.com → Dashboard |
| `CLOUDINARY_API_KEY` | Cloudinary API key | Dashboard → API Keys |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret | Dashboard → API Keys |
| `CORS_ORIGIN` | Allowed website origins, comma-separated. The Android app's origins (`https://localhost`, `capacitor://localhost`) are always added by the code | local: `http://localhost:5173,http://localhost:5174`; on Render: the public site and the admin console URLs |
| `TRUST_PROXY` | Proxies in front of the API, so rate limits see each visitor's IP. Unset: `1` on Render (detected from Render's own `RENDER` variable), else `0` | `0` locally, `1` on Render |
| `MAX_UPLOAD_MB` | Lab PDF size cap (keep in step with `MAX_REPORT_MB` in `frontend/src/lib/pdfFile.ts`) | `10` |
| `UPLOAD_DIR` | Accepted by the schema but not used by the current code: PDFs are held in memory and stored on Cloudinary | `./uploads` |
| `LOG_LEVEL` | Optional: Pino log level (`debug` in development, `info` otherwise) | `info`, `silent` |
| `SEED_OWNER_EMAIL` / `_PHONE` / `_NAME` | Seed only (read by `prisma/seed.ts`, not by the API): make the first demo patient your own account (real SMS). Kept out of git | your details |

## Frontend (`frontend/.env`)

| Variable | Purpose | Example |
|----------|---------|---------|
| `VITE_API_URL` | Backend base URL. **Required for a production build** (the build fails without it) | `http://localhost:4000/api` |
| `VITE_SITE_URL` | Optional: public site URL used for links between the two sites | default `http://localhost:5173` in dev, `https://healthnexus-bd.vercel.app` in builds |
| `VITE_ADMIN_URL` | Optional: admin console URL (old `/admin` links forward there) | default `http://localhost:5174` in dev, `https://healthnexus-bd-admin.vercel.app` in builds |
| `VITE_APP` | Optional: `android` forces app mode (set by the APK build) | `android` |

## Admin console (`admin/.env`)

| Variable | Purpose | Example |
|----------|---------|---------|
| `VITE_API_URL` | Backend base URL. Required for a production build | `http://localhost:4000/api` |

`VITE_SITE_URL` and `VITE_ADMIN_URL` work here too (the console uses the same `sites.ts`).

## Hosted secrets (not in any `.env`)

| Where | Name | Purpose |
|-------|------|---------|
| GitHub → Settings → Secrets → Actions | `GOOGLE_SERVICES_JSON` | Contents of the Firebase `google-services.json` for the Android app. Without it the APK is built without push. |
| Modal | `RX_MODEL_API_KEY` | Copied from the backend `.env` by `modal deploy` (see `ml/serve/`). |

> Anything in a Vite `VITE_*` var is exposed to the browser — never put secrets there.
> Keys (Gemini, SMS, email, Cloudinary, Firebase, JWT, AES) live **only** in the backend `.env`
> (locally) or the Render environment (production).
