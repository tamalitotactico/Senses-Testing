import "dotenv/config";
import prisma from "../lib/prisma";
import { backfillAppointmentReminders } from "../features/appointmentReminders/backfill";

backfillAppointmentReminders(prisma)
  .then((count) => console.log(`Prepared reminders for ${count} future appointments`))
  .catch(() => { console.error("Reminder backfill failed; safe to rerun"); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
