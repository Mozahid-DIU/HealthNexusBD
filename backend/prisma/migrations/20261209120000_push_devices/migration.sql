-- v2 push notifications: the Android app installs that get a patient's notifications.
CREATE TABLE "push_devices" (
    "id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "lang" VARCHAR(2) NOT NULL DEFAULT 'bn',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "push_devices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "push_devices_token_key" ON "push_devices"("token");
CREATE INDEX "push_devices_patient_id_idx" ON "push_devices"("patient_id");

ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
