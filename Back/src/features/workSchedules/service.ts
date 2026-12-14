import { AppError } from "../../common/utils";
import prisma from "../../lib/prisma";
import { Prisma, WeekDay } from "@prisma/client";
import ExcelJS from "exceljs";
import {
  CreateWorkScheduleInput,
  GetAllWorkSchedulesInput,
  GetWorkScheduleByIdInput,
  GetWorkSchedulesByUserIdInput,
  UpdateWorkScheduleInput,
  GetConsolidatedDailyMatrixInput,
  GetConsolidatedWeeklyMatrixInput,
  GetConsolidatedMatrixFiltersInput,
  GetOfficeDailyDetailInput,
  ExportConsolidatedDailyMatrixInput,
} from "./schema";

// ============================================================================
// Disponibilidad de consultorio (un bloque de consultorio/día/hora pertenece a un solo profesional)
// ============================================================================

const WEEKDAY_LABELS: Record<WeekDay, string> = {
  MONDAY: "Lunes",
  TUESDAY: "Martes",
  WEDNESDAY: "Miércoles",
  THURSDAY: "Jueves",
  FRIDAY: "Viernes",
  SATURDAY: "Sábado",
  SUNDAY: "Domingo",
};

const MINUTES_PER_DAY = 24 * 60;

export interface WorkScheduleSlot {
  day: WeekDay;
  officeId: string;
  startTime: Date;
  endTime: Date;
}

/**
 * Rango en minutos del día (UTC). Solo importa la hora: los horarios se guardan
 * con fechas arbitrarias (1970-01-01 desde la UI, 2024-06-xx en datos sembrados),
 * por lo que comparar los DateTime completos en la base no detecta choques.
 * Un fin que cae en el día siguiente (datos sembrados) se extiende pasada la medianoche.
 */
const toMinuteRange = ({ startTime, endTime }: Pick<WorkScheduleSlot, "startTime" | "endTime">) => {
  const start = startTime.getUTCHours() * 60 + startTime.getUTCMinutes();
  let end = endTime.getUTCHours() * 60 + endTime.getUTCMinutes();
  if (end <= start) end += MINUTES_PER_DAY;
  return { start, end };
};

const slotsOverlap = (a: WorkScheduleSlot, b: WorkScheduleSlot) => {
  const first = toMinuteRange(a);
  const second = toMinuteRange(b);
  return first.start < second.end && second.start < first.end;
};

const formatMinute = (minute: number) => {
  const normalized = minute % MINUTES_PER_DAY;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
};

const formatSlotRange = (slot: WorkScheduleSlot) => {
  const { start, end } = toMinuteRange(slot);
  return `${formatMinute(start)} a ${formatMinute(end)}`;
};

/**
 * Rechaza horarios que chocan entre sí o con otro profesional en el mismo consultorio y día.
 * Debe ejecutarse dentro de la transacción que escribe los horarios: toma un bloqueo
 * por consultorio para que dos guardados simultáneos no puedan ocupar el mismo bloque.
 */
