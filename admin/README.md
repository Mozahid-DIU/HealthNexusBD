# HealthNexus BD — Admin console

The admin console is its own website, deployed separately from the public site. The patient, doctor and lab site never ships admin pages.

| | Public site | Admin console |
|---|---|---|
| Folder | `frontend/` | `admin/` |
| URL | https://healthnexus-bd.vercel.app | https://healthnexus-bd-admin.vercel.app |
| Vercel project | `healthnexus-bd` (root `frontend`) | `healthnexus-bd-admin` (root `admin`) |

## How it is built

- The admin pages, components, translations and API client live in `../frontend/src`. The admin console imports them through the `@/` alias, so the two sites never drift apart.
- `src/main.tsx` mounts only the admin routes (`frontend/src/app/adminRoutes.tsx`).
- The console has no node_modules of its own. `npm run setup` installs the frontend's packages and links `admin/node_modules` to them, so both sites use one copy of React.
- `vercel.json` adds stricter headers than the public site: no camera or microphone, no referrer, and `noindex`.

## Run locally

```bash
cd admin
npm run setup        # once: installs ../frontend packages and links them
cp .env.example .env # VITE_API_URL=http://localhost:4000/api
npm run dev          # http://localhost:5174
```

The backend must allow this origin: add `http://localhost:5174` to `CORS_ORIGIN`. On Render, `CORS_ORIGIN` lists both production sites.

Tests for the admin pages run with the frontend suite (`cd ../frontend && npm test`).
