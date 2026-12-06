-- v2 Phase 4: "Ask the chart". Embeddings of de-identified record pieces, no text.
CREATE TABLE "record_chunks" (
    "id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "source_kind" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "chunk_no" INTEGER NOT NULL,
    "content_hash" TEXT NOT NULL,
    "embedding" REAL[],
    "model" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "record_chunks_pkey" PRIMARY KEY ("id")
);

-- patient_id leads the key: every lookup is per patient, and a piece can never be saved under another patient.
CREATE UNIQUE INDEX "record_chunks_patient_id_source_kind_source_id_chunk_no_key" ON "record_chunks"("patient_id", "source_kind", "source_id", "chunk_no");

ALTER TABLE "record_chunks" ADD CONSTRAINT "record_chunks_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
