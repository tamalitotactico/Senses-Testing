/**
 * Script CLI para reprocesar o cerrar días de asistencia de colaboradores.
 *
 * Uso:
 *   npx ts-node src/scripts/reprocess-attendance-days.ts --date=2026-11-06
 *   npx ts-node src/scripts/reprocess-attendance-days.ts --from=2026-11-01 --to=2026-11-06
 *   npx ts-node src/scripts/reprocess-attendance-days.ts --from=2026-11-01 --to=2026-11-06 --user=UUID
 */

import "dotenv/config";
import prisma from "../lib/prisma";
import { closeAttendanceDayForAllUsersService, recalculateUserDayService } from "../features/attendance/service";
import { isValidCalendarDate } from "../common/utils/dates";

function parseArgs() {
  const args = process.argv.slice(2);
  const parsed: Record<string, string> = {};

  for (const arg of args) {
    if (arg.startsWith("--")) {
      const [key, value] = arg.slice(2).split("=");
      if (key && value) {
        parsed[key] = value;
      }
    }
  }

  return parsed;
}

function getDatesInRange(startDateStr: string, endDateStr: string): string[] {
  const dates: string[] = [];
  const [startYear, startMonth, startDay] = startDateStr.split("-").map(Number);
  const [endYear, endMonth, endDay] = endDateStr.split("-").map(Number);

  const current = new Date(Date.UTC(startYear, startMonth - 1, startDay));
  const end = new Date(Date.UTC(endYear, endMonth - 1, endDay));

  while (current <= end) {
    const y = current.getUTCFullYear();
    const m = String(current.getUTCMonth() + 1).padStart(2, "0");
    const d = String(current.getUTCDate()).padStart(2, "0");
    dates.push(`${y}-${m}-${d}`);
    current.setUTCDate(current.getUTCDate() + 1);
  }

  return dates;
}

async function main() {
  const args = parseArgs();
  const singleDate = args.date;
  const fromDate = args.from;
  const toDate = args.to;
  const userId = args.user;

  let targetDates: string[] = [];

  if (singleDate) {
    if (!isValidCalendarDate(singleDate)) {
      console.error(`Error: Fecha inválida '${singleDate}'. Formato esperado: YYYY-MM-DD`);
      process.exit(1);
    }
    targetDates = [singleDate];
  } else if (fromDate && toDate) {
    if (!isValidCalendarDate(fromDate) || !isValidCalendarDate(toDate)) {
      console.error(`Error: Rango de fechas inválido '${fromDate}' - '${toDate}'. Formato esperado: YYYY-MM-DD`);
      process.exit(1);
    }
    if (fromDate > toDate) {
      console.error("Error: --from no puede ser posterior a --to");
      process.exit(1);
    }
    targetDates = getDatesInRange(fromDate, toDate);
  } else {
    console.log("Uso: npx ts-node src/scripts/reprocess-attendance-days.ts --date=YYYY-MM-DD");
    console.log("      npx ts-node src/scripts/reprocess-attendance-days.ts --from=YYYY-MM-DD --to=YYYY-MM-DD [--user=UUID]");
    process.exit(1);
  }

  console.log(`Iniciando reprocesamiento para ${targetDates.length} fecha(s): [${targetDates.join(", ")}]...`);
  if (userId) {
    console.log(`Filtrando por colaborador: ${userId}`);
  }

  const startTime = Date.now();
  let totalProcessed = 0;

  for (const dateStr of targetDates) {
    console.log(`\nProcesando fecha ${dateStr}...`);
    try {
      if (userId) {
        const day = await recalculateUserDayService(userId, dateStr);
        console.log(`✓ Colaborador ${userId} procesado: Estado = ${day?.status ?? "SIN_HORARIO"}, Trabajado = ${day?.workedMinutes ?? 0}m, Tardanza = ${day?.lateMinutes ?? 0}m`);
        totalProcessed++;
      } else {
        const results = await closeAttendanceDayForAllUsersService(dateStr);
        console.log(`✓ Procesados ${results.processed} colaboradores para ${dateStr}`);
        totalProcessed += results.processed;
      }
    } catch (err) {
      console.error(`✗ Error procesando fecha ${dateStr}:`, err);
    }
  }

  const durationSec = ((Date.now() - startTime) / 1000).toFixed(2);
  console.log(`\nReprocesamiento finalizado en ${durationSec}s. Total registros evaluados/actualizados: ${totalProcessed}.`);
}

main()
  .catch((err) => {
    console.error("Error fatal en el script de reprocesamiento:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
