# HealthNexus BD — Non-Functional Requirements (NFR)

> Each NFR with a concrete implementation action and a done-check.
> Security details live in [SECURITY.md](./SECURITY.md); this is the wider quality set.

## 1. Security
See [SECURITY.md](./SECURITY.md) for the full plan. Summary: bcrypt passwords, JWT + RBAC,
AES-256 at rest, TLS in transit, Zod validation, rate limiting, immutable audit log,
secrets in `.env`, read-only and reviewed emergency access.

## 2. Reliability & availability

| Requirement | Action | Done when |
|-------------|--------|-----------|
| No unhandled crashes | Global error middleware + try/catch on all async | Bad input returns JSON, server stays up |
| Consistent multi-step ops | Prisma `$transaction` for consent/OTP grant, break-glass (count + session + audit under a per-doctor lock), registration with registry claim, emergency review | Partial failure rolls back |
| External-service failure tolerance | Gemini, SMS, email, push and the prescription model wrapped with timeouts and fallbacks (model list, HealthNexus-Med → Gemini → rules, built-in side-effect list, familiar-words command guess, built-in 999 advice); notifications and push are best-effort | Record saves even if AI/SMS/push is down |
| Health monitoring | `GET /api/health` returns db + uptime status; a GitHub Actions job pings it every 5 minutes | Endpoint returns 200 (503 if the DB is down) |
| Server logging | Pino with levels; secrets redacted | Errors traceable in logs |
| Safe deploys | Render runs `prisma migrate deploy` in the build; a failed build keeps the previous version live | Bad migration never reaches users |

## 3. Performance & load handling

| Requirement | Action | Done when |
|-------------|--------|-----------|
| Fast queries | DB indexes (already in schema: patientId, doctorId+status, patientId+createdAt) | Key lookups use indexes |
| Bounded responses | Pagination (`page`,`limit`) on all list endpoints | No unbounded list query |
| Connection efficiency | Prisma connection pooling (default); pooled URL on Neon | No pool exhaustion under load |
| Non-blocking AI | Record create never calls Gemini; summaries are a separate request; each Gemini model has a 12 s limit, the prescription model 10 s, the command bar 9 s | Record create not blocked by AI |
| Payload limits | JSON body limit 1 MB (`express.json`); PDF upload cap `MAX_UPLOAD_MB` | Oversized PDF rejected with `400 FILE_TOO_LARGE` |
| Frontend perf | Lazy-loaded routes (a role's other pages preload while idle), pdf.js and face models load only when used, API preconnect, the admin console a separate bundle | Core Web Vitals in range |
| Fast sign-in | bcrypt cost 10 (was 12: over 2 s per sign-in on the server's small CPU) | Sign-in under a second on the server |

## 4. Scalability

| Requirement | Action |
|-------------|--------|
| Horizontal scale | Stateless API (JWT, no server session) → run N instances behind a load balancer. Today's limits: rate-limit counters, the daily SMS counter and the reminder timer live in each process's memory, so several instances would need a shared store (e.g. Redis) and one reminder runner |
| DB growth | Indexed + paginated; archive strategy for audit logs later |
| Stateless files | Lab PDFs held in memory, then stored encrypted on Cloudinary; nothing on local disk |

## 5. Maintainability

| Requirement | Action |
|-------------|--------|
| Clean structure | Module → routes/controller/service/schema; small single-purpose files (largest services ~300–420 lines) |
| Consistency | Shared response envelope, shared error class, shared validators |
| Type safety | TypeScript strict; Zod-inferred types |
| Tests | Vitest: backend unit + integration on a throwaway Postgres with a coverage floor; frontend Testing Library suite (see [SETUP.md](./SETUP.md#8-tests)) |
| Docs | This `docs/` set kept in sync with code |

## 6. Usability & accessibility

| Requirement | Action |
|-------------|--------|
| Responsive | Mobile + desktop layouts (from Figma); no horizontal scroll; 44 px tap targets in the app |
| Bilingual | English and Bangla throughout (i18n key parity tested); 12-hour times |
| Mobile access | Patient Android app (Capacitor, loads the live site; installable website as well); lab PDFs drawn with pdf.js on phones and in the app |
| Hands-free | Voice or text command bar in Bangla or English |
| Accessible | Semantic HTML, ARIA labels, keyboard nav, focus states, contrast ≥ WCAG AA |
| Clear feedback | Loading, success, and user-friendly error states on every action |
| Low-tech friendly | Simple flows, SMS-based OTP works on basic phones |

## 7. Portability & config

| Requirement | Action |
|-------------|--------|
| Environment-driven | All config via `.env` (see [ENV.md](./ENV.md)); nothing hardcoded |
| Reproducible setup | `npm install` → `prisma migrate` → `seed` → `dev` (see [SETUP.md](./SETUP.md)) |
| Deploy-ready | Public site and admin console (Vercel), backend (Render), DB (Neon), prescription model (Modal), APK (GitHub Releases); see [SETUP.md](./SETUP.md#9-deploy-automatic-on-push) |

## 8. Compliance & privacy (scope-appropriate)

| Requirement | Action |
|-------------|--------|
| Data minimization | De-identify data sent to Gemini; age only (no date of birth) before consent; face ID stores a descriptor, never a photo; Health Assistant chats are not stored |
| Consent-first access | No doctor read without an active session; break-glass is read-only, notified and admin-reviewed |
| Transparency | Patient-visible audit log |
| Retention | Encrypted at rest; deletion cascades where appropriate |

> Note: full enterprise HIPAA certification is **out of scope** (stated in SRS). The system
> follows HIPAA-style technical safeguards (encryption, access control, audit) as a model.

---

## Verification matrix (how to prove each at defense)

| NFR | Demo/evidence |
|-----|---------------|
| Security | Show encrypted DB row (unreadable) + audit log |
| Reliability | Kill AI key → record still saves; `/health` green |
| Emergency | Break-glass → patient SMS + inbox notice; admin review queue |
| Performance | Paginated list; index in schema |
| Scalability | Explain stateless JWT design |
| Accessibility | Keyboard-navigate a form; contrast check |
| Consent | Live OTP flow (real SMS) with fallback demo mode |
