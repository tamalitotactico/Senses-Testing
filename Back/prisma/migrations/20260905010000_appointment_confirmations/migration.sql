ALTER TABLE "Appointment" ADD COLUMN "confirmedAt" TIMESTAMPTZ(3), ADD COLUMN "confirmedVersion" INTEGER;
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_confirmation_pair" CHECK (("confirmedAt" IS NULL) = ("confirmedVersion" IS NULL));
CREATE TABLE "AppointmentConfirmationToken" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tokenHash" TEXT NOT NULL,
  "reminderId" TEXT NOT NULL,
  "appointmentId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "patientId" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "usedAt" TIMESTAMPTZ(3),
  "revokedAt" TIMESTAMPTZ(3),
  "revokedReason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AppointmentConfirmationToken_reminderId_fkey" FOREIGN KEY ("reminderId") REFERENCES "AppointmentReminder"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
-- Parent bindings are snapshots. The reminder FK provides cascade cleanup without
-- acquiring Appointment/Patient key-share locks during independent issuance.
CREATE UNIQUE INDEX "AppointmentConfirmationToken_tokenHash_key" ON "AppointmentConfirmationToken"("tokenHash");
CREATE INDEX "AppointmentConfirmationToken_appointmentId_version_idx" ON "AppointmentConfirmationToken"("appointmentId", "version");
CREATE INDEX "AppointmentConfirmationToken_patientId_revokedAt_idx" ON "AppointmentConfirmationToken"("patientId", "revokedAt");
CREATE INDEX "AppointmentConfirmationToken_reminderId_revokedAt_idx" ON "AppointmentConfirmationToken"("reminderId", "revokedAt");
