-- v2 Phase 2: emergency access (nominees + break-glass) with admin review.

-- New enum values (only added here, used by later statements in other transactions).
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'emergency';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'emergency_access';

CREATE TYPE "AccessKind" AS ENUM ('consent', 'nominee', 'emergency');
CREATE TYPE "ReviewOutcome" AS ENUM ('ok', 'misuse');
CREATE TYPE "OtpRecipient" AS ENUM ('patient', 'nominee');

-- Emergency-department doctors get a higher daily break-glass allowance.
ALTER TABLE "doctors" ADD COLUMN "is_emergency_dept" BOOLEAN NOT NULL DEFAULT false;

-- How each access was opened, why, and the admin's review of emergency access.
-- Existing sessions were all opened with the patient's own code: kind = consent.
ALTER TABLE "access_sessions"
  ADD COLUMN "kind" "AccessKind" NOT NULL DEFAULT 'consent',
  ADD COLUMN "reason" TEXT,
  ADD COLUMN "over_limit" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "patient_flagged_at" TIMESTAMPTZ(6),
  ADD COLUMN "reviewed_at" TIMESTAMPTZ(6),
  ADD COLUMN "reviewed_by" UUID,
  ADD COLUMN "review_outcome" "ReviewOutcome",
  ADD COLUMN "review_note" TEXT;
CREATE INDEX "access_sessions_kind_reviewed_at_idx" ON "access_sessions"("kind", "reviewed_at");

-- Who an access code was texted to.
ALTER TABLE "otp_tokens" ADD COLUMN "sent_to" "OtpRecipient" NOT NULL DEFAULT 'patient';

-- People the patient trusts to consent for them in an emergency.
CREATE TABLE "nominees" (
    "id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nominees_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "nominees_patient_id_phone_key" ON "nominees"("patient_id", "phone");
ALTER TABLE "nominees" ADD CONSTRAINT "nominees_patient_id_fkey"
  FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
