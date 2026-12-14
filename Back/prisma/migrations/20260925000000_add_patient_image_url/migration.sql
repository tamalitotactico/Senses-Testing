-- Patient.imageUrl was added to the schema without a migration.
-- Preserve databases where the optional column was already created manually.
ALTER TABLE "Patient" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT;
