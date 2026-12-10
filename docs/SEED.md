# HealthNexus BD — Seed / Demo Data

> What `backend/prisma/seed.ts` creates (run `npm run db:seed` in `backend/`) so the app is
> demo-ready (login, browse, live consent flow, emergency access). Numbers/IDs are realistic for a believable defense. All demo users
> share one known password for convenience: **`Demo@1234`** (change before any real use).

## Accounts

### Admin (1)
| Name | Email | Level |
|------|-------|-------|
| System Admin | admin@healthnexus.bd | super |

### Doctors (6 BMDC-verified + 1 pending)
| Name | BMDC No. | Specialization | Email |
|------|----------|----------------|-------|
| Dr. Ayesha Karim | A-29871 | Cardiologist | ayesha.karim@hn.bd |
| Dr. Tanvir Ahmed | A-31245 | Internal Medicine | tanvir.ahmed@hn.bd |
| Dr. Nusrat Jahan | A-28110 | Endocrinologist | nusrat.jahan@hn.bd |
| Dr. Sabbir Hossain | A-33902 | Nephrologist | sabbir.hossain@hn.bd |
| Dr. Farhana Islam | A-30567 | Pediatrician | farhana.islam@hn.bd |
| Dr. Imran Kabir | A-27654 | General Physician | imran.kabir@hn.bd |
| Dr. Ritu Barua (**pending**) | A-40012 | Dermatologist | ritu.barua@hn.bd |

> Dr. Ritu Barua is `pending`, so the Admin "Verifications" queue has content to demo.
> Dr. Imran Kabir is marked **emergency department** (break-glass allowance 10 a day instead of 2).

### Diagnostic Labs (4 DGHS-approved + 1 pending)
| Center | License No. | Address | Email |
|--------|-------------|---------|-------|
| PathCare Diagnostics | DGHS-LAB-0099 | Dhanmondi, Dhaka | pathcare@hn.bd |
| Popular Diagnostic Center | DGHS-LAB-0142 | Shyamoli, Dhaka | popular@hn.bd |
| Ibn Sina Lab | DGHS-LAB-0210 | Mirpur, Dhaka | ibnsina@hn.bd |
| LabAid Diagnostics | DGHS-LAB-0301 | Chittagong | labaid@hn.bd |
| Medinova Diagnostics (**pending**) | DGHS-LAB-0410 | Malibagh, Dhaka | medinova@hn.bd |

### Free registry numbers (for a live registration demo)
These are in the mock BMDC/DGHS registries but no account uses them, so a new doctor
or lab can register on stage, wait as **pending**, and be approved by the admin. The
name comes from the registry, not the form. Each number works **once**; it is then
"already registered" (to reuse it, delete that account and set the registry entry's
`is_claimed` back to false).

| Role | Number | Name in registry |
|------|--------|------------------|
| Doctor | A-45101 | Dr. Shahana Parvin (Gynaecologist) |
| Doctor | A-45102 | Dr. Mahmudul Hasan (Orthopaedic Surgeon) |
| Doctor | A-45103 | Dr. Tasnim Chowdhury (Psychiatrist) |
| Lab | DGHS-LAB-0511 | Prottasha Diagnostics (Uttara, Dhaka) |
| Lab | DGHS-LAB-0512 | Sebaghor Pathology (Zindabazar, Sylhet) |
| Lab | DGHS-LAB-0513 | NorthStar Lab & Imaging (Shaheb Bazar, Rajshahi) |

To add them to a database without re-seeding accounts or clinical data:
`npm run db:seed:registry` (the full `npm run db:seed` adds them too). Both live in
`prisma/registry.ts`.

### Patients (8, with realistic clinical profiles)
| Name | UHID | Email | Blood | Allergies | Chronic |
|------|------|-------|-------|-----------|---------|
| Rahim Uddin (replaced by the project owner's own account when `SEED_OWNER_*` is set in `.env`) | BD-2026-01234 | rahim@hn.bd | B+ | Penicillin, Peanuts | Type 2 Diabetes, Hypertension |
| Karim Ahmed | BD-2026-01235 | karim@hn.bd | O+ | — | Asthma |
| Fatema Begum | BD-2026-01236 | fatema@hn.bd | A+ | Sulfa drugs | Hypothyroidism |
| Jamal Hossain | BD-2026-01237 | jamal@hn.bd | AB+ | — | CKD Stage 2 |
| Ayesha Siddika | BD-2026-01238 | ayesha.s@hn.bd | O- | Latex | — |
| Sohel Rana | BD-2026-01239 | sohel@hn.bd | B- | Aspirin | Hypertension |
| Nasrin Akter | BD-2026-01240 | nasrin@hn.bd | A- | — | Type 1 Diabetes |
| Mizanur Rahman | BD-2026-01241 | mizan@hn.bd | O+ | Penicillin | Dyslipidemia |

> UHID format: `BD-YYYY-XXXXX`. Every patient has a date of birth, gender, a verified phone and a
> 13-digit dummy NID, stored encrypted (with its keyed hash) exactly as the app stores it.

### Emergency nominees (verified)
| Patient | Nominee | Relation |
|---------|---------|----------|
| Karim Ahmed (BD-2026-01235) | Salma Ahmed | Wife |
| Jamal Hossain (BD-2026-01237) | Rafiq Hossain | Son |

> With these, the nominee path can be demoed on those two patients; the others have no nominee,
> so the doctor is offered break-glass.
>
> **SMS:** every seeded phone number is made up, so it is listed in
> `backend/src/config/demoNumbers.ts` and never gets a real SMS, even with `OTP_MODE=real`
> (the code is shown on screen instead, as in demo mode). The owner's real number (from
> `SEED_OWNER_*` in `.env`, never committed) and any account registered later get real SMS.
> A test keeps the list in step with the seed.

## Clinical data

Built by `backend/prisma/seed-clinical.ts`:

- **Medical records (12):** 1–2 per patient, created by various doctors. Each has a
  diagnosis and symptoms (JSON); the clinical note is **AES-256 encrypted** at seed time
  with the same util the app uses.
- **Prescriptions (12):** one per record — medications (name/dose/frequency/duration)
  and, on most, recommended tests (which the labs then see as prescribed tests).
- **Lab reports (6):** uploaded by the approved labs against prescribed tests;
  `fileRefEncrypted` points to a public sample PDF (no patient data), stored unencrypted.
  Real uploads are encrypted (see SECURITY.md §5); the file endpoints serve both kinds.
- **AI summaries (4):** a few records with a sample summary + interaction/allergy
  alerts (e.g. BD-2026-01234: "Chronic diabetic with suboptimal control. On dual oral
  hypoglycemics. Penicillin allergy on file." + a penicillin allergy alert) so the AI
  feature demos without a live call.
- **Audit logs (6):** sample grant/view/create/revoke entries so the audit screens
  aren't empty.
- **One active AccessSession:** Dr. Nusrat Jahan ↔ BD-2026-01234, valid for 30 minutes after
  seeding, so "My patients" and "Open records" demo immediately. (Dr. Ayesha Karim has no
  session with that patient, so she can demo the consent request.)

## Notes

- The seed is **idempotent**: accounts and nominees are upserted, and the demo patients' clinical
  data, codes, sessions and audit rows are cleared and rebuilt, so `npm run db:seed` can re-run.
  Audit rows are cleared through `prisma/audit-purge.ts`, which refuses to run in production.
- Record content and file refs are encrypted with the real AES util — proves encryption works.
- No faces, push devices or notifications are seeded.
- At the end it prints a short summary (counts, free registry numbers and the shared demo password).