export const assertWorkSchedulesAvailable = async (
  tx: Prisma.TransactionClient,
  schedules: WorkScheduleSlot[],
  { excludeUserId, excludeScheduleIds = [] }: { excludeUserId?: string; excludeScheduleIds?: string[] } = {}
) => {
  if (schedules.length === 0) return;

  schedules.forEach((schedule, index) => {
    const clash = schedules
      .slice(0, index)
      .find((other) => other.day === schedule.day && slotsOverlap(schedule, other));
    if (clash) {
      throw new AppError(
        `Los horarios del día ${WEEKDAY_LABELS[schedule.day]} se cruzan entre sí ` +
          `(${formatSlotRange(clash)} y ${formatSlotRange(schedule)}).`,
        400
      );
    }
  });

  const officeIds = [...new Set(schedules.map((schedule) => schedule.officeId))].sort();
  for (const officeId of officeIds) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`work_schedule_office_${officeId}`}))`;
  }

  const occupied = await tx.workSchedule.findMany({
    where: {
      officeId: { in: officeIds },
      day: { in: [...new Set(schedules.map((schedule) => schedule.day))] },
      ...(excludeUserId && { userId: { not: excludeUserId } }),
      ...(excludeScheduleIds.length > 0 && { id: { notIn: excludeScheduleIds } }),
    },
    select: {
      day: true,
      officeId: true,
      startTime: true,
      endTime: true,
      user: { select: { firstName: true, lastName: true } },
      office: { select: { name: true } },
    },
  });

  for (const schedule of schedules) {
    const conflict = occupied.find(
      (other) =>
        other.officeId === schedule.officeId &&
        other.day === schedule.day &&
        slotsOverlap(schedule, other)
    );
    if (conflict) {
      throw new AppError(
        `El horario de ${formatSlotRange(schedule)} del día ${WEEKDAY_LABELS[schedule.day]} ` +
          `en el consultorio "${conflict.office.name}" no está disponible. ` +
          `Ya está asignado a ${conflict.user.firstName} ${conflict.user.lastName} ` +
          `de ${formatSlotRange(conflict)}.`,
        409
      );
    }
  }
};

export const createWorkScheduleService = async (
  data: CreateWorkScheduleInput
) => {
  const { userId, officeId, ...restData } = data;

  // Verificar que el usuario existe
  const userExists = await prisma.user.findUnique({
    where: { id: userId },
  });
  if (!userExists) {
    throw new AppError("Usuario no encontrado", 404);
  }

  // Verificar que la oficina existe
  const officeExists = await prisma.office.findUnique({
    where: { id: officeId },
  });
  if (!officeExists) {
    throw new AppError("Oficina no encontrada", 404);
  }

  const workScheduleCreated = await prisma.$transaction(async (tx) => {
    await assertWorkSchedulesAvailable(tx, [
      {
        day: restData.day,
        officeId,
        startTime: new Date(restData.startTime),
        endTime: new Date(restData.endTime),
      },
    ]);

    return tx.workSchedule.create({
      data: {
        ...restData,
        user: {
          connect: { id: userId },
        },
        office: {
          connect: { id: officeId },
        },
      },
      include: {
        // Nunca devolver el usuario completo: incluye el hash de la contraseña.
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            dni: true,
          },
        },
        office: true,
      },
    });
  });

  if (!workScheduleCreated) {
    throw new AppError("Error creando el horario de trabajo", 500);
  }

  return workScheduleCreated;
};

export const getAllWorkSchedulesService = async (
  data: GetAllWorkSchedulesInput
) => {
  const { page, take } = data;

  const workSchedules = await prisma.workSchedule.findMany({
    take: take!,
    skip: (page! - 1) * take!,
    orderBy: {
      createdAt: "desc",
    },
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          dni: true,
        },
      },
      office: true,
    },
  });

  const totalCount = await prisma.workSchedule.count();

  const totalPages = Math.ceil(totalCount / take!);

  return {
    currentPage: page!,
    totalPages,
    workSchedules,
  };
};

export const getWorkScheduleByIdService = async (
  data: GetWorkScheduleByIdInput
) => {
  const { id } = data;

  const workSchedule = await prisma.workSchedule.findUnique({
    where: { id },
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          dni: true,
        },
      },
      office: true,
    },
  });

  if (!workSchedule) {
    throw new AppError("Horario de trabajo no encontrado", 404);
  }

  return workSchedule;
};

export const getWorkSchedulesByUserIdService = async (
  data: GetWorkSchedulesByUserIdInput
) => {
  const { id } = data.params;
  const { page, take } = data.query;

  const userExists = await prisma.user.findUnique({
    where: { id },
  });

  if (!userExists) {
    throw new AppError("Usuario no encontrado", 404);
  }

  const workSchedules = await prisma.workSchedule.findMany({
    take: take!,
    skip: (page! - 1) * take!,
    where: {
      userId: id,
    },
    orderBy: {
      createdAt: "desc",
    },
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          dni: true,
        },
      },
      office: true,
    },
  });

  const totalCount = await prisma.workSchedule.count({
    where: {
      userId: id,
    },
  });

  const totalPages = Math.ceil(totalCount / take!);

  return {
    currentPage: page!,
    totalPages,
    workSchedules,
  };
};

export const updateWorkScheduleService = async (
  data: UpdateWorkScheduleInput
) => {
  const { id } = data.params;
  const { userId, officeId, ...restData } = data.body;

  // Verificar que el WorkSchedule existe
  const existingWorkSchedule = await prisma.workSchedule.findUnique({
    where: { id },
  });

  if (!existingWorkSchedule) {
    throw new AppError("Horario de trabajo no encontrado", 404);
  }

  // Verificar userId si se envía
  if (userId) {
    const userExists = await prisma.user.findUnique({ where: { id: userId } });
    if (!userExists) throw new AppError("Usuario no encontrado", 404);
  }

  // Verificar officeId si se envía
  if (officeId) {
    const officeExists = await prisma.office.findUnique({
      where: { id: officeId },
    });
    if (!officeExists) throw new AppError("Oficina no encontrada", 404);
  }

  // Preparar datos para actualización
  const updateData: any = {
    ...restData,
    ...(userId && { user: { connect: { id: userId } } }),
    ...(officeId && { office: { connect: { id: officeId } } }),
  };

  // Actualizar y devolver con relaciones
  const updated = await prisma.$transaction(async (tx) => {
    await assertWorkSchedulesAvailable(
      tx,
      [
        {
          day: restData.day ?? existingWorkSchedule.day,
          officeId: officeId ?? existingWorkSchedule.officeId,
          startTime: restData.startTime ? new Date(restData.startTime) : existingWorkSchedule.startTime,
          endTime: restData.endTime ? new Date(restData.endTime) : existingWorkSchedule.endTime,
        },
      ],
      { excludeScheduleIds: [id] }
    );

    return tx.workSchedule.update({
      where: { id },
      data: updateData,
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            dni: true,
          },
        },
        office: true,
      },
    });
  });

  return updated;
};

// ============================================================================
// HU-0023: VISTA GENERAL CONSOLIDADA DE HORARIOS DE PSICÓLOGOS POR SEDE
// ============================================================================

const DAY_OF_WEEK_MAP: Record<number, WeekDay> = {
  0: "SUNDAY",
  1: "MONDAY",
  2: "TUESDAY",
  3: "WEDNESDAY",
  4: "THURSDAY",
  5: "FRIDAY",
  6: "SATURDAY",
};

export type ShiftType = "MORNING" | "AFTERNOON" | "FULL_DAY";

/**
 * Criterio provisional de presentación de turnos para recepción (corte 14:00).
 *
 * NOTA DE DISEÑO:
 * - Es una propuesta de implementación acordada para avanzar de forma coherente
 *   con el frontend, no una regla oficial confirmada por el cliente sobre horarios
 *   de apertura o cierre de sedes ni disponibilidad para agendar citas.
 * - Corte 14:00:
 *   - "Mañana": horarios que finalizan antes o exactamente a las 14:00.
 *   - "Tarde": horarios que inician desde o exactamente a las 14:00.
 *   - "Mañana y tarde" (valor técnico FULL_DAY por compatibilidad con frontend/BD):
 *     horarios que cruzan el corte de las 14:00 (ej. 10:00–18:00, 13:30–14:30).
 * - Limitación: No se soportan horarios laborales nocturnos que crucen la medianoche
 *   (se asume programación de bloques dentro del mismo día calendario).
 */
export const SHIFT_CUTOFF_HOUR = 14;
export const SHIFT_CUTOFF_MINUTE = 0;
export const SHIFT_CUTOFF_STR = "14:00";
export const SHIFT_CUTOFF_MINUTES = SHIFT_CUTOFF_HOUR * 60 + SHIFT_CUTOFF_MINUTE; // 840 min

export const formatTimeUTC = (d: Date): string => {
  const hours = d.getUTCHours().toString().padStart(2, "0");
  const minutes = d.getUTCMinutes().toString().padStart(2, "0");
  return `${hours}:${minutes}`;
};

export const getLimaCalendarDayRange = (dateStr: string) => {
  const dayStart = new Date(`${dateStr}T00:00:00.000-05:00`);
  const dayEnd = new Date(`${dateStr}T23:59:59.999-05:00`);

  const [year, month, day] = dateStr.split("-").map(Number);
  const midDay = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const dayOfWeekIndex = midDay.getUTCDay();
  const weekDay = DAY_OF_WEEK_MAP[dayOfWeekIndex];

  return { dayStart, dayEnd, weekDay };
};

export const determineShift = (
  startHour: number,
  startMinute: number,
  endHour: number,
  endMinute: number
): { shift: ShiftType; shiftLabel: string } => {
  const startTotalMin = startHour * 60 + startMinute;
  const endTotalMin = endHour * 60 + endMinute;

  if (endTotalMin <= SHIFT_CUTOFF_MINUTES) {
    return { shift: "MORNING", shiftLabel: "Mañana" };
  }
  if (startTotalMin >= SHIFT_CUTOFF_MINUTES) {
    return { shift: "AFTERNOON", shiftLabel: "Tarde" };
  }
  return { shift: "FULL_DAY", shiftLabel: "Mañana y tarde" };
};

export const blockMatchesShiftFilter = (
  startHour: number,
  startMinute: number,
  endHour: number,
  endMinute: number,
  filterShift?: "MORNING" | "AFTERNOON" | "ALL"
): boolean => {
  if (!filterShift || filterShift === "ALL") return true;
  const startTotalMin = startHour * 60 + startMinute;
  const endTotalMin = endHour * 60 + endMinute;

  if (filterShift === "MORNING") {
    return startTotalMin < SHIFT_CUTOFF_MINUTES;
  }
  if (filterShift === "AFTERNOON") {
    return endTotalMin > SHIFT_CUTOFF_MINUTES;
  }
  return true;
};

/**
 * Detecta si un horario laboral recurrente tiene solapamiento con otra asignación en el mismo consultorio y día.
 *
 * Reglas de solapamiento:
 * - Compara bloques del mismo día y consultorio.
 * - Solapamiento estricto: inicioA < finB && inicioB < finA.
 * - Límites contiguos no son conflicto (ej. 08:00–10:00 y 10:00–12:00).
 * - No se compara el bloque consigo mismo (id distinto).
 * - Comparación consistente de minutos del día (UTC), sin depender de la fecha arbitraria de almacenamiento.
 * - Cero revelación de datos clínicos o pacientes.
 */
export const detectScheduleConflicts = (
  targetSchedule: { id: string; officeId: string; startTime: Date; endTime: Date; day?: WeekDay },
  allOfficeSchedules: Array<{ id: string; officeId: string; startTime: Date; endTime: Date; day?: WeekDay }>
): boolean => {
  const targetStartMin = targetSchedule.startTime.getUTCHours() * 60 + targetSchedule.startTime.getUTCMinutes();
  const targetEndMin = targetSchedule.endTime.getUTCHours() * 60 + targetSchedule.endTime.getUTCMinutes();

  return allOfficeSchedules.some((other) => {
    if (other.id === targetSchedule.id) return false;
    if (other.officeId !== targetSchedule.officeId) return false;
    if (targetSchedule.day && other.day && targetSchedule.day !== other.day) return false;

    const otherStartMin = other.startTime.getUTCHours() * 60 + other.startTime.getUTCMinutes();
    const otherEndMin = other.endTime.getUTCHours() * 60 + other.endTime.getUTCMinutes();

    return targetStartMin < otherEndMin && otherStartMin < targetEndMin;
  });
};

export interface LeaveInterval {
  startAt: string; // ISO 8601 con offset de Lima: "YYYY-MM-DDTHH:mm:ss-05:00"
  endAt: string;   // ISO 8601 con offset de Lima: "YYYY-MM-DDTHH:mm:ss-05:00"
}

export type BlockLeaveStatus = "PROGRAMMED" | "PARTIALLY_ON_LEAVE" | "ON_LEAVE";

export interface BlockLeaveResult {
  status: BlockLeaveStatus;
  statusLabel: string;
  leaveReason: string | null;
  leaveIntervals: LeaveInterval[];
}

export const formatToLimaISO = (d: Date): string => {
  const limaTime = new Date(d.getTime() - 5 * 60 * 60 * 1000);
  const yyyy = limaTime.getUTCFullYear();
  const mm = String(limaTime.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(limaTime.getUTCDate()).padStart(2, "0");
  const hh = String(limaTime.getUTCHours()).padStart(2, "0");
  const min = String(limaTime.getUTCMinutes()).padStart(2, "0");
  const ss = String(limaTime.getUTCSeconds()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}-05:00`;
};

