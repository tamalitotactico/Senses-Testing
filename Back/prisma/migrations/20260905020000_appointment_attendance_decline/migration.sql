ALTER TABLE "Appointment" ADD COLUMN "declinedAt" TIMESTAMPTZ(3), ADD COLUMN "declinedVersion" INTEGER;
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_decline_pair" CHECK (("declinedAt" IS NULL) = ("declinedVersion" IS NULL));
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_attendance_exclusive" CHECK ("confirmedAt" IS NULL OR "declinedAt" IS NULL);
