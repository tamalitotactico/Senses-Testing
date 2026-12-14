import { AttendanceType, WeekDay } from "@prisma/client";
import prisma from "../../lib/prisma";
import { AppError } from "../../common/utils";
import {
  getLimaCalendarDayRange,
  getLimaDateString,
  formatTimeUTC,
} from "../../common/utils/dates";
import {
  evaluateAttendanceDay,
  ScheduleBlockInput,
} from "./evaluation";
import {
  PunchInput,
  GetTodayAttendanceInput,
  GetAttendanceRecordsInput,
  ManualPunchInput,
  GetAttendanceDaysInput,
  UpdateAttendancePolicyInput,
  CreateNonWorkingDayInput,
} from "./schema";
import { renderAttendanceReportExcel } from "./reports/excel";
import { renderAttendanceReportPdf } from "./reports/pdf";
import {
  AttendanceMonthlyReport,
  AttendancePersonSummary,
  AttendanceDayDetailItem,
} from "./reports/types";

// In-memory rate limiter para estación de marcaje: máx 30 peticiones/minuto por operador
const operatorRateLimitMap = new Map<string, { count: number; resetAt: number }>();

const checkOperatorRateLimit = (operatorId: string) => {
  const now = Date.now();
  const windowMs = 60 * 1000;
  const current = operatorRateLimitMap.get(operatorId);

  if (!current || now > current.resetAt) {
    operatorRateLimitMap.set(operatorId, { count: 1, resetAt: now + windowMs });
    return;
  }

  if (current.count >= 30) {
    throw new AppError(
      "Límite de frecuencia de marcajes excedido (máximo 30 por minuto). Intente nuevamente en unos segundos.",
      429
    );
  }

  current.count++;
};

export const getOrCreatePolicy = async (db: any = prisma) => {
  const policy = await db.attendancePolicy.findFirst({
    orderBy: { createdAt: "desc" },
  });

  if (policy) return policy;

  return db.attendancePolicy.create({
    data: {
      lateToleranceMinutes: 10,
      earlyLeaveToleranceMinutes: 5,
      antiDoublePunchSeconds: 60,
      undoWindowMinutes: 2,
      dailyCloseTime: "23:30",
    },
  });
};

type LocatedBlock = { office?: { location: { name: string } } | null; location?: { name: string } | null };

/** Sedes únicas de los bloques del día: consultorio (psicólogo/interno) o sede del bloque de asistencia. */
const blockLocations = (blocks: LocatedBlock[]): string[] => [
  ...new Set(blocks.flatMap((b) => {
    const name = b.office?.location.name ?? b.location?.name;
    return name ? [name] : [];
  })),
];

const getUserLocationsForDay = async (tx: any, userId: string, weekDay: WeekDay) => {
  const [workSchedules, staffSchedules] = await Promise.all([
    tx.workSchedule.findMany({
      where: { userId, day: weekDay },
      select: { office: { select: { location: { select: { name: true } } } } },
    }),
    tx.staffSchedule.findMany({
      where: { userId, day: weekDay },
      select: { location: { select: { name: true } } },
    }),
  ]);
  return blockLocations([...workSchedules, ...staffSchedules]);
};

const getUserScheduleBlocksForDay = async (
  tx: any,
  userId: string,
  weekDay: WeekDay
): Promise<ScheduleBlockInput[]> => {
  const [workSchedules, staffSchedules] = await Promise.all([
    tx.workSchedule.findMany({
      where: { userId, day: weekDay },
      select: { id: true, startTime: true, endTime: true },
      orderBy: { startTime: "asc" },
    }),
    tx.staffSchedule.findMany({
      where: { userId, day: weekDay },
      select: { id: true, startTime: true, endTime: true },
      orderBy: { startTime: "asc" },
    }),
  ]);

  const allBlocks = [...workSchedules, ...staffSchedules];
  return allBlocks.map((b) => ({
    id: b.id,
    startTime: formatTimeUTC(b.startTime),
    endTime: formatTimeUTC(b.endTime),
  }));
};

/**
 * Recalcula y persiste el día de asistencia de un colaborador en una fecha calendario dada.
 * Ejecuta todas las consultas y escrituras sobre el cliente o transacción provista (db).
 * Es idempotente: conserva la justificación previa y el horario ya consolidado si correspondiera.
 */
