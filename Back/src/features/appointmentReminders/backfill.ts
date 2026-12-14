import { PrismaClient } from "@prisma/client";
import { lockAppointment, scheduleAppointmentReminders } from "./planning";

// Prepara citas futuras existentes por lotes; se puede repetir sin duplicarlas.
export async function backfillAppointmentReminders(db: PrismaClient, now = new Date(), batchSize = 100) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000) throw new Error("Invalid backfill batch size");
  let cursor: string | undefined;
  let processed = 0;
  for (;;) {
    const page = await db.appointment.findMany({
      where: { status: "PENDING", startDate: { gt: now }, ...(cursor ? { id: { gt: cursor } } : {}) },
      select: { id: true }, orderBy: { id: "asc" }, take: batchSize,
    });
    if (!page.length) return processed;
    for (const item of page) {
      await db.$transaction(async (tx) => {
        await lockAppointment(tx, item.id);
        const appointment = await tx.appointment.findUnique({ where: { id: item.id } });
        if (appointment) await scheduleAppointmentReminders(tx, appointment, new Date(Math.max(now.getTime(), Date.now())));
      });
      processed++;
    }
    cursor = page[page.length - 1].id;
  }
}
