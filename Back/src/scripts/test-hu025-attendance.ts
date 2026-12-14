/**
 * Suite de pruebas automatizadas para HU-025 (Control y marcaje de asistencia).
 * Incluye pruebas de regresión y verificación de los 5 puntos de corrección.
 * Ejecutar con: npx ts-node src/scripts/test-hu025-attendance.ts
 */

import {
  evaluateAttendanceDay,
  ScheduleBlockInput,
  LeaveInput,
  AttendancePolicyInput,
} from "../features/attendance/evaluation";
import { renderAttendanceReportExcel } from "../features/attendance/reports/excel";
import { renderAttendanceReportPdf } from "../features/attendance/reports/pdf";
import {
  punchSchema,
  calendarDateSchema,
  manualPunchSchema,
  getAttendanceRecordsSchema,
  getAttendanceDaysSchema,
} from "../features/attendance/schema";
import { AttendanceMonthlyReport } from "../features/attendance/reports/types";

let passed = 0;
let failed = 0;

function assert(condition: boolean, testName: string, extraInfo?: string) {
  if (condition) {
    console.log(`  ✓ ${testName}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${testName} ${extraInfo ? `(${extraInfo})` : ""}`);
    failed++;
  }
}

async function runTests() {
  console.log("=== INICIANDO SUITE DE PRUEBAS HU-025: CONTROL Y MARCAJE DE ASISTENCIA ===\n");

  const defaultPolicy: AttendancePolicyInput = {
    lateToleranceMinutes: 10,
    earlyLeaveToleranceMinutes: 5,
  };

  const schedule8to17: ScheduleBlockInput[] = [
    { startTime: "08:00", endTime: "17:00" },
  ];

  // ----------------------------------------------------
  // TEST GRUPO 1: Validación de Schemas Zod y Coerción de Tipos (Punto 4)
  // ----------------------------------------------------
  console.log("1. Pruebas de Validación de Schemas, Query Params y Tipos:");

  // DNI 8 dígitos numéricos
  assert(punchSchema.safeParse({ body: { dni: "12345678" } }).success, "DNI de 8 dígitos válido es aceptado");
  assert(!punchSchema.safeParse({ body: { dni: "1234567" } }).success, "DNI de 7 dígitos es rechazado");
  assert(!punchSchema.safeParse({ body: { dni: "123456789" } }).success, "DNI de 9 dígitos es rechazado");
  assert(!punchSchema.safeParse({ body: { dni: "1234abcd" } }).success, "DNI con letras es rechazado");

  // Fechas reales
  assert(calendarDateSchema.safeParse("2026-11-06").success, "Fecha válida 2026-11-06 es aceptada");
  assert(!calendarDateSchema.safeParse("2026-02-30").success, "Fecha irreal 2026-02-30 es rechazada");
  assert(!calendarDateSchema.safeParse("2026-13-01").success, "Mes 13 es rechazado");

  // Marcaje manual motivo >= 10 caracteres
  assert(
    manualPunchSchema.safeParse({
      body: {
        userId: "a0000000-0000-0000-0000-000000000001",
        type: "IN",
        punchedAt: "2026-11-06T13:00:00.000Z",
        reason: "Olvido de marcaje físico en sede",
      },
    }).success,
    "Marcaje manual con motivo >= 10 caracteres es aceptado"
  );
  assert(
    !manualPunchSchema.safeParse({
      body: {
        userId: "a0000000-0000-0000-0000-000000000001",
        type: "IN",
        punchedAt: "2026-11-06T13:00:00.000Z",
        reason: "Corto",
      },
    }).success,
    "Marcaje manual con motivo < 10 caracteres es rechazado"
  );

  // Verificación de coerción de booleano en includeVoided (Punto 4: "false" NO debe ser true)
  const parsedRecordsQueryFalse = getAttendanceRecordsSchema.shape.query.parse({
    includeVoided: "false",
    page: "2",
    take: "5",
  });
  assert(parsedRecordsQueryFalse.includeVoided === false, "includeVoided='false' se parsea estrictamente como booleano false");
  assert(parsedRecordsQueryFalse.page === 2, "page='2' se parsea estrictamente como entero 2");
  assert(parsedRecordsQueryFalse.take === 5, "take='5' se parsea estrictamente como entero 5");

  const parsedRecordsQueryTrue = getAttendanceRecordsSchema.shape.query.parse({
    includeVoided: "true",
  });
  assert(parsedRecordsQueryTrue.includeVoided === true, "includeVoided='true' se parsea estrictamente como booleano true");

  const parsedDaysQueryOmitted = getAttendanceDaysSchema.shape.query.parse({});
  assert(parsedDaysQueryOmitted.isJustified === undefined, "isJustified omitido se parsea como undefined (filtro inactivo)");

  const parsedDaysQueryFalse = getAttendanceDaysSchema.shape.query.parse({ isJustified: "false" });
  assert(parsedDaysQueryFalse.isJustified === false, "isJustified='false' se parsea estrictamente como booleano false");

  const parsedDaysQueryTrue = getAttendanceDaysSchema.shape.query.parse({ isJustified: "true" });
  assert(parsedDaysQueryTrue.isJustified === true, "isJustified='true' se parsea estrictamente como booleano true");

  // ----------------------------------------------------
  // TEST GRUPO 2: Evaluación Diaria de Asistencia (Lógica Pura y Panel Hoy - Punto 3)
  // ----------------------------------------------------
  console.log("\n2. Pruebas de Reglas de Negocio de Evaluación Diaria:");

  // Caso 2.1: Entrada puntual dentro de la tolerancia (08:05 Lima = 13:05 UTC), salida 17:00 (22:00 UTC)
  const casePunctual = evaluateAttendanceDay(
    "2026-11-06",
    [
      { type: "IN", punchedAt: new Date("2026-11-06T13:05:00.000Z") },
      { type: "OUT", punchedAt: new Date("2026-11-06T22:00:00.000Z") },
    ],
    schedule8to17,
    [],
    defaultPolicy,
    false,
    true
  );
  assert(casePunctual.status === "PUNTUAL", "Entrada a las 08:05 con horario 08:00 (tol 10m) es PUNTUAL");
  assert(casePunctual.lateMinutes === 0, "PUNTUAL tiene lateMinutes = 0");
  assert(casePunctual.workedMinutes === 535, "workedMinutes = 535 (8h 55m)", `actual: ${casePunctual.workedMinutes}`);

  // Caso 2.2: Entrada en el límite exacto de tolerancia (08:10 Lima = 13:10 UTC)
  const caseExactLimit = evaluateAttendanceDay(
    "2026-11-06",
    [
      { type: "IN", punchedAt: new Date("2026-11-06T13:10:00.000Z") },
      { type: "OUT", punchedAt: new Date("2026-11-06T22:00:00.000Z") },
    ],
    schedule8to17,
    [],
    defaultPolicy,
    false,
    true
  );
  assert(caseExactLimit.status === "PUNTUAL", "Entrada a las 08:10 exactas es PUNTUAL (límite de tolerancia 10m)");
  assert(caseExactLimit.lateMinutes === 0, "Límite exacto de tolerancia tiene lateMinutes = 0");

  // Caso 2.3: Entrada 1 minuto después de tolerancia (08:11 Lima = 13:11 UTC)
  const caseTardiness = evaluateAttendanceDay(
    "2026-11-06",
    [
      { type: "IN", punchedAt: new Date("2026-11-06T13:11:00.000Z") },
      { type: "OUT", punchedAt: new Date("2026-11-06T22:00:00.000Z") },
    ],
    schedule8to17,
    [],
    defaultPolicy,
    false,
    true
  );
  assert(caseTardiness.status === "TARDANZA", "Entrada a las 08:11 es TARDANZA");
  assert(
    caseTardiness.lateMinutes === 11,
    "lateMinutes se computa desde la hora pactada (08:00 -> 08:11 = 11 minutos)",
    `actual: ${caseTardiness.lateMinutes}`
  );

  // Caso 2.4: Salida anticipada dentro de tolerancia (16:56 Lima = 21:56 UTC, tolerancia 5m -> dif 4m)
  const caseEarlyWithinTol = evaluateAttendanceDay(
    "2026-11-06",
    [
      { type: "IN", punchedAt: new Date("2026-11-06T13:00:00.000Z") },
      { type: "OUT", punchedAt: new Date("2026-11-06T21:56:00.000Z") },
    ],
    schedule8to17,
    [],
    defaultPolicy,
    false,
    true
  );
  assert(caseEarlyWithinTol.status === "PUNTUAL", "Salida a las 16:56 (4m antes con tolerancia 5m) es PUNTUAL");
  assert(caseEarlyWithinTol.earlyLeaveMinutes === 0, "Salida dentro de tolerancia tiene earlyLeaveMinutes = 0");

  // Caso 2.5: Salida anticipada que excede tolerancia (16:54 Lima = 21:54 UTC, dif 6m > 5m)
  const caseEarlyLeave = evaluateAttendanceDay(
    "2026-11-06",
    [
      { type: "IN", punchedAt: new Date("2026-11-06T13:00:00.000Z") },
      { type: "OUT", punchedAt: new Date("2026-11-06T21:54:00.000Z") },
    ],
    schedule8to17,
    [],
    defaultPolicy,
    false,
    true
  );
  assert(caseEarlyLeave.status === "SALIDA_ANTICIPADA", "Salida a las 16:54 (6m antes) es SALIDA_ANTICIPADA");
  assert(
    caseEarlyLeave.earlyLeaveMinutes === 6,
    "earlyLeaveMinutes se computa desde la hora pactada (17:00 -> 16:54 = 6m)",
    `actual: ${caseEarlyLeave.earlyLeaveMinutes}`
  );

  // Caso 2.6: Entrada tarde y salida anticipada juntas -> TARDANZA tiene prioridad
  const caseBothLateAndEarly = evaluateAttendanceDay(
    "2026-11-06",
    [
      { type: "IN", punchedAt: new Date("2026-11-06T13:20:00.000Z") },
      { type: "OUT", punchedAt: new Date("2026-11-06T21:50:00.000Z") },
    ],
    schedule8to17,
    [],
    defaultPolicy,
    false,
    true
  );
  assert(caseBothLateAndEarly.status === "TARDANZA", "Tardanza tiene prioridad sobre Salida Anticipada en estado");
  assert(caseBothLateAndEarly.lateMinutes === 20, "Registra lateMinutes = 20");
  assert(caseBothLateAndEarly.earlyLeaveMinutes === 10, "Registra earlyLeaveMinutes = 10");

  // Caso 2.7: Marcaje impar / incompleto (solo IN, sin salida al cierre del día)
  const caseIncomplete = evaluateAttendanceDay(
    "2026-11-06",
    [{ type: "IN", punchedAt: new Date("2026-11-06T13:00:00.000Z") }],
    schedule8to17,
    [],
    defaultPolicy,
    false,
    true
  );
  assert(caseIncomplete.status === "INCOMPLETO", "Solo entrada sin salida al cierre resulta en INCOMPLETO");

  // Caso 2.8A: Día abierto en la mañana sin marcajes con horario -> PENDIENTE (Punto 3)
  const casePendingMorning = evaluateAttendanceDay(
    "2026-11-06",
    [],
    schedule8to17,
    [],
    defaultPolicy,
    false,
    false // Día abierto (isClosed = false)
  );
  assert(casePendingMorning.status === "PENDIENTE", "Día abierto por la mañana sin marcajes resulta en PENDIENTE (no ausencia)");

  // Caso 2.8B: Cero marcajes en día cerrado con horario esperado -> AUSENTE al cierre
  const caseAbsent = evaluateAttendanceDay(
    "2026-11-06",
    [],
    schedule8to17,
    [],
    defaultPolicy,
    false,
    true // Día cerrado (isClosed = true)
  );
  assert(caseAbsent.status === "AUSENTE", "Cero marcajes con horario esperado resulta en AUSENTE al cierre");

  // Caso 2.9: Día no laborable institucional
  const caseNonWorking = evaluateAttendanceDay(
    "2026-11-06",
    [],
    schedule8to17,
    [],
    defaultPolicy,
    true,
    true
  );
  assert(caseNonWorking.status === "NO_LABORABLE", "Día en catálogo de no laborables resulta en NO_LABORABLE");

  // Caso 2.10A: Permiso que cubre toda la jornada (08:00 a 17:00 Lima)
  const fullDayLeave: LeaveInput = {
    id: "leave-full",
    startDate: new Date("2026-11-06T13:00:00.000Z"), // 08:00 Lima
    endDate: new Date("2026-11-06T22:00:00.000Z"),   // 17:00 Lima
    reason: "Licencia de jornada completa",
  };
  const caseFullLeave = evaluateAttendanceDay(
    "2026-11-06",
    [],
    schedule8to17,
    [fullDayLeave],
    defaultPolicy,
    false,
    false // día abierto
  );
  assert(caseFullLeave.status === "PERMISO", "Permiso que cubre toda la jornada figura con estado PERMISO");
  assert(caseFullLeave.leaveId === "leave-full", "Asocia el leaveId del permiso completo");

  // Caso 2.10B: Permiso parcial (08:00 a 10:00 Lima) con jornada 08:00 a 17:00 en día abierto (Punto 2)
  const partialMorningLeave: LeaveInput = {
    id: "leave-partial",
    startDate: new Date("2026-11-06T13:00:00.000Z"), // 08:00 Lima
    endDate: new Date("2026-11-06T15:00:00.000Z"),   // 10:00 Lima
    reason: "Permiso médico parcial",
  };
  const casePartialLeave = evaluateAttendanceDay(
    "2026-11-06",
    [],
    schedule8to17,
    [partialMorningLeave],
    defaultPolicy,
    false,
    false // día abierto
  );
  assert(casePartialLeave.status === "PENDIENTE", "Permiso parcial (08:00 a 10:00) deja al colaborador en PENDIENTE para el tramo restante");
  assert(casePartialLeave.applicableStart === "10:00", "Tramo restante aplicable inicia a las 10:00", `actual: ${casePartialLeave.applicableStart}`);
  assert(casePartialLeave.applicableEnd === "17:00", "Tramo restante aplicable finaliza a las 17:00", `actual: ${casePartialLeave.applicableEnd}`);

  // Caso 2.10C: Deshacer la única entrada de un día programado y abierto (Punto 1)
  // Al anularse la entrada, la lista de marcajes vigentes queda vacía
  const caseAfterUndoSinglePunch = evaluateAttendanceDay(
    "2026-11-06",
    [], // Lista de marcajes vigentes tras el deshacer
    schedule8to17,
    [],
    defaultPolicy,
    false,
    false // día abierto
  );
  assert(caseAfterUndoSinglePunch.status === "PENDIENTE", "Deshacer la única entrada de un día abierto vuelve el estado a PENDIENTE de marcar");
  assert(caseAfterUndoSinglePunch.workedMinutes === 0, "workedMinutes vuelve a 0 tras deshacer");

  // Caso 2.11: Colaborador sin horario configurado para este día
  const caseNoSchedule = evaluateAttendanceDay(
    "2026-11-06",
    [
      { type: "IN", punchedAt: new Date("2026-11-06T14:00:00.000Z") },
      { type: "OUT", punchedAt: new Date("2026-11-06T18:00:00.000Z") },
    ],
    [],
    [],
    defaultPolicy,
    false,
    true
  );
  assert(caseNoSchedule.status === "SIN_HORARIO", "Marcaje en día sin horario resulta en SIN_HORARIO");
  assert(caseNoSchedule.workedMinutes === 240, "Calcula minutos trabajados aunque sea SIN_HORARIO (4h = 240m)");

  // Caso 2.12: Colaborador sin horario configurado y sin marcajes -> SIN_HORARIO (no ausente)
  const caseNoScheduleNoPunch = evaluateAttendanceDay(
    "2026-11-06",
    [],
    [],
    [],
    defaultPolicy,
    false,
    false
  );
  assert(caseNoScheduleNoPunch.status === "SIN_HORARIO", "Persona sin horario y sin marcaje resulta en SIN_HORARIO (no cuenta como ausencia)");

  // ----------------------------------------------------
  // TEST GRUPO 3: Generación de Reportes Excel y PDF
  // ----------------------------------------------------
  console.log("\n3. Pruebas de Generación de Reportes Exportables:");

  const sampleReportData: AttendanceMonthlyReport = {
    month: "2026-11",
    generatedAt: new Date().toISOString(),
    generatedBy: "Administrador del Sistema",
    totals: {
      totalEmployees: 1,
      totalScheduledDays: 22,
      totalAttendedDays: 21,
      totalLateDays: 1,
      totalAbsentDays: 0,
      totalJustifiedDays: 1,
      totalWorkedHours: 176,
    },
    people: [
      {
        userId: "user-1",
        fullName: "Carlos Mendoza",
        dni: "12345678",
        roles: ["PSICOLOGO"],
        scheduledDays: 22,
        attendedDays: 21,
        punctualDays: 20,
        lateDays: 1,
        totalLateMinutes: 15,
        earlyLeaveDays: 0,
        totalEarlyLeaveMinutes: 0,
        absentDays: 0,
        justifiedDays: 1,
        leaveDays: 0,
        incompleteDays: 0,
        workedMinutes: 10560,
        expectedMinutes: 10560,
      },
    ],
    days: [
      {
        id: "day-1",
        userId: "user-1",
        fullName: "Carlos Mendoza",
        dni: "12345678",
        date: "2026-11-01",
        expectedStart: "08:00",
        expectedEnd: "17:00",
        expectedMinutes: 540,
        firstIn: new Date("2026-11-01T13:00:00.000Z"),
        lastOut: new Date("2026-11-01T22:00:00.000Z"),
        workedMinutes: 540,
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        status: "PUNTUAL",
        isJustified: false,
        justification: null,
      },
      {
        id: "day-2",
        userId: "user-1",
        fullName: "Carlos Mendoza",
        dni: "12345678",
        date: "2026-11-02",
        expectedStart: "08:00",
        expectedEnd: "17:00",
        expectedMinutes: 540,
        firstIn: new Date("2026-11-02T13:15:00.000Z"),
        lastOut: new Date("2026-11-02T22:00:00.000Z"),
        workedMinutes: 525,
        lateMinutes: 15,
        earlyLeaveMinutes: 0,
        status: "TARDANZA",
        isJustified: true,
        justification: "Tráfico en la vía principal",
      },
    ],
  };

  const excelBuffer = await renderAttendanceReportExcel(sampleReportData);
  assert(Buffer.isBuffer(excelBuffer) && excelBuffer.length > 1000, "Reporte Excel (.xlsx) generado exitosamente con tamaño > 1KB");
  assert(
    excelBuffer[0] === 0x50 && excelBuffer[1] === 0x4b && excelBuffer[2] === 0x03 && excelBuffer[3] === 0x04,
    "Archivo Excel contiene firma de archivo OOXML (.xlsx) válida"
  );

  const pdfBuffer = await renderAttendanceReportPdf(sampleReportData);
  assert(Buffer.isBuffer(pdfBuffer) && pdfBuffer.length > 1000, "Reporte PDF (.pdf) generado exitosamente con tamaño > 1KB");
  assert(
    pdfBuffer.toString("utf8", 0, 4) === "%PDF",
    "Archivo PDF contiene firma '%PDF' válida"
  );

  // ----------------------------------------------------
  // RESUMEN FINAL
  // ----------------------------------------------------
  console.log(`\n=== RESUMEN: ${passed} PRUEBAS PASADAS, ${failed} FALLIDAS ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Error fatal ejecutando pruebas:", err);
  process.exit(1);
});