export const recalculateUserDayService = async (
  userId: string,
  dateStr: string,
  isClosed = false,
  db: any = prisma
) => {
  const { dayStart, dayEnd, weekDay } = getLimaCalendarDayRange(dateStr);

  const [policy, nonWorkingDay, existingDay, scheduleBlocksFromDb, leaves, punches] = await Promise.all([
    getOrCreatePolicy(db),
    db.attendanceNonWorkingDay.findUnique({ where: { date: dateStr } }),
    db.attendanceDay.findUnique({ where: { userId_date: { userId, date: dateStr } } }),
    getUserScheduleBlocksForDay(db, userId, weekDay),
    db.employeeLeave.findMany({
      where: {
        userId,
        startDate: { lte: dayEnd },
        endDate: { gte: dayStart },
      },
      select: { id: true, startDate: true, endDate: true, reason: true },
    }),
    db.attendanceRecord.findMany({
      where: {
        userId,
        punchedAt: { gte: dayStart, lte: dayEnd },
        voidedAt: null,
      },
      orderBy: { punchedAt: "asc" },
      select: { id: true, type: true, punchedAt: true },
    }),
  ]);

  // Si el día ya fue consolidado previamente con un horario esperado, conservamos ese horario histórico
  let effectiveScheduleBlocks = scheduleBlocksFromDb;
  if (existingDay?.expectedStart && existingDay?.expectedEnd && scheduleBlocksFromDb.length === 0) {
    effectiveScheduleBlocks = [
      {
        startTime: existingDay.expectedStart,
        endTime: existingDay.expectedEnd,
      },
    ];
  }

  const evalResult = evaluateAttendanceDay(
    dateStr,
    punches,
    effectiveScheduleBlocks,
    leaves,
    policy,
    !!nonWorkingDay,
    isClosed
  );

  return db.attendanceDay.upsert({
    where: { userId_date: { userId, date: dateStr } },
    create: {
      userId,
      date: dateStr,
      expectedStart: evalResult.expectedStart,
      expectedEnd: evalResult.expectedEnd,
      expectedMinutes: evalResult.expectedMinutes,
      firstIn: evalResult.firstIn,
      lastOut: evalResult.lastOut,
      workedMinutes: evalResult.workedMinutes,
      lateMinutes: evalResult.lateMinutes,
      earlyLeaveMinutes: evalResult.earlyLeaveMinutes,
      status: evalResult.status,
      lateToleranceApplied: evalResult.lateToleranceApplied,
      earlyToleranceApplied: evalResult.earlyToleranceApplied,
      leaveId: evalResult.leaveId,
      isJustified: existingDay?.isJustified ?? false,
      justification: existingDay?.justification ?? null,
      justifiedById: existingDay?.justifiedById ?? null,
      justifiedAt: existingDay?.justifiedAt ?? null,
      isClosed,
      closedAt: isClosed ? new Date() : null,
    },
    update: {
      expectedStart: evalResult.expectedStart,
      expectedEnd: evalResult.expectedEnd,
      expectedMinutes: evalResult.expectedMinutes,
      firstIn: evalResult.firstIn,
      lastOut: evalResult.lastOut,
      workedMinutes: evalResult.workedMinutes,
      lateMinutes: evalResult.lateMinutes,
      earlyLeaveMinutes: evalResult.earlyLeaveMinutes,
      status: evalResult.status,
      lateToleranceApplied: evalResult.lateToleranceApplied,
      earlyToleranceApplied: evalResult.earlyToleranceApplied,
      leaveId: evalResult.leaveId,
      computedAt: new Date(),
      isClosed: isClosed ? true : (existingDay?.isClosed ?? false),
      closedAt: isClosed ? (existingDay?.closedAt ?? new Date()) : (existingDay?.closedAt ?? null),
    },
    include: {
      user: { select: { id: true, firstName: true, lastName: true, dni: true } },
    },
  });
};

/**
 * 1. REGISTRO DE MARCAJE (POST /punch)
 */
