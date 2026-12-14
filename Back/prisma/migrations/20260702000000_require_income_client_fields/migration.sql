-- Backfill previously issued receipts before enforcing the HU-0007 client fields.
UPDATE "AccountingIncome" AS income
SET
  "clientDocument" = COALESCE(income."clientDocument", income."patientDocumentSnapshot"),
  "clientPhone" = COALESCE(income."clientPhone", patient."phoneNumber")
FROM "Patient" AS patient
WHERE income."patientId" = patient."id"
  AND (income."clientDocument" IS NULL OR income."clientPhone" IS NULL);

ALTER TABLE "AccountingIncome"
ALTER COLUMN "clientDocument" SET NOT NULL,
ALTER COLUMN "clientPhone" SET NOT NULL;
