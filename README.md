# HealthNexus BD

A unified patient health record for Bangladesh. Patients keep one health ID. A doctor can see a patient's records only after the patient shares a one-time code, and every view is logged. Labs upload reports against the tests a doctor ordered. AI explains records in plain Bangla or English and reads a doctor's shorthand prescriptions through our own model, HealthNexus-Med.

| | Link |
|---|---|
| Website (patients, doctors, labs) | https://healthnexus-bd.vercel.app |
| Admin console | https://healthnexus-bd-admin.vercel.app |
| Android app (APK) | https://github.com/Mozahid-DIU/HealthNexusBD/releases/download/app-latest/HealthNexusBD.apk |

## Folders

| Folder | What is in it |
|---|---|
| `backend/` | Express + TypeScript API with Prisma (PostgreSQL), deployed on Render |
| `frontend/` | React + Vite website, also packaged as the Android app with Capacitor |
| `admin/` | The admin console: its own small site that reuses `frontend/src` |
| `ml/` | HealthNexus-Med: training data, training, evaluation and the Modal server |
| `docs/` | Setup, API, architecture, security, SRS, database and UML documents |
| `docs/presentations/` | Defense slides |
| `docs/archive/` | The first project overview, from when the project was called MediChain BD |
| `diagrams/` | ER, use case, activity, sequence, deployment and Gantt diagrams |
| `design/` | The Figma Make export of the UI design, used as the starting layout |
| `video/` | The project promo video, built with Remotion |

## Start here

- Run it locally: [docs/SETUP.md](docs/SETUP.md)
- How it fits together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- API reference: [docs/API.md](docs/API.md)
- Demo accounts and data: [docs/SEED.md](docs/SEED.md)
- Security design: [docs/SECURITY.md](docs/SECURITY.md)