export const punchService = async (input: PunchInput, operatorUserId: string) => {
  const operatorKey = operatorUserId || "unknown";
  checkOperatorRateLimit(operatorKey);

  const { dni, source = "DNI_MANUAL", stationLabel = "Recepción", deviceId } = input;
  const now = new Date();

  // 1. Buscar usuario por DNI
  const user = await prisma.user.findUnique({
    where: { dni },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      dni: true,
      isActive: true,
      attendanceRequired: true,
    },
  });

  if (!user) {
    throw new AppError("DNI no registrado", 404);
  }

  // 2. Resolver casos de cuentas no válidas
  if (!user.isActive) {
    const activeLeave = await prisma.employeeLeave.findFirst({
      where: {
        userId: user.id,
        isActive: true,
        startDate: { lte: now },
        endDate: { gt: now },
      },
    });

    if (activeLeave) {
      throw new AppError("Permiso vigente", 422);
    }

    throw new AppError("Usuario inactivo", 422);
  }

  if (!user.attendanceRequired) {
    throw new AppError("No registra asistencia", 422);
  }

  // 3. Transacción con bloqueo de concurrencia coordinado por el ID del colaborador
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      `SELECT pg_advisory_xact_lock(hashtext('attendance_user_' || '${user.id}'))`
    );

    const policy = await getOrCreatePolicy(tx);
    const dateStr = getLimaDateString(now);
    const { dayStart, dayEnd, weekDay } = getLimaCalendarDayRange(dateStr);

    // Obtener marcajes de hoy no anulados dentro de la transacción
    const todayPunches = await tx.attendanceRecord.findMany({
      where: {
        userId: user.id,
        punchedAt: { gte: dayStart, lte: dayEnd },
        voidedAt: null,
      },
      orderBy: { punchedAt: "asc" },
    });

    const lastPunch = todayPunches.length > 0 ? todayPunches[todayPunches.length - 1] : null;

    // Validación anti-doble marcaje
    if (lastPunch) {
      const diffSeconds = (now.getTime() - lastPunch.punchedAt.getTime()) / 1000;
      if (diffSeconds < policy.antiDoublePunchSeconds) {
        throw new AppError(
          `Marcaje duplicado detectado. Espere ${Math.ceil(
            policy.antiDoublePunchSeconds - diffSeconds
          )} segundos para volver a marcar.`,
          429
        );
      }
    }

    // Alternar tipo: si el último fue IN, el siguiente es OUT; caso contrario, IN
    const nextType: AttendanceType = lastPunch?.type === AttendanceType.IN ? AttendanceType.OUT : AttendanceType.IN;

    // Registrar marcaje con operador autenticado
    const record = await tx.attendanceRecord.create({
      data: {
        userId: user.id,
        type: nextType,
        punchedAt: now,
        source: source as any,
        operatorId: operatorUserId || null,
        stationLabel,
        deviceId,
      },
    });

    // Recalcular y persistir el día usando la MISMA transacción tx
    const updatedDay = await recalculateUserDayService(user.id, dateStr, false, tx);
    const locations = await getUserLocationsForDay(tx, user.id, weekDay);

    const undoUntil = new Date(record.punchedAt.getTime() + policy.undoWindowMinutes * 60 * 1000).toISOString();

    return {
      record: {
        id: record.id,
        userId: record.userId,
        type: record.type,
        punchedAt: record.punchedAt,
        source: record.source,
        stationLabel: record.stationLabel,
      },
      user: {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        dni: user.dni,
      },
      undoUntil,
      evaluatedStatus: updatedDay.status,
      message: nextType === AttendanceType.IN ? "Entrada registrada exitosamente" : "Salida registrada exitosamente",
      provisionalDay: {
        date: dateStr,
        status: updatedDay.status,
        expectedStart: updatedDay.expectedStart,
        expectedEnd: updatedDay.expectedEnd,
        expectedMinutes: updatedDay.expectedMinutes,
        workedMinutes: updatedDay.workedMinutes,
        lateMinutes: updatedDay.lateMinutes,
        earlyLeaveMinutes: updatedDay.earlyLeaveMinutes,
        locations,
      },
    };
  });
};

/**
 * 2. DESHACER MARCAJE (POST /undo/:id)
 * Realiza la anulación y el recálculo atómico en la misma transacción, coordinando el
 * bloqueo por colaborador con el registro de nuevos marcajes.
 */
export const undoPunchService = async (recordId: string, operatorUserId: string) => {
  return prisma.$transaction(async (tx) => {
    const record = await tx.attendanceRecord.findUnique({
      where: { id: recordId },
    });

    if (!record) {
      throw new AppError("Registro de marcaje no encontrado", 404);
    }

    // Coordinar bloqueo por el colaborador para serializar con nuevos marcajes
    await tx.$executeRawUnsafe(
      `SELECT pg_advisory_xact_lock(hashtext('attendance_user_' || '${record.userId}'))`
    );

    // Revalidar el estado dentro de la transacción bloqueada
    const currentRecord = await tx.attendanceRecord.findUnique({
      where: { id: recordId },
    });

    if (!currentRecord || currentRecord.voidedAt) {
      throw new AppError("Este marcaje ya fue deshecho o anulado", 400);
    }

    if (currentRecord.source === "MANUAL_ENTRY") {
      throw new AppError("No se puede deshacer un registro manual desde la estación", 400);
    }

    const policy = await getOrCreatePolicy(tx);
    const now = new Date();
    const undoUntil = new Date(currentRecord.punchedAt.getTime() + policy.undoWindowMinutes * 60 * 1000);

    if (now.getTime() > undoUntil.getTime()) {
      throw new AppError(
        `La ventana para deshacer el marcaje (${policy.undoWindowMinutes} minutos) ha expirado`,
        400
      );
    }

    // Verificar que no haya marcajes posteriores activos para esa persona
    const laterPunch = await tx.attendanceRecord.findFirst({
      where: {
        userId: currentRecord.userId,
        punchedAt: { gt: currentRecord.punchedAt },
        voidedAt: null,
      },
    });

    if (laterPunch) {
      throw new AppError(
        "No se puede deshacer este marcaje porque existen marcajes posteriores registrados",
        400
      );
    }

    const updatedRecord = await tx.attendanceRecord.update({
      where: { id: recordId },
      data: {
        voidedAt: now,
        voidedById: operatorUserId || null,
        voidReason: "Deshecho desde estación de marcaje",
      },
    });

    const dateStr = getLimaDateString(currentRecord.punchedAt);
    // Recalcular el día en la MISMA transacción tx (viendo la anulación aplicada)
    await recalculateUserDayService(currentRecord.userId, dateStr, false, tx);

    return {
      message: "Marcaje deshecho exitosamente",
      undoneRecord: updatedRecord,
    };
  });
};