/**
 * Evalúa la afectación de permisos/licencias administrativas sobre un bloque laboral.
 *
 * Reglas de cálculo de cobertura:
 * 1. Construir intervalo del bloque sobre la fecha consultada en zona horaria America/Lima (-05:00).
 * 2. Recortar cada permiso activo del profesional a su intersección con el bloque [interStart, interEnd).
 * 3. Descartar intersecciones vacías (límites contiguos como inicio a las 12:00 con bloque que termina a las 12:00 no afectan).
 * 4. Ordenar y unir intersecciones solapadas o contiguas para evitar duplicación de cobertura.
 * 5. Estados mutuamente excluyentes:
 *    - PROGRAMMED ("Programado"): Cobertura = 0.
 *    - PARTIALLY_ON_LEAVE ("Permiso parcial"): 0 < Cobertura < duración total del bloque.
 *    - ON_LEAVE ("En Permiso"): Cobertura >= duración total del bloque.
 * 6. Privacidad: Retornar texto genérico "Permiso / Licencia aprobada", sin diagnósticos ni motivos sensibles.
 */
export const computeBlockLeaveStatus = (
  dateStr: string,
  startTimeStr: string,
  endTimeStr: string,
  userId: string,
  leaves: Array<{ userId: string; startDate: Date; endDate: Date; reason?: string | null }>
): BlockLeaveResult => {
  const blockStart = new Date(`${dateStr}T${startTimeStr}:00.000-05:00`);
  const blockEnd = new Date(`${dateStr}T${endTimeStr}:00.000-05:00`);
  const blockStartMs = blockStart.getTime();
  const blockEndMs = blockEnd.getTime();
  const totalBlockDuration = blockEndMs - blockStartMs;

  if (totalBlockDuration <= 0) {
    return {
      status: "PROGRAMMED",
      statusLabel: "Programado",
      leaveReason: null,
      leaveIntervals: [],
    };
  }

  const userLeaves = leaves.filter((l) => l.userId === userId);
  const rawIntervals: Array<{ start: number; end: number }> = [];

  for (const leave of userLeaves) {
    const leaveStartMs = leave.startDate.getTime();
    const leaveEndMs = leave.endDate.getTime();

    const interStart = Math.max(leaveStartMs, blockStartMs);
    const interEnd = Math.min(leaveEndMs, blockEndMs);

    // Inicio incluido, fin excluido: intersección estrictamente positiva
    if (interStart < interEnd) {
      rawIntervals.push({ start: interStart, end: interEnd });
    }
  }

  if (rawIntervals.length === 0) {
    return {
      status: "PROGRAMMED",
      statusLabel: "Programado",
      leaveReason: null,
      leaveIntervals: [],
    };
  }

  // Ordenar por inicio ascendente
  rawIntervals.sort((a, b) => a.start - b.start);

  // Unir intervalos solapados o contiguos
  const mergedIntervals: Array<{ start: number; end: number }> = [];
  for (const interval of rawIntervals) {
    if (mergedIntervals.length === 0) {
      mergedIntervals.push({ ...interval });
    } else {
      const last = mergedIntervals[mergedIntervals.length - 1];
      if (interval.start <= last.end) {
        last.end = Math.max(last.end, interval.end);
      } else {
        mergedIntervals.push({ ...interval });
      }
    }
  }

  const coveredDuration = mergedIntervals.reduce(
    (acc, curr) => acc + (curr.end - curr.start),
    0
  );

  const leaveIntervals: LeaveInterval[] = mergedIntervals.map((i) => ({
    startAt: formatToLimaISO(new Date(i.start)),
    endAt: formatToLimaISO(new Date(i.end)),
  }));

  const leaveReason = "Permiso / Licencia aprobada";

  if (coveredDuration >= totalBlockDuration) {
    return {
      status: "ON_LEAVE",
      statusLabel: "En Permiso",
      leaveReason,
      leaveIntervals,
    };
  }

  return {
    status: "PARTIALLY_ON_LEAVE",
    statusLabel: "Permiso parcial",
    leaveReason,
    leaveIntervals,
  };
};

