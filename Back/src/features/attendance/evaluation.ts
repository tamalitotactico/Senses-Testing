import { AttendanceDayStatus } from "@prisma/client";

export interface ScheduleBlockInput {
  id?: string;
  startTime: string; // HH:mm or HH:mm:ss in UTC clock representation
  endTime: string;   // HH:mm or HH:mm:ss in UTC clock representation
}

export interface EvaluationPunchInput {
  id?: string;
  type: "IN" | "OUT";
  punchedAt: Date;
}

export interface LeaveInput {
  id: string;
  startDate: Date;
  endDate: Date;
  reason?: string | null;
}

export interface AttendancePolicyInput {
  lateToleranceMinutes: number;
  earlyLeaveToleranceMinutes: number;
}

export interface EvaluateDayResult {
  status: AttendanceDayStatus;
  expectedStart: string | null;
  expectedEnd: string | null;
  applicableStart?: string | null;
  applicableEnd?: string | null;
  expectedMinutes: number;
  firstIn: Date | null;
  lastOut: Date | null;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  lateToleranceApplied: number;
  earlyToleranceApplied: number;
  leaveId: string | null;
}

const parseMinutesFromTimeString = (timeStr: string): number => {
  const [h, m] = timeStr.split(":").map(Number);
  return h * 60 + (m || 0);
};

const formatMinutesToTimeString = (totalMinutes: number): string => {
  const h = Math.floor(totalMinutes / 60)
    .toString()
    .padStart(2, "0");
  const m = (totalMinutes % 60).toString().padStart(2, "0");
  return `${h}:${m}`;
};

/**
 * Función pura de evaluación de asistencia de un colaborador en un día calendario de Lima.
 * No realiza consultas a base de datos ni produce efectos secundarios.
 */