/**
 * 3. PANEL «HOY» DE ASISTENCIA EN VIVO (GET /today)
 * Evalúa por intervalos y diferencia permisos totales de permisos parciales en día abierto.
 */
export const getTodayAttendanceService = async (
  query: GetTodayAttendanceInput,
  currentUser: any
) => {
  const isAdmissionOnly =
    currentUser?.roles?.includes("ADMISSION") &&
    !currentUser?.roles?.includes("ADMIN") &&
    !currentUser?.roles?.includes("HR");

  const now = new Date();
  const serverTime = now.toISOString();
  const todayStr = getLimaDateString(now);
  const { dayStart, dayEnd, weekDay } = getLimaCalendarDayRange(todayStr);

  const policy = await getOrCreatePolicy();

  // Colaboradores que deben marcar asistencia:
  // Activos O inactivos que tengan permiso vigente cubriendo la fecha de hoy
  const users = await prisma.user.findMany({
    where: {
      attendanceRequired: true,
      OR: [
        { isActive: true },
        {
          employeeLeaves: {
            some: {
              startDate: { lte: dayEnd },
              endDate: { gte: dayStart },
            },
          },
        },
      ],
      ...(query.search
        ? {
            OR: [
              { firstName: { contains: query.search, mode: "insensitive" } },
              { lastName: { contains: query.search, mode: "insensitive" } },
              { dni: { contains: query.search } },
            ],
          }
        : {}),
      ...(query.role
        ? {
            roles: {
              some: { role: { name: query.role as any } },
            },
          }
        : {}),
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      dni: true,
      isActive: true,
      roles: { select: { role: { select: { name: true } } } },
      workSchedule: {
        where: { day: weekDay },
        select: {
          id: true,
          startTime: true,
          endTime: true,
          office: { select: { location: { select: { name: true } } } },
        },
        orderBy: { startTime: "asc" },
      },
      staffSchedules: {
        where: { day: weekDay },
        select: { id: true, startTime: true, endTime: true, location: { select: { name: true } } },
        orderBy: { startTime: "asc" },
      },
      employeeLeaves: {
        where: {
          startDate: { lte: dayEnd },
          endDate: { gte: dayStart },
        },
        select: { id: true, startDate: true, endDate: true, reason: true },
      },
    },
    orderBy: { lastName: "asc" },
  });

  const userIds = users.map((u) => u.id);

  const [existingDays, punchesToday, nonWorkingDay] = await Promise.all([
    prisma.attendanceDay.findMany({
      where: {
        userId: { in: userIds },
        date: todayStr,
      },
    }),
    prisma.attendanceRecord.findMany({
      where: {
        userId: { in: userIds },
        punchedAt: { gte: dayStart, lte: dayEnd },
        voidedAt: null,
      },
      orderBy: { punchedAt: "asc" },
      select: {
        id: true,
        userId: true,
        type: true,
        punchedAt: true,
        source: true,
      },
    }),
    prisma.attendanceNonWorkingDay.findUnique({ where: { date: todayStr } }),
  ]);

  const daysMap = new Map(existingDays.map((d) => [d.userId, d]));
  const punchesMap = new Map<string, typeof punchesToday>();
  for (const p of punchesToday) {
    if (!punchesMap.has(p.userId)) punchesMap.set(p.userId, []);
    punchesMap.get(p.userId)!.push(p);
  }

  const staffItems = users.map((u) => {
    const day = daysMap.get(u.id);
    const punches = punchesMap.get(u.id) || [];
    const fullName = `${u.firstName} ${u.lastName}`.trim();
    const roleNames = u.roles.map((r) => r.role.name);

    // Unificar bloques de horario de psicólogo y de staff administrativo
    const rawBlocks = [...u.workSchedule, ...u.staffSchedules];
    const locations = blockLocations(rawBlocks);
    const scheduleBlocks: ScheduleBlockInput[] = rawBlocks.map((b) => ({
      id: b.id,
      startTime: formatTimeUTC(b.startTime),
      endTime: formatTimeUTC(b.endTime),
    }));

    const hasSchedule = scheduleBlocks.length > 0;
    const isNonWorking = !!nonWorkingDay;

    // Ejecutar evaluación por intervalos con evaluateAttendanceDay
    const evalResult = evaluateAttendanceDay(
      todayStr,
      punches,
      scheduleBlocks,
      u.employeeLeaves,
      policy,
      isNonWorking,
      false // día abierto
    );

    let expectedSchedule = "Sin horario";
    if (day?.expectedStart && day?.expectedEnd) {
      expectedSchedule = `${day.expectedStart} - ${day.expectedEnd}`;
    } else if (evalResult.applicableStart && evalResult.applicableEnd) {
      expectedSchedule = `${evalResult.applicableStart} - ${evalResult.applicableEnd}`;
    } else if (hasSchedule) {
      expectedSchedule = `${scheduleBlocks[0].startTime} - ${scheduleBlocks[scheduleBlocks.length - 1].endTime}`;
    }

    const firstIn = day?.firstIn || punches.find((p) => p.type === AttendanceType.IN)?.punchedAt || null;
    const lastOut =
      day?.lastOut || (punches.filter((p) => p.type === AttendanceType.OUT).pop()?.punchedAt ?? null);

    // Si el día ya está cerrado definitivamente, usar el status consolidado; en día abierto, usar evalResult.status
    const liveStatus = day?.isClosed ? day.status : evalResult.status;

    // Para Admisión: vista simplificada
    if (isAdmissionOnly) {
      return {
        userId: u.id,
        fullName,
        expectedSchedule,
        locations,
        firstIn,
        lastOut,
        status: liveStatus,
        punchesCount: punches.length,
      };
    }

    // Para RRHH y Admin: detalle completo
    return {
      userId: u.id,
      fullName,
      dni: u.dni,
      roles: roleNames,
      expectedSchedule,
      locations,
      firstIn,
      lastOut,
      workedMinutes: day?.workedMinutes || evalResult.workedMinutes || 0,
      lateMinutes: day?.lateMinutes || evalResult.lateMinutes || 0,
      earlyLeaveMinutes: day?.earlyLeaveMinutes || evalResult.earlyLeaveMinutes || 0,
      status: liveStatus,
      isJustified: day?.isJustified || false,
      punchesCount: punches.length,
      punches,
    };
  });

  const totals = {
    totalExpected: staffItems.filter((s) => s.expectedSchedule !== "Sin horario" && s.status !== "PERMISO" && s.status !== "NO_LABORABLE").length,
    totalPending: staffItems.filter((s) => s.status === "PENDIENTE").length,
    totalPresent: staffItems.filter((s) => (s as any).punchesCount > 0).length,
    totalPunctual: staffItems.filter((s) => s.status === "PUNTUAL").length,
    totalLate: staffItems.filter((s) => s.status === "TARDANZA").length,
    totalAbsent: staffItems.filter((s) => s.status === "AUSENTE").length,
    totalOnLeave: staffItems.filter((s) => s.status === "PERMISO").length,
    totalWithoutSchedule: staffItems.filter((s) => s.status === "SIN_HORARIO").length,
    totalNonWorking: staffItems.filter((s) => s.status === "NO_LABORABLE").length,
  };

  return {
    serverTime,
    undoWindowMinutes: policy.undoWindowMinutes,
    date: todayStr,
    timeZone: "America/Lima",
    isNonWorkingDay: !!nonWorkingDay,
    summary: totals,
    data: staffItems,
  };
};

