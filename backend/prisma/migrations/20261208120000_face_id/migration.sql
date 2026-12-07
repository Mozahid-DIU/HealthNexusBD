-- v2 emergency face ID: an encrypted face descriptor, only for patients who turn it on.
ALTER TABLE "patients" ADD COLUMN "face_encrypted" TEXT,
ADD COLUMN "face_enrolled_at" TIMESTAMPTZ(6);