export const checkBlockLeaveStatus = (
  dateStr: string,
  startTimeStr: string,
  endTimeStr: string,
  userId: string,
  leaves: Array<{ userId: string; startDate: Date; endDate: Date; reason?: string | null }>
): { status: "PROGRAMMED" | "ON_LEAVE"; leaveReason: string | null } => {
  const result = computeBlockLeaveStatus(dateStr, startTimeStr, endTimeStr, userId, leaves);
  return {
    status: result.status === "PROGRAMMED" ? "PROGRAMMED" : "ON_LEAVE",
    leaveReason: result.leaveReason,
  };
};

export const getConsolidatedDailyMatrixService = async (
  input: GetConsolidatedDailyMatrixInput
) => {
  const { locationId, date, psychologistId, shift = "ALL" } = input;

  // 1. Validar Sede (P5)
  const location = await prisma.location.findUnique({
    where: { id: locationId },
    select: { id: true, name: true, address: true, isActive: true },
  });

  if (!location) {
    throw new AppError("Sede no encontrada", 404);
  }

  if (!location.isActive) {
    throw new AppError("La sede seleccionada se encuentra inactiva", 400);
  }

  // 2. Validar Psicólogo si fue provisto (P5)
  if (psychologistId) {
    const psychUser = await prisma.user.findUnique({
      where: { id: psychologistId },
      select: {
        id: true,
        isActive: true,
        roles: {
          select: {
            role: { select: { name: true } },
          },
        },
      },
    });

    if (!psychUser) {
      throw new AppError("Psicólogo no encontrado", 404);
    }

    if (!psychUser.isActive) {
      throw new AppError("El psicólogo seleccionado se encuentra inactivo", 400);
    }

    const isPsychologist = psychUser.roles.some((r) => r.role.name === "PSYCHOLOGIST");
    if (!isPsychologist) {
      throw new AppError("El usuario seleccionado no tiene el rol de psicólogo", 400);
    }
  }

  // 3. Resolver día calendario en Lima (P6 & P7)
  const { dayStart, dayEnd, weekDay } = getLimaCalendarDayRange(date);

  // 4. Obtener consultorios físicos activos de la sede (P5)
  const offices = await prisma.office.findMany({
    where: { locationId, isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, capacity: true, type: true },
  });

  const officeIds = offices.map((o) => o.id);

  // 5. Consultar asignaciones laborales aplicables de referencia (HU-0006)
  // Programación de referencia: TODOS los bloques aplicables al día y sede para consultorios
  // activos y psicólogos activos con rol PSYCHOLOGIST, SIN restringir por psicólogo ni turno.
  // Esto garantiza que la detección de conflictos evalúe el ámbito real y completo del consultorio.
  const referenceSchedules = await prisma.workSchedule.findMany({
    where: {
      day: weekDay,
      officeId: { in: officeIds },
      user: {
        isActive: true,
        roles: {
          some: { role: { name: "PSYCHOLOGIST" } },
        },
      },
    },
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          dni: true,
          csp: true,
        },
      },
      office: {
        select: {
          id: true,
          name: true,
          capacity: true,
          type: true,
        },
      },
    },
    orderBy: [
      { office: { name: "asc" } },
      { startTime: "asc" },
    ],
  });

  // 6. Consultar permisos/licencias activas de los profesionales programados en referencia
  const scheduledUserIds = Array.from(new Set(referenceSchedules.map((s) => s.userId)));
  const leaves = scheduledUserIds.length > 0
    ? await prisma.employeeLeave.findMany({
        where: {
          userId: { in: scheduledUserIds },
          isActive: true,
          startDate: { lte: dayEnd },
          endDate: { gte: dayStart },
        },
        select: {
          id: true,
          userId: true,
          startDate: true,
          endDate: true,
          reason: true,
        },
      })
    : [];

  // 7. Programación visible: filtrar bloques de referencia por psicólogo y turno
  const visibleSchedules = referenceSchedules.filter((s) => {
    if (psychologistId && s.userId !== psychologistId) {
      return false;
    }
    const startHour = s.startTime.getUTCHours();
    const startMinute = s.startTime.getUTCMinutes();
    const endHour = s.endTime.getUTCHours();
    const endMinute = s.endTime.getUTCMinutes();
    return blockMatchesShiftFilter(startHour, startMinute, endHour, endMinute, shift);
  });

  // 8. Construir lista de bloques visibles calculando conflictos contra la programación de referencia completa
  const blocks = visibleSchedules.map((s) => {
    const startHour = s.startTime.getUTCHours();
    const startMinute = s.startTime.getUTCMinutes();
    const endHour = s.endTime.getUTCHours();
    const endMinute = s.endTime.getUTCMinutes();

    const startTime = formatTimeUTC(s.startTime);
    const endTime = formatTimeUTC(s.endTime);
    const { shift: blockShift, shiftLabel } = determineShift(startHour, startMinute, endHour, endMinute);

    const { status, statusLabel, leaveReason, leaveIntervals } = computeBlockLeaveStatus(
      date,
      startTime,
      endTime,
      s.userId,
      leaves
    );

    // Comparar contra referenceSchedules para no perder conflictos por filtros de visualización
    const isConflict = detectScheduleConflicts(s, referenceSchedules);
    const conflictNote = isConflict
      ? "Conflicto: solapamiento de horario con otra asignación en este consultorio"
      : null;

    return {
      scheduleId: s.id,
      psychologistId: s.user.id,
      psychologistName: `${s.user.firstName} ${s.user.lastName}`.trim(),
      psychologistDni: s.user.dni,
      psychologistCsp: s.user.csp,
      officeId: s.office.id,
      officeName: s.office.name,
      officeCapacity: s.office.capacity,
      officeType: s.office.type,
      shift: blockShift,
      shiftLabel,
      startTime,
      endTime,
      timeRange: `${startTime} - ${endTime}`,
      status,
      statusLabel,
      leaveReason,
      leaveIntervals,
      isConflict,
      conflictNote,
    };
  });

  // 9. Construir filas planas para la tabla resumen de recepción
  const rows = blocks.map((b) => ({
    date,
    locationId: location.id,
    locationName: location.name,
    scheduleId: b.scheduleId,
    psychologistId: b.psychologistId,
    psychologistName: b.psychologistName,
    officeId: b.officeId,
    officeName: b.officeName,
    officeType: b.officeType,
    shift: b.shift,
    shiftLabel: b.shiftLabel,
    startTime: b.startTime,
    endTime: b.endTime,
    timeRange: b.timeRange,
    status: b.status,
    availabilityLabel: b.statusLabel,
    leaveReason: b.leaveReason,
    leaveIntervals: b.leaveIntervals,
    isConflict: b.isConflict,
    conflictNote: b.conflictNote,
  }));

  // 10. Construir matriz visual por consultorios
  // Preserva arreglos de turnos completos; distingue fuera de filtro de sin asignación
  const matrixOffices = psychologistId
    ? offices.filter((o) => blocks.some((b) => b.officeId === o.id))
    : offices;

  const matrix = matrixOffices.map((office) => {
    const officeBlocks = blocks.filter((b) => b.officeId === office.id);
    const morningShifts = officeBlocks.filter((b) => b.shift === "MORNING" || b.shift === "FULL_DAY");
    const afternoonShifts = officeBlocks.filter((b) => b.shift === "AFTERNOON" || b.shift === "FULL_DAY");

    // Determinar estado de la celda de la mañana distinguiendo asignación, fuera de filtro y sin asignación
    let morningStatus: "ASSIGNED" | "FILTERED_OUT" | "WITHOUT_WORK_SCHEDULE";
    let morningStatusLabel: string;
    if (morningShifts.length > 0) {
      morningStatus = "ASSIGNED";
      morningStatusLabel = "Asignado";
    } else if (shift === "AFTERNOON") {
      morningStatus = "FILTERED_OUT";
      morningStatusLabel = "Fuera del filtro";
    } else {
      const officeHasMorningInRef = referenceSchedules.some((s) => {
        if (s.officeId !== office.id) return false;
        const sh = s.startTime.getUTCHours();
        const sm = s.startTime.getUTCMinutes();
        const eh = s.endTime.getUTCHours();
        const em = s.endTime.getUTCMinutes();
        return blockMatchesShiftFilter(sh, sm, eh, em, "MORNING");
      });
      if (officeHasMorningInRef) {
        morningStatus = "FILTERED_OUT";
        morningStatusLabel = "Fuera del filtro";
      } else {
        morningStatus = "WITHOUT_WORK_SCHEDULE";
        morningStatusLabel = "Sin asignación laboral";
      }
    }

    // Determinar estado de la celda de la tarde distinguiendo asignación, fuera de filtro y sin asignación
    let afternoonStatus: "ASSIGNED" | "FILTERED_OUT" | "WITHOUT_WORK_SCHEDULE";
    let afternoonStatusLabel: string;
    if (afternoonShifts.length > 0) {
      afternoonStatus = "ASSIGNED";
      afternoonStatusLabel = "Asignado";
    } else if (shift === "MORNING") {
      afternoonStatus = "FILTERED_OUT";
      afternoonStatusLabel = "Fuera del filtro";
    } else {
      const officeHasAfternoonInRef = referenceSchedules.some((s) => {
        if (s.officeId !== office.id) return false;
        const sh = s.startTime.getUTCHours();
        const sm = s.startTime.getUTCMinutes();
        const eh = s.endTime.getUTCHours();
        const em = s.endTime.getUTCMinutes();
        return blockMatchesShiftFilter(sh, sm, eh, em, "AFTERNOON");
      });
      if (officeHasAfternoonInRef) {
        afternoonStatus = "FILTERED_OUT";
        afternoonStatusLabel = "Fuera del filtro";
      } else {
        afternoonStatus = "WITHOUT_WORK_SCHEDULE";
        afternoonStatusLabel = "Sin asignación laboral";
      }
    }

    return {
      officeId: office.id,
      officeName: office.name,
      capacity: office.capacity,
      type: office.type,
      hasAssignments: officeBlocks.length > 0,
      morningStatus,
      morningStatusLabel,
      morningShifts,
      afternoonStatus,
      afternoonStatusLabel,
      afternoonShifts,
      allShifts: officeBlocks,
    };
  });

  // 11. Resumen derivado estrictamente de los resultados filtrados
  const summary = {
    totalOfficesInLocation: offices.length,
    assignedOfficesCount: new Set(blocks.map((b) => b.officeId)).size,
    professionalsCount: new Set(blocks.map((b) => b.psychologistId)).size,
    blocksCount: blocks.length,
    programmedBlocksCount: blocks.filter((b) => b.status === "PROGRAMMED").length,
    partiallyOnLeaveBlocksCount: blocks.filter((b) => b.status === "PARTIALLY_ON_LEAVE").length,
    onLeaveBlocksCount: blocks.filter((b) => b.status === "ON_LEAVE").length,
    conflictBlocksCount: blocks.filter((b) => b.isConflict).length,
  };

  return {
    date,
    timeZone: "America/Lima",
    shiftCutoff: SHIFT_CUTOFF_STR,
    dayOfWeek: weekDay,
    location: {
      id: location.id,
      name: location.name,
      address: location.address,
    },
    blocks,
    rows,
    matrix,
    summary,
  };
};