/**
 * 4. CONSULTA DE REGISTROS DE MARCAJE (GET /records)
 */
export const getAttendanceRecordsService = async (
  query: GetAttendanceRecordsInput
) => {
  const { from, to, userId, source } = query;
  const page = Number(query.page) || 1;
  const take = Number(query.take) || 20;
  const includeVoided = query.includeVoided === true;

  const where: any = {};

  if (!includeVoided) {
    where.voidedAt = null;
  }

  if (userId) {
    where.userId = userId;
  }

  if (source) {
    where.source = source;
  }

  if (from || to) {
    where.punchedAt = {};
    if (from) {
      const { dayStart } = getLimaCalendarDayRange(from);
      where.punchedAt.gte = dayStart;
    }
    if (to) {
      const { dayEnd } = getLimaCalendarDayRange(to);
      where.punchedAt.lte = dayEnd;
    }
  }

  const [records, total] = await Promise.all([
    prisma.attendanceRecord.findMany({
      where,
      skip: (page - 1) * take,
      take,
      orderBy: { punchedAt: "desc" },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, dni: true } },
        operator: { select: { id: true, firstName: true, lastName: true } },
        voidedBy: { select: { id: true, firstName: true, lastName: true } },
      },
    }),
    prisma.attendanceRecord.count({ where }),
  ]);

  return {
    page,
    take,
    total,
    totalPages: Math.ceil(total / take),
    records,
  };
};

/**
 * 5. MARCAJE MANUAL (POST /records/manual)
 */
export const createManualPunchService = async (
  input: ManualPunchInput,
  operatorUserId: string
) => {
  const { userId, type, punchedAt, reason, stationLabel } = input;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, attendanceRequired: true, isActive: true },
  });

  if (!user) {
    throw new AppError("Colaborador no encontrado", 404);
  }

  const punchDate = new Date(punchedAt);
  const dateStr = getLimaDateString(punchDate);

  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      `SELECT pg_advisory_xact_lock(hashtext('attendance_user_' || '${userId}'))`
    );

    const record = await tx.attendanceRecord.create({
      data: {
        userId,
        type: type as AttendanceType,
        punchedAt: punchDate,
        source: "MANUAL_ENTRY",
        operatorId: operatorUserId,
        reason,
        stationLabel: stationLabel || "Manual HR",
      },
    });

    const day = await recalculateUserDayService(userId, dateStr, false, tx);

    return {
      message: "Marcaje manual registrado exitosamente",
      record,
      day,
    };
  });
};