export function evaluateAttendanceDay(
  dateStr: string,
  punches: EvaluationPunchInput[],
  scheduleBlocks: ScheduleBlockInput[],
  leaves: LeaveInput[],
  policy: AttendancePolicyInput,
  isNonWorkingDay: boolean,
  isClosed = false
): EvaluateDayResult {
  const lateToleranceApplied = policy.lateToleranceMinutes;
  const earlyToleranceApplied = policy.earlyLeaveToleranceMinutes;

  // 1. Identificar primera entrada y última salida cronológica
  const sortedPunches = [...punches].sort(
    (a, b) => a.punchedAt.getTime() - b.punchedAt.getTime()
  );

  const firstIn = sortedPunches.find((p) => p.type === "IN")?.punchedAt || null;
  const outs = sortedPunches.filter((p) => p.type === "OUT");
  const lastOut = outs.length > 0 ? outs[outs.length - 1].punchedAt : null;

  // 2. Calcular horas trabajadas (suma de intervalos IN -> OUT)
  let workedMinutes = 0;
  for (let i = 0; i < sortedPunches.length; i++) {
    const current = sortedPunches[i];
    if (current.type === "IN") {
      const nextOut = sortedPunches.slice(i + 1).find((p) => p.type === "OUT");
      if (nextOut) {
        const diffMs = nextOut.punchedAt.getTime() - current.punchedAt.getTime();
        if (diffMs > 0) {
          workedMinutes += Math.round(diffMs / (60 * 1000));
        }
      }
    }
  }

  // 3. Caso Día No Laborable
  if (isNonWorkingDay) {
    return {
      status: "NO_LABORABLE",
      expectedStart: null,
      expectedEnd: null,
      expectedMinutes: 0,
      firstIn,
      lastOut,
      workedMinutes,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      lateToleranceApplied,
      earlyToleranceApplied,
      leaveId: null,
    };
  }

  // 4. Caso Sin Horario programado
  if (!scheduleBlocks || scheduleBlocks.length === 0) {
    return {
      status: "SIN_HORARIO",
      expectedStart: null,
      expectedEnd: null,
      expectedMinutes: 0,
      firstIn,
      lastOut,
      workedMinutes,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      lateToleranceApplied,
      earlyToleranceApplied,
      leaveId: null,
    };
  }

  // 5. Normalizar ventana esperada del horario del día
  const sortedBlocks = [...scheduleBlocks].sort((a, b) => {
    return parseMinutesFromTimeString(a.startTime) - parseMinutesFromTimeString(b.startTime);
  });

  const rawMinStartMin = Math.min(
    ...sortedBlocks.map((b) => parseMinutesFromTimeString(b.startTime))
  );
  const rawMaxEndMin = Math.max(
    ...sortedBlocks.map((b) => parseMinutesFromTimeString(b.endTime))
  );

  const expectedStartStr = formatMinutesToTimeString(rawMinStartMin);
  const expectedEndStr = formatMinutesToTimeString(rawMaxEndMin);

  let expectedMinutes = 0;
  for (const block of sortedBlocks) {
    const startM = parseMinutesFromTimeString(block.startTime);
    const endM = parseMinutesFromTimeString(block.endTime);
    if (endM > startM) {
      expectedMinutes += endM - startM;
    }
  }

  const expectedStartDateTime = new Date(`${dateStr}T${expectedStartStr}:00.000-05:00`);
  const expectedEndDateTime = new Date(`${dateStr}T${expectedEndStr}:00.000-05:00`);

  // 6. Evaluar Permisos del personal (EmployeeLeave)
  const fullCoverLeave = leaves.find((l) => {
    return l.startDate <= expectedStartDateTime && l.endDate >= expectedEndDateTime;
  });

  if (fullCoverLeave) {
    return {
      status: "PERMISO",
      expectedStart: expectedStartStr,
      expectedEnd: expectedEndStr,
      expectedMinutes,
      firstIn,
      lastOut,
      workedMinutes,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      lateToleranceApplied,
      earlyToleranceApplied,
      leaveId: fullCoverLeave.id,
    };
  }

  // Evaluación de permiso parcial: resta el tramo de la ventana esperada
  let effectiveStartDateTime = new Date(expectedStartDateTime);
  let effectiveEndDateTime = new Date(expectedEndDateTime);

  for (const leave of leaves) {
    // Si el permiso cubre el inicio de la jornada
    if (leave.startDate <= effectiveStartDateTime && leave.endDate > effectiveStartDateTime) {
      if (leave.endDate < effectiveEndDateTime) {
        effectiveStartDateTime = new Date(leave.endDate);
      }
    }
    // Si el permiso cubre el final de la jornada
    if (leave.startDate < effectiveEndDateTime && leave.endDate >= effectiveEndDateTime) {
      if (leave.startDate > effectiveStartDateTime) {
        effectiveEndDateTime = new Date(leave.startDate);
      }
    }
  }

  const effectiveStartStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Lima",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(effectiveStartDateTime);

  const effectiveEndStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Lima",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(effectiveEndDateTime);

  // 7. Evaluar Marcajes frente al horario
  if (sortedPunches.length === 0) {
    return {
      status: isClosed ? "AUSENTE" : "PENDIENTE",
      expectedStart: expectedStartStr,
      expectedEnd: expectedEndStr,
      applicableStart: effectiveStartStr,
      applicableEnd: effectiveEndStr,
      expectedMinutes,
      firstIn: null,
      lastOut: null,
      workedMinutes: 0,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      lateToleranceApplied,
      earlyToleranceApplied,
      leaveId: null,
    };
  }

  // 8. Calcular Tardanza
  let lateMinutes = 0;
  if (firstIn) {
    const lateToleranceLimitMs =
      effectiveStartDateTime.getTime() + policy.lateToleranceMinutes * 60 * 1000;
    const firstInMs = firstIn.getTime();

    // Tolerancia con segundos exactos: a las 08:10:00 es puntual; a las 08:10:01 es tardanza.
    if (firstInMs > lateToleranceLimitMs) {
      // Los minutos de tardanza se cuentan desde la hora programada
      const diffMs = firstInMs - effectiveStartDateTime.getTime();
      lateMinutes = Math.max(0, Math.ceil(diffMs / (60 * 1000)));
    }
  }

  // 9. Calcular Salida Anticipada
  let earlyLeaveMinutes = 0;
  if (lastOut) {
    const earlyToleranceLimitMs =
      effectiveEndDateTime.getTime() - policy.earlyLeaveToleranceMinutes * 60 * 1000;
    const lastOutMs = lastOut.getTime();

    if (lastOutMs < earlyToleranceLimitMs) {
      const diffMs = effectiveEndDateTime.getTime() - lastOutMs;
      earlyLeaveMinutes = Math.max(0, Math.ceil(diffMs / (60 * 1000)));
    }
  }

  // 10. Resolver Estado del Día
  const lastPunch = sortedPunches[sortedPunches.length - 1];
  const hasUnclosedEntry = lastPunch && lastPunch.type === "IN";

  let status: AttendanceDayStatus = "PUNTUAL";

  if (isClosed && hasUnclosedEntry) {
    // Al cierre del día, si quedó una entrada abierta sin salida, es INCOMPLETO
    status = "INCOMPLETO";
  } else if (lateMinutes > 0) {
    // Si hubo tardanza (y opcionalmente salida anticipada), el estado es TARDANZA y se conservan ambos minutos
    status = "TARDANZA";
  } else if (earlyLeaveMinutes > 0) {
    status = "SALIDA_ANTICIPADA";
  } else {
    status = "PUNTUAL";
  }

  return {
    status,
    expectedStart: expectedStartStr,
    expectedEnd: expectedEndStr,
    applicableStart: effectiveStartStr,
    applicableEnd: effectiveEndStr,
    expectedMinutes,
    firstIn,
    lastOut,
    workedMinutes,
    lateMinutes,
    earlyLeaveMinutes,
    lateToleranceApplied,
    earlyToleranceApplied,
    leaveId: null,
  };
}
