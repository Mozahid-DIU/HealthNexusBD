-- v2 Phase 1: register with a verified phone; email and NID become optional.

-- Email is optional for patients (still unique when given: NULLs never collide).
ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;

-- When the person proved they own their phone number. Existing accounts start unverified.
ALTER TABLE "users" ADD COLUMN "phone_verified_at" TIMESTAMPTZ(6);

-- NID is optional and stored encrypted. Ciphertext is different every time, so the
-- duplicate check moves to a keyed hash. Existing plain-text values are encrypted by
-- the API at startup (src/utils/nid.ts, encryptLegacyNids).
DROP INDEX "patients_nid_key";
ALTER TABLE "patients" ALTER COLUMN "nid" DROP NOT NULL;
ALTER TABLE "patients" ADD COLUMN "nid_hash" TEXT;
CREATE UNIQUE INDEX "patients_nid_hash_key" ON "patients"("nid_hash");

-- One-time SMS codes that prove a phone number belongs to the person.
CREATE TABLE "phone_verifications" (
    "id" UUID NOT NULL,
    "phone" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "verified_at" TIMESTAMPTZ(6),
    "token_hash" TEXT,
    "used_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "phone_verifications_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "phone_verifications_token_hash_key" ON "phone_verifications"("token_hash");
CREATE INDEX "phone_verifications_phone_created_at_idx" ON "phone_verifications"("phone", "created_at");