/**
 * 6. ANULACIÓN DE MARCAJE (POST /records/:id/void)
 */
export const voidPunchService = async (
  recordId: string,
  reason: string,
  operatorUserId: string
) => {
  return prisma.$transaction(async (tx) => {
    const record = await tx.attendanceRecord.findUnique({
      where: { id: recordId },
    });

    if (!record) {
      throw new AppError("Registro de marcaje no encontrado", 404);
    }

    await tx.$executeRawUnsafe(
      `SELECT pg_advisory_xact_lock(hashtext('attendance_user_' || '${record.userId}'))`
    );

    const currentRecord = await tx.attendanceRecord.findUnique({
      where: { id: recordId },
    });

    if (!currentRecord || currentRecord.voidedAt) {
      throw new AppError("El registro ya se encuentra anulado", 400);
    }

    const updatedRecord = await tx.attendanceRecord.update({
      where: { id: recordId },
      data: {
        voidedAt: new Date(),
        voidedById: operatorUserId,
        voidReason: reason,
      },
    });

    const dateStr = getLimaDateString(currentRecord.punchedAt);
    const day = await recalculateUserDayService(currentRecord.userId, dateStr, false, tx);

    return {
      message: "Marcaje anulado exitosamente",
      record: updatedRecord,
      day,
    };
  });
};

/**
 * 7. EVALUACIÓN DIARIA CONSOLIDADA (GET /days)
 */
export const getAttendanceDaysService = async (query: GetAttendanceDaysInput) => {
  const { from, to, userId, status } = query;
  const page = Number(query.page) || 1;
  const take = Number(query.take) || 20;

  const where: any = {};

  if (userId) where.userId = userId;
  if (status) where.status = status as any;
  if (typeof query.isJustified === "boolean") {
    where.isJustified = query.isJustified;
  }

  if (from || to) {
    where.date = {};
    if (from) where.date.gte = from;
    if (to) where.date.lte = to;
  }

  const [days, total] = await Promise.all([
    prisma.attendanceDay.findMany({
      where,
      skip: (page - 1) * take,
      take,
      orderBy: [{ date: "desc" }, { computedAt: "desc" }],
      include: {
        user: { select: { id: true, firstName: true, lastName: true, dni: true } },
        justifiedBy: { select: { id: true, firstName: true, lastName: true } },
        leave: { select: { id: true, reason: true } },
      },
    }),
    prisma.attendanceDay.count({ where }),
  ]);

  return {
    page,
    take,
    total,
    totalPages: Math.ceil(total / take),
    days,
  };
};

/**
 * 8. JUSTIFICACIÓN DE DÍA (PATCH /days/:id/justify)
 */
export const justifyAttendanceDayService = async (
  dayId: string,
  justification: string,
  operatorUserId: string
) => {
  const day = await prisma.attendanceDay.findUnique({
    where: { id: dayId },
  });

  if (!day) {
    throw new AppError("Día de asistencia no encontrado", 404);
  }

  const updatedDay = await prisma.attendanceDay.update({
    where: { id: dayId },
    data: {
      isJustified: true,
      justification,
      justifiedById: operatorUserId,
      justifiedAt: new Date(),
    },
  });

  return {
    message: "Día de asistencia justificado exitosamente",
    day: updatedDay,
  };
};

/**
 * 9. REPORTE MENSUAL DE ASISTENCIA (GET /report)
 */
