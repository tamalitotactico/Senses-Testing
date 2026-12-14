import { getOrCreatePolicy, closeAttendanceDayForAllUsersService } from "./service";
import { getLimaDateString, getLimaCalendarDayRange } from "../../common/utils/dates";
import prisma from "../../lib/prisma";

let lastClosedDateStr: string | null = null;
let isClosing = false;

/**
 * Detecta y procesa días pasados pendientes de cierre (hasta maxDaysBack días atrás).
 * Es completamente idempotente: conserva justificaciones previas y horarios consolidados.
 */
export async function recoverPendingAttendanceDayCloses(maxDaysBack = 7) {
  try {
    const todayLimaStr = getLimaDateString(new Date());
    const [y, m, d] = todayLimaStr.split("-").map(Number);
    const todayUtc = new Date(Date.UTC(y, m - 1, d));

    // Iterar desde maxDaysBack días atrás hasta ayer
    for (let i = maxDaysBack; i >= 1; i--) {
      const pastDate = new Date(todayUtc);
      pastDate.setUTCDate(pastDate.getUTCDate() - i);
      const pastY = pastDate.getUTCFullYear();
      const pastM = String(pastDate.getUTCMonth() + 1).padStart(2, "0");
      const pastD = String(pastDate.getUTCDate()).padStart(2, "0");
      const dateStr = `${pastY}-${pastM}-${pastD}`;

      const { dayStart, dayEnd, weekDay } = getLimaCalendarDayRange(dateStr);

      // Colaboradores que requerían asistencia y tenían horario programado, permiso o marcajes en esa fecha
      const eligibleUsers = await prisma.user.findMany({
        where: {
          attendanceRequired: true,
          OR: [
            { workSchedule: { some: { day: weekDay } } },
            { staffSchedules: { some: { day: weekDay } } },
            { employeeLeaves: { some: { startDate: { lte: dayEnd }, endDate: { gte: dayStart } } } },
            { attendanceRecords: { some: { punchedAt: { gte: dayStart, lte: dayEnd }, voidedAt: null } } },
          ],
        },
        select: { id: true },
      });

      if (eligibleUsers.length === 0) continue;

      // Verificar cuántos ya tienen AttendanceDay con cierre completado (isClosed: true)
      const closedDaysCount = await prisma.attendanceDay.count({
        where: {
          date: dateStr,
          userId: { in: eligibleUsers.map((u) => u.id) },
          isClosed: true,
        },
      });

      if (closedDaysCount < eligibleUsers.length) {
        console.log(
          `[AttendanceScheduler] Recuperando cierre pendiente para la fecha ${dateStr} (${eligibleUsers.length - closedDaysCount} colaboradores pendientes de cierre definitivo)...`
        );
        const res = await closeAttendanceDayForAllUsersService(dateStr);
        console.log(
          `[AttendanceScheduler] Cierre de fecha pasada ${dateStr} completado exitosamente (${res.processed} colaboradores procesados).`
        );
      }
    }
  } catch (error) {
    console.error("[AttendanceScheduler] Error recuperando cierres diarios pendientes:", error);
  }
}

/**
 * Scheduler que corre cada minuto y verifica si la hora actual de Lima
 * ha alcanzado la hora configurada en la política (por defecto 23:30 Lima)
 * para realizar el cierre diario de asistencia de todos los colaboradores,
 * además de recuperar cierres pendientes al iniciar.
 */
export function startAttendanceDayCloseScheduler(checkIntervalMs = 60 * 1000) {
  const runCheck = async () => {
    if (isClosing) return;

    try {
      const now = new Date();
      const todayLimaStr = getLimaDateString(now);

      const policy = await getOrCreatePolicy();
      // Formatear hora actual en Lima en HH:mm
      const limaTimeStr = new Intl.DateTimeFormat("en-GB", {
        timeZone: "America/Lima",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(now);

      if (limaTimeStr >= policy.dailyCloseTime && lastClosedDateStr !== todayLimaStr) {
        isClosing = true;
        console.log(
          `[AttendanceScheduler] Iniciando cierre diario de asistencia para ${todayLimaStr} (hora Lima: ${limaTimeStr}, hora cierre: ${policy.dailyCloseTime})...`
        );
        const results = await closeAttendanceDayForAllUsersService(todayLimaStr);
        lastClosedDateStr = todayLimaStr;
        console.log(
          `[AttendanceScheduler] Cierre diario completado exitosamente para ${results.processed} colaboradores.`
        );
      }
    } catch (error) {
      console.error("[AttendanceScheduler] Error al ejecutar el cierre diario de asistencia:", error);
    } finally {
      isClosing = false;
    }
  };

  // Al inicio: verificar cierres pendientes de días anteriores y luego verificar hoy
  setTimeout(async () => {
    await recoverPendingAttendanceDayCloses(7);
    await runCheck();
  }, 5000);

  // Intervalo recurrente
  const timer = setInterval(runCheck, checkIntervalMs);
  return timer;
}