export const getConsolidatedWeeklyMatrixService = async (
  input: GetConsolidatedWeeklyMatrixInput
) => {
  const { locationId, weekStartDate, psychologistId } = input;

  // Validar Sede (P5)
  const location = await prisma.location.findUnique({
    where: { id: locationId },
    select: { id: true, name: true, address: true, isActive: true },
  });

  if (!location) {
    throw new AppError("Sede no encontrada", 404);
  }

  if (!location.isActive) {
    throw new AppError("La sede seleccionada se encuentra inactiva", 400);
  }

  // Validar Psicólogo si fue provisto (P5)
  if (psychologistId) {
    const psychUser = await prisma.user.findUnique({
      where: { id: psychologistId },
      select: {
        id: true,
        isActive: true,
        roles: { select: { role: { select: { name: true } } } },
      },
    });
    if (!psychUser) {
      throw new AppError("Psicólogo no encontrado", 404);
    }
    if (!psychUser.isActive) {
      throw new AppError("El psicólogo seleccionado se encuentra inactivo", 400);
    }
    const isPsychologist = psychUser.roles.some((r) => r.role.name === "PSYCHOLOGIST");
    if (!isPsychologist) {
      throw new AppError("El usuario seleccionado no tiene el rol de psicólogo", 400);
    }
  }

  const offices = await prisma.office.findMany({
    where: { locationId, isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, capacity: true, type: true },
  });

  const officeIds = offices.map((o) => o.id);

  // Generar los 6 días de la semana laboral (Lunes a Sábado) a partir de weekStartDate (P6 & P7)
  const days: Array<{ dateStr: string; weekDay: WeekDay; dayStart: Date; dayEnd: Date }> = [];
  const [startY, startM, startD] = weekStartDate.split("-").map(Number);

  for (let i = 0; i < 6; i++) {
    const current = new Date(Date.UTC(startY, startM - 1, startD + i, 12, 0, 0));
    const yearStr = current.getUTCFullYear();
    const monthStr = (current.getUTCMonth() + 1).toString().padStart(2, "0");
    const dayStr = current.getUTCDate().toString().padStart(2, "0");
    const dateFormatted = `${yearStr}-${monthStr}-${dayStr}`;

    const midDay = new Date(Date.UTC(yearStr, current.getUTCMonth(), current.getUTCDate(), 12, 0, 0));
    const weekDay = DAY_OF_WEEK_MAP[midDay.getUTCDay()];
    const dayStart = new Date(`${dateFormatted}T00:00:00.000-05:00`);
    const dayEnd = new Date(`${dateFormatted}T23:59:59.999-05:00`);
    days.push({ dateStr: dateFormatted, weekDay, dayStart, dayEnd });
  }

  // Programación de referencia semanal para todos los consultorios activos de la sede
  const referenceWeekSchedules = await prisma.workSchedule.findMany({
    where: {
      officeId: { in: officeIds },
      user: {
        isActive: true,
        roles: {
          some: { role: { name: "PSYCHOLOGIST" } },
        },
      },
    },
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          dni: true,
        },
      },
    },
    orderBy: { startTime: "asc" },
  });

  const weekStart = days[0].dayStart;
  const weekEnd = days[days.length - 1].dayEnd;

  const userIds = Array.from(new Set(referenceWeekSchedules.map((s) => s.userId)));
  const leaves = userIds.length > 0
    ? await prisma.employeeLeave.findMany({
        where: {
          userId: { in: userIds },
          isActive: true,
          startDate: { lte: weekEnd },
          endDate: { gte: weekStart },
        },
        select: {
          userId: true,
          startDate: true,
          endDate: true,
          reason: true,
        },
      })
    : [];

  const visibleWeekSchedules = psychologistId
    ? referenceWeekSchedules.filter((s) => s.userId === psychologistId)
    : referenceWeekSchedules;

  const matrixOffices = psychologistId
    ? offices.filter((o) => visibleWeekSchedules.some((s) => s.officeId === o.id))
    : offices;

  const officeMatrix = matrixOffices.map((office) => {
    const officeSchedules = visibleWeekSchedules.filter((s) => s.officeId === office.id);
    const daysData: Record<string, any> = {};

    for (const d of days) {
      const daySchedules = officeSchedules.filter((s) => s.day === d.weekDay);
      const dayReferenceSchedules = referenceWeekSchedules.filter((s) => s.day === d.weekDay);

      // Preserva todos los bloques por día calculando permisos parciales y conflictos de referencia
      const dayBlocks = daySchedules.map((s) => {
        const startHour = s.startTime.getUTCHours();
        const startMinute = s.startTime.getUTCMinutes();
        const endHour = s.endTime.getUTCHours();
        const endMinute = s.endTime.getUTCMinutes();
        const startTime = formatTimeUTC(s.startTime);
        const endTime = formatTimeUTC(s.endTime);
        const { shift, shiftLabel } = determineShift(startHour, startMinute, endHour, endMinute);

        const { status, statusLabel, leaveReason, leaveIntervals } = computeBlockLeaveStatus(
          d.dateStr,
          startTime,
          endTime,
          s.userId,
          leaves
        );

        const isConflict = detectScheduleConflicts(s, dayReferenceSchedules);
        const conflictNote = isConflict
          ? "Conflicto: solapamiento de horario con otra asignación en este consultorio"
          : null;

        return {
          scheduleId: s.id,
          psychologistId: s.user.id,
          psychologistName: `${s.user.firstName} ${s.user.lastName}`.trim(),
          shift,
          shiftLabel,
          startTime,
          endTime,
          timeRange: `${startTime} - ${endTime}`,
          status,
          statusLabel,
          leaveReason,
          leaveIntervals,
          isConflict,
          conflictNote,
        };
      });

      daysData[d.weekDay] = {
        date: d.dateStr,
        dayOfWeek: d.weekDay,
        hasAssignments: dayBlocks.length > 0,
        blocks: dayBlocks,
      };
    }

    return {
      officeId: office.id,
      officeName: office.name,
      capacity: office.capacity,
      type: office.type,
      days: daysData,
    };
  });

  return {
    locationId: location.id,
    locationName: location.name,
    timeZone: "America/Lima",
    shiftCutoff: SHIFT_CUTOFF_STR,
    weekRange: {
      from: days[0].dateStr,
      to: days[days.length - 1].dateStr,
    },
    days: days.map((d) => ({ date: d.dateStr, dayOfWeek: d.weekDay })),
    offices: officeMatrix,
  };
};