export const getAttendanceReportService = async (
  month: string,
  userId?: string
): Promise<AttendanceMonthlyReport> => {
  const from = `${month}-01`;
  const to = `${month}-31`;

  const where: any = {
    date: { gte: from, lte: to },
    ...(userId ? { userId } : {}),
  };

  const days = await prisma.attendanceDay.findMany({
    where,
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          dni: true,
          roles: { select: { role: { select: { name: true } } } },
        },
      },
    },
    orderBy: [{ date: "asc" }, { user: { lastName: "asc" } }],
  });

  const userMap = new Map<string, { user: any; days: typeof days }>();
  for (const d of days) {
    if (!userMap.has(d.userId)) {
      userMap.set(d.userId, { user: d.user, days: [] });
    }
    userMap.get(d.userId)!.days.push(d);
  }

  const people: AttendancePersonSummary[] = [];

  for (const [uId, entry] of userMap.entries()) {
    const userDays = entry.days;
    const u = entry.user;

    const scheduledDays = userDays.filter((d) => d.status !== "SIN_HORARIO" && d.status !== "NO_LABORABLE").length;
    const attendedDays = userDays.filter((d) => d.firstIn !== null).length;
    const punctualDays = userDays.filter((d) => d.status === "PUNTUAL").length;
    const lateDays = userDays.filter((d) => d.status === "TARDANZA").length;
    const earlyLeaveDays = userDays.filter((d) => d.status === "SALIDA_ANTICIPADA").length;
    const absentDays = userDays.filter((d) => d.status === "AUSENTE").length;
    const leaveDays = userDays.filter((d) => d.status === "PERMISO").length;
    const incompleteDays = userDays.filter((d) => d.status === "INCOMPLETO").length;
    const justifiedDays = userDays.filter((d) => d.isJustified).length;

    const workedMinutes = userDays.reduce((acc, d) => acc + (d.workedMinutes || 0), 0);
    const expectedMinutes = userDays.reduce((acc, d) => acc + (d.expectedMinutes || 0), 0);
    const totalLateMinutes = userDays.reduce((acc, d) => acc + (d.lateMinutes || 0), 0);
    const totalEarlyLeaveMinutes = userDays.reduce((acc, d) => acc + (d.earlyLeaveMinutes || 0), 0);

    people.push({
      userId: uId,
      fullName: `${u.firstName} ${u.lastName}`.trim(),
      dni: u.dni,
      roles: u.roles.map((r: any) => r.role.name),
      scheduledDays,
      attendedDays,
      punctualDays,
      lateDays,
      totalLateMinutes,
      earlyLeaveDays,
      totalEarlyLeaveMinutes,
      absentDays,
      justifiedDays,
      leaveDays,
      incompleteDays,
      workedMinutes,
      expectedMinutes,
    });
  }

  const daysDetail: AttendanceDayDetailItem[] = days.map((d) => ({
    id: d.id,
    userId: d.userId,
    fullName: `${d.user.firstName} ${d.user.lastName}`.trim(),
    dni: d.user.dni,
    date: d.date,
    expectedStart: d.expectedStart,
    expectedEnd: d.expectedEnd,
    expectedMinutes: d.expectedMinutes,
    firstIn: d.firstIn,
    lastOut: d.lastOut,
    workedMinutes: d.workedMinutes,
    lateMinutes: d.lateMinutes,
    earlyLeaveMinutes: d.earlyLeaveMinutes,
    status: d.status,
    isJustified: d.isJustified,
    justification: d.justification,
  }));

  const totals = {
    totalEmployees: people.length,
    totalScheduledDays: people.reduce((acc, p) => acc + p.scheduledDays, 0),
    totalAttendedDays: people.reduce((acc, p) => acc + p.attendedDays, 0),
    totalLateDays: people.reduce((acc, p) => acc + p.lateDays, 0),
    totalAbsentDays: people.reduce((acc, p) => acc + p.absentDays, 0),
    totalJustifiedDays: people.reduce((acc, p) => acc + p.justifiedDays, 0),
    totalWorkedHours: Math.round((people.reduce((acc, p) => acc + p.workedMinutes, 0) / 60) * 10) / 10,
  };

  return {
    month,
    generatedAt: new Date().toISOString(),
    generatedBy: "Sistema Senses",
    totals,
    people,
    days: daysDetail,
  };
};

/**
 * 10. EXPORTACIÓN DE REPORTE (Excel y PDF)
 */
export const exportAttendanceReportService = async (
  month: string,
  format: "xlsx" | "pdf",
  userId?: string
) => {
  const report = await getAttendanceReportService(month, userId);

  if (format === "pdf") {
    const buffer = await renderAttendanceReportPdf(report);
    return {
      format: "pdf" as const,
      buffer,
      filename: `Reporte_Asistencia_${month}.pdf`,
    };
  }

  const buffer = await renderAttendanceReportExcel(report);
  return {
    format: "xlsx" as const,
    buffer,
    filename: `Reporte_Asistencia_${month}.xlsx`,
  };
};

/**
 * 11. PANTALLA «MI ASISTENCIA» (GET /me)
 */