export const getConsolidatedMatrixFiltersService = async (
  input: GetConsolidatedMatrixFiltersInput
) => {
  const { locationId } = input;

  const locations = await prisma.location.findMany({
    where: { isActive: true },
    select: { id: true, name: true, address: true },
    orderBy: { name: "asc" },
  });

  if (locationId) {
    const loc = await prisma.location.findUnique({
      where: { id: locationId },
      select: { id: true, isActive: true },
    });
    if (!loc) {
      throw new AppError("Sede no encontrada", 404);
    }
    if (!loc.isActive) {
      throw new AppError("La sede seleccionada se encuentra inactiva", 400);
    }
  }

  let psychologists: Array<{
    id: string;
    fullName: string;
    dni: string;
    email: string;
  }> = [];

  if (locationId) {
    const schedules = await prisma.workSchedule.findMany({
      where: {
        office: { locationId, isActive: true },
        user: {
          isActive: true,
          roles: {
            some: {
              role: { name: "PSYCHOLOGIST" },
            },
          },
        },
      },
      select: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            dni: true,
            email: true,
          },
        },
      },
    });

    const uniqueMap = new Map<string, typeof psychologists[0]>();
    for (const item of schedules) {
      if (item.user && !uniqueMap.has(item.user.id)) {
        uniqueMap.set(item.user.id, {
          id: item.user.id,
          fullName: `${item.user.firstName} ${item.user.lastName}`.trim(),
          dni: item.user.dni,
          email: item.user.email,
        });
      }
    }
    psychologists = Array.from(uniqueMap.values()).sort((a, b) =>
      a.fullName.localeCompare(b.fullName)
    );
  } else {
    const users = await prisma.user.findMany({
      where: {
        isActive: true,
        roles: {
          some: {
            role: {
              name: "PSYCHOLOGIST",
            },
          },
        },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        dni: true,
        email: true,
      },
      orderBy: { lastName: "asc" },
    });

    psychologists = users.map((u) => ({
      id: u.id,
      fullName: `${u.firstName} ${u.lastName}`.trim(),
      dni: u.dni,
      email: u.email,
    }));
  }

  return {
    locations,
    psychologists,
  };
};

export const getOfficeDailyDetailService = async (
  input: GetOfficeDailyDetailInput
) => {
  const { officeId } = input.params;
  const { date } = input.query;

  const office = await prisma.office.findUnique({
    where: { id: officeId },
    include: {
      location: {
        select: { id: true, name: true, address: true, isActive: true },
      },
    },
  });

  if (!office || !office.isActive) {
    throw new AppError("Consultorio no encontrado o inactivo", 404);
  }

  if (!office.location.isActive) {
    throw new AppError("La sede del consultorio se encuentra inactiva", 400);
  }

  const { dayStart, dayEnd, weekDay } = getLimaCalendarDayRange(date);

  const schedules = await prisma.workSchedule.findMany({
    where: {
      officeId,
      day: weekDay,
      user: {
        isActive: true,
        roles: {
          some: { role: { name: "PSYCHOLOGIST" } },
        },
      },
    },
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          dni: true,
          csp: true,
        },
      },
    },
    orderBy: { startTime: "asc" },
  });

  const userIds = Array.from(new Set(schedules.map((s) => s.userId)));
  const leaves = userIds.length > 0
    ? await prisma.employeeLeave.findMany({
        where: {
          userId: { in: userIds },
          isActive: true,
          startDate: { lte: dayEnd },
          endDate: { gte: dayStart },
        },
        select: {
          userId: true,
          startDate: true,
          endDate: true,
          reason: true,
        },
      })
    : [];

  // Preservar todos los bloques del consultorio sin find()
  const blocks = schedules.map((s) => {
    const startHour = s.startTime.getUTCHours();
    const startMinute = s.startTime.getUTCMinutes();
    const endHour = s.endTime.getUTCHours();
    const endMinute = s.endTime.getUTCMinutes();
    const startTime = formatTimeUTC(s.startTime);
    const endTime = formatTimeUTC(s.endTime);
    const { shift, shiftLabel } = determineShift(startHour, startMinute, endHour, endMinute);

    const { status, statusLabel, leaveReason, leaveIntervals } = computeBlockLeaveStatus(
      date,
      startTime,
      endTime,
      s.userId,
      leaves
    );

    const isConflict = detectScheduleConflicts(s, schedules);
    const conflictNote = isConflict
      ? "Conflicto: solapamiento de horario con otra asignación en este consultorio"
      : null;

    return {
      scheduleId: s.id,
      psychologistId: s.user.id,
      psychologistName: `${s.user.firstName} ${s.user.lastName}`.trim(),
      psychologistDni: s.user.dni,
      psychologistCsp: s.user.csp,
      shift,
      shiftLabel,
      startTime,
      endTime,
      timeRange: `${startTime} - ${endTime}`,
      status,
      statusLabel,
      leaveReason,
      leaveIntervals,
      isConflict,
      conflictNote,
    };
  });

  // Consultar citas no canceladas en el consultorio (CERO datos clínicos o de pacientes)
  const appointments = await prisma.appointment.findMany({
    where: {
      officeId,
      startDate: { gte: dayStart, lte: dayEnd },
      status: { notIn: ["CANCELED"] },
    },
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
        },
      },
      accountingService: {
        select: {
          id: true,
          name: true,
        },
      },
    },
    orderBy: { startDate: "asc" },
  });

  return {
    office: {
      id: office.id,
      name: office.name,
      capacity: office.capacity,
      type: office.type,
      location: {
        id: office.location.id,
        name: office.location.name,
        address: office.location.address,
      },
    },
    date,
    timeZone: "America/Lima",
    shiftCutoff: SHIFT_CUTOFF_STR,
    dayOfWeek: weekDay,
    blocks,
    appointments: appointments.map((appt) => ({
      id: appt.id,
      startDate: appt.startDate,
      endDate: appt.endDate,
      status: appt.status,
      psychologist: {
        id: appt.user.id,
        fullName: `${appt.user.firstName} ${appt.user.lastName}`.trim(),
      },
      service: appt.accountingService?.name || "Consulta Psicológica",
    })),
  };
};