export const getMyAttendanceService = async (
  currentUserId: string,
  monthQuery?: string
) => {
  const user = await prisma.user.findUnique({
    where: { id: currentUserId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      dni: true,
      attendanceRequired: true,
    },
  });

  if (!user) {
    throw new AppError("Usuario no encontrado", 404);
  }

  const targetMonth = monthQuery || getLimaDateString(new Date()).slice(0, 7);
  const from = `${targetMonth}-01`;
  const to = `${targetMonth}-31`;

  const [days, punches] = await Promise.all([
    prisma.attendanceDay.findMany({
      where: {
        userId: currentUserId,
        date: { gte: from, lte: to },
      },
      orderBy: { date: "asc" },
    }),
    prisma.attendanceRecord.findMany({
      where: {
        userId: currentUserId,
        punchedAt: {
          gte: new Date(`${from}T00:00:00-05:00`),
          lte: new Date(`${to}T23:59:59-05:00`),
        },
        voidedAt: null,
      },
      orderBy: { punchedAt: "asc" },
      select: {
        id: true,
        type: true,
        punchedAt: true,
        source: true,
        stationLabel: true,
      },
    }),
  ]);

  const punchesByDate = new Map<string, typeof punches>();
  for (const p of punches) {
    const dStr = getLimaDateString(p.punchedAt);
    if (!punchesByDate.has(dStr)) punchesByDate.set(dStr, []);
    punchesByDate.get(dStr)!.push(p);
  }

  const totalWorkedMinutes = days.reduce((acc, d) => acc + (d.workedMinutes || 0), 0);
  const totalLateMinutes = days.reduce((acc, d) => acc + (d.lateMinutes || 0), 0);
  const punctualDays = days.filter((d) => d.status === "PUNTUAL").length;
  const lateDays = days.filter((d) => d.status === "TARDANZA").length;
  const absentDays = days.filter((d) => d.status === "AUSENTE").length;
  const leaveDays = days.filter((d) => d.status === "PERMISO").length;

  return {
    month: targetMonth,
    user: {
      id: user.id,
      fullName: `${user.firstName} ${user.lastName}`.trim(),
      dni: user.dni,
      attendanceRequired: user.attendanceRequired,
    },
    summary: {
      workedHours: Math.round((totalWorkedMinutes / 60) * 10) / 10,
      totalLateMinutes,
      punctualDays,
      lateDays,
      absentDays,
      leaveDays,
    },
    days: days.map((d) => ({
      id: d.id,
      date: d.date,
      expectedSchedule: d.expectedStart && d.expectedEnd ? `${d.expectedStart} - ${d.expectedEnd}` : "Sin horario",
      firstIn: d.firstIn,
      lastOut: d.lastOut,
      workedMinutes: d.workedMinutes,
      lateMinutes: d.lateMinutes,
      earlyLeaveMinutes: d.earlyLeaveMinutes,
      status: d.status,
      isJustified: d.isJustified,
      justification: d.justification,
      records: punchesByDate.get(d.date) || [],
    })),
  };
};

/**
 * 12. PARÁMETROS Y POLÍTICA DE ASISTENCIA (GET/PUT /policy)
 */
export const getPolicyService = async () => {
  return getOrCreatePolicy();
};

export const updatePolicyService = async (input: UpdateAttendancePolicyInput) => {
  const current = await getOrCreatePolicy();

  return prisma.attendancePolicy.update({
    where: { id: current.id },
    data: {
      ...(input.lateToleranceMinutes !== undefined
        ? { lateToleranceMinutes: input.lateToleranceMinutes }
        : {}),
      ...(input.earlyLeaveToleranceMinutes !== undefined
        ? { earlyLeaveToleranceMinutes: input.earlyLeaveToleranceMinutes }
        : {}),
      ...(input.antiDoublePunchSeconds !== undefined
        ? { antiDoublePunchSeconds: input.antiDoublePunchSeconds }
        : {}),
      ...(input.undoWindowMinutes !== undefined
        ? { undoWindowMinutes: input.undoWindowMinutes }
        : {}),
      ...(input.dailyCloseTime !== undefined
        ? { dailyCloseTime: input.dailyCloseTime }
        : {}),
    },
  });
};

/**
 * 13. DÍAS NO LABORABLES (GET/POST/DELETE /non-working-days)
 */
export const getNonWorkingDaysService = async () => {
  return prisma.attendanceNonWorkingDay.findMany({
    orderBy: { date: "asc" },
  });
};

export const createNonWorkingDayService = async (input: CreateNonWorkingDayInput) => {
  const existing = await prisma.attendanceNonWorkingDay.findUnique({
    where: { date: input.date },
  });

  if (existing) {
    throw new AppError("Ya existe un día no laborable registrado para esta fecha", 409);
  }

  return prisma.attendanceNonWorkingDay.create({
    data: {
      date: input.date,
      description: input.description,
    },
  });
};

export const deleteNonWorkingDayService = async (id: string) => {
  const existing = await prisma.attendanceNonWorkingDay.findUnique({
    where: { id },
  });

  if (!existing) {
    throw new AppError("Día no laborable no encontrado", 404);
  }

  await prisma.attendanceNonWorkingDay.delete({
    where: { id },
  });

  return { message: "Día no laborable eliminado exitosamente" };
};

/**
 * 14. CIERRE DIARIO DE ASISTENCIA PARA TODOS LOS COLABORADORES
 * Marca isClosed = true de forma explícita e irreversible para la fecha provista.
 */
export const closeAttendanceDayForAllUsersService = async (dateStr: string) => {
  const { dayStart, dayEnd, weekDay } = getLimaCalendarDayRange(dateStr);

  // Colaboradores que deben consolidarse en el cierre:
  // Activos O con permiso en esa fecha O que tengan marcajes en esa fecha
  const users = await prisma.user.findMany({
    where: {
      attendanceRequired: true,
      OR: [
        { isActive: true },
        {
          employeeLeaves: {
            some: {
              startDate: { lte: dayEnd },
              endDate: { gte: dayStart },
            },
          },
        },
        {
          attendanceRecords: {
            some: {
              punchedAt: { gte: dayStart, lte: dayEnd },
              voidedAt: null,
            },
          },
        },
      ],
    },
    select: { id: true },
  });

  let processed = 0;
  for (const user of users) {
    await recalculateUserDayService(user.id, dateStr, true, prisma);
    processed++;
  }

  return { date: dateStr, processed };
};