export const exportConsolidatedDailyMatrixService = async (
  input: ExportConsolidatedDailyMatrixInput
) => {
  const data = await getConsolidatedDailyMatrixService({
    locationId: input.locationId,
    date: input.date,
    psychologistId: input.psychologistId,
    shift: input.shift || "ALL",
  });

  const safeLocation = data.location.name.replace(/[^a-zA-Z0-9_-]/g, "_");
  const filename = `Matriz_Horarios_${safeLocation}_${data.date}.${input.format === "csv" ? "csv" : "xlsx"}`;

  // P10: Soporte real a formato CSV
  if (input.format === "csv") {
    const headers = [
      "Fecha",
      "Sede",
      "Consultorio",
      "Tipo Consultorio",
      "Capacidad",
      "Turno",
      "Horario Inicio",
      "Horario Fin",
      "Rango Horario",
      "Psicólogo",
      "DNI",
      "Estado",
      "Motivo Permiso",
      "Intervalos Permiso",
      "Conflicto",
    ];

    const escapeCsvField = (field: any) => {
      const str = field == null ? "" : String(field);
      if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const lines: string[] = [];
    lines.push(headers.map(escapeCsvField).join(","));

    for (const b of data.blocks) {
      const intervalsFormatted = b.leaveIntervals && b.leaveIntervals.length > 0
        ? b.leaveIntervals.map((i: any) => `${i.startAt.slice(11, 16)} - ${i.endAt.slice(11, 16)}`).join(", ")
        : "-";

      const line = [
        data.date,
        data.location.name,
        b.officeName,
        b.officeType,
        b.officeCapacity,
        b.shiftLabel,
        b.startTime,
        b.endTime,
        b.timeRange,
        b.psychologistName,
        b.psychologistDni,
        b.statusLabel,
        b.leaveReason || "",
        intervalsFormatted,
        b.isConflict ? "Sí" : "No",
      ];
      lines.push(line.map(escapeCsvField).join(","));
    }

    // UTF-8 BOM para compatibilidad con Excel en español
    const csvContent = "\uFEFF" + lines.join("\r\n");

    return {
      format: "csv" as const,
      content: csvContent,
      filename,
      locationName: data.location.name,
      date: data.date,
    };
  }

  // Formato XLSX (P10)
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("Matriz de Horarios");

  worksheet.mergeCells("A1:M1");
  const titleCell = worksheet.getCell("A1");
  titleCell.value = `MATRIZ DIARIA DE HORARIOS Y CONSULTORIOS - ${data.location.name.toUpperCase()}`;
  titleCell.font = { name: "Arial", size: 14, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E3A8A" },
  };
  titleCell.alignment = { vertical: "middle", horizontal: "center" };
  worksheet.getRow(1).height = 30;

  worksheet.mergeCells("A2:M2");
  const subtitleCell = worksheet.getCell("A2");
  subtitleCell.value = `Fecha: ${data.date} (${data.dayOfWeek}) | Sede: ${data.location.address}`;
  subtitleCell.font = { name: "Arial", size: 11, italic: true, color: { argb: "FF374151" } };
  subtitleCell.alignment = { vertical: "middle", horizontal: "center" };
  worksheet.getRow(2).height = 20;

  const headerRow = worksheet.getRow(4);
  headerRow.values = [
    "Consultorio",
    "Tipo",
    "Capacidad",
    "Turno",
    "Inicio",
    "Fin",
    "Horario",
    "Psicólogo",
    "DNI",
    "Estado",
    "Motivo Permiso",
    "Intervalos Permiso",
    "Conflicto",
  ];
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF2563EB" },
    };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = {
      top: { style: "thin" },
      left: { style: "thin" },
      bottom: { style: "thin" },
      right: { style: "thin" },
    };
  });
  headerRow.height = 25;

  let rowIdx = 5;
  for (const b of data.blocks) {
    const row = worksheet.getRow(rowIdx);
    const intervalsFormatted = b.leaveIntervals && b.leaveIntervals.length > 0
      ? b.leaveIntervals.map((i: any) => `${i.startAt.slice(11, 16)} - ${i.endAt.slice(11, 16)}`).join(", ")
      : "-";

    row.values = [
      b.officeName,
      b.officeType,
      b.officeCapacity,
      b.shiftLabel,
      b.startTime,
      b.endTime,
      b.timeRange,
      b.psychologistName,
      b.psychologistDni,
      b.statusLabel,
      b.leaveReason || "-",
      intervalsFormatted,
      b.isConflict ? "Conflicto" : "Normal",
    ];

    row.eachCell((cell) => {
      cell.border = {
        top: { style: "thin", color: { argb: "FFE5E7EB" } },
        left: { style: "thin", color: { argb: "FFE5E7EB" } },
        bottom: { style: "thin", color: { argb: "FFE5E7EB" } },
        right: { style: "thin", color: { argb: "FFE5E7EB" } },
      };
      cell.alignment = { vertical: "middle" };
    });

    rowIdx++;
  }

  worksheet.columns = [
    { key: "officeName", width: 22 },
    { key: "type", width: 14 },
    { key: "capacity", width: 12 },
    { key: "shift", width: 18 },
    { key: "start", width: 12 },
    { key: "end", width: 12 },
    { key: "timeRange", width: 16 },
    { key: "psychologist", width: 26 },
    { key: "dni", width: 14 },
    { key: "status", width: 18 },
    { key: "leaveReason", width: 26 },
    { key: "leaveIntervals", width: 22 },
    { key: "conflict", width: 14 },
  ];

  return {
    format: "xlsx" as const,
    workbook,
    filename,
    locationName: data.location.name,
    date: data.date,
  };
};
