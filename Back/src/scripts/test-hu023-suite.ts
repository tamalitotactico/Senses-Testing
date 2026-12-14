import prisma from "../lib/prisma";
import {
  determineShift,
  blockMatchesShiftFilter,
  detectScheduleConflicts,
  computeBlockLeaveStatus,
  formatToLimaISO,
  SHIFT_CUTOFF_STR,
  getConsolidatedDailyMatrixService,
  getConsolidatedWeeklyMatrixService,
  getOfficeDailyDetailService,
  exportConsolidatedDailyMatrixService,
} from "../features/workSchedules/service";
import assert from "assert";

async function runAcceptanceTests() {
  console.log("===============================================================");
  console.log("EJECUTANDO BATERÍA DE PRUEBAS DE ACEPTACIÓN HU-0023");
  console.log("===============================================================\n");

  let passed = 0;
  let total = 0;

  function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      const res = fn();
      if (res instanceof Promise) {
        return res
          .then(() => {
            console.log(`  ✓ [TEST ${total}] ${name}`);
            passed++;
          })
          .catch((err) => {
            console.error(`  ✗ [TEST ${total}] ${name}`);
            console.error(err);
            process.exitCode = 1;
          });
      } else {
        console.log(`  ✓ [TEST ${total}] ${name}`);
        passed++;
      }
    } catch (err) {
      console.error(`  ✗ [TEST ${total}] ${name}`);
      console.error(err);
      process.exitCode = 1;
    }
  }

  console.log("--- SECCIÓN 1: PRUEBAS UNITARIAS DE REGLAS DE TURNOS Y CONFLICTOS ---");

  // Prueba 8: Bloque que termina a las 14:00: mañana.
  test("8. Bloque que termina a las 14:00 se clasifica como MORNING ('Mañana')", () => {
    const res = determineShift(8, 0, 14, 0);
    assert.strictEqual(res.shift, "MORNING");
    assert.strictEqual(res.shiftLabel, "Mañana");
  });

  // Prueba 9: Bloque que empieza a las 14:00: tarde.
  test("9. Bloque que empieza a las 14:00 se clasifica como AFTERNOON ('Tarde')", () => {
    const res = determineShift(14, 0, 18, 0);
    assert.strictEqual(res.shift, "AFTERNOON");
    assert.strictEqual(res.shiftLabel, "Tarde");
  });

  // Prueba 10 & 12: Bloque 10:00–18:00: cruza corte, etiqueta "Mañana y tarde", incluido en ambos filtros
  test("10 & 12. Bloque 10:00–18:00 es FULL_DAY ('Mañana y tarde') y coincide con MORNING y AFTERNOON", () => {
    const res = determineShift(10, 0, 18, 0);
    assert.strictEqual(res.shift, "FULL_DAY");
    assert.strictEqual(res.shiftLabel, "Mañana y tarde");

    assert.strictEqual(blockMatchesShiftFilter(10, 0, 18, 0, "MORNING"), true);
    assert.strictEqual(blockMatchesShiftFilter(10, 0, 18, 0, "AFTERNOON"), true);
    assert.strictEqual(blockMatchesShiftFilter(10, 0, 18, 0, "ALL"), true);
  });

  test("Turnos límite: 13:30–14:30 cruza corte y es 'Mañana y tarde'", () => {
    const res = determineShift(13, 30, 14, 30);
    assert.strictEqual(res.shift, "FULL_DAY");
    assert.strictEqual(res.shiftLabel, "Mañana y tarde");
    assert.strictEqual(blockMatchesShiftFilter(13, 30, 14, 30, "MORNING"), true);
    assert.strictEqual(blockMatchesShiftFilter(13, 30, 14, 30, "AFTERNOON"), true);
  });

  // Prueba 4: Bloques consecutivos 08:00–10:00 y 10:00–12:00: no hay conflicto
  test("4. Bloques consecutivos (08:00-10:00 y 10:00-12:00) no son conflicto", () => {
    const b1 = {
      id: "b1",
      officeId: "off-1",
      startTime: new Date("1970-01-01T08:00:00.000Z"),
      endTime: new Date("1970-01-01T10:00:00.000Z"),
    };
    const b2 = {
      id: "b2",
      officeId: "off-1",
      startTime: new Date("1970-01-01T10:00:00.000Z"),
      endTime: new Date("1970-01-01T12:00:00.000Z"),
    };

    assert.strictEqual(detectScheduleConflicts(b1, [b1, b2]), false);
    assert.strictEqual(detectScheduleConflicts(b2, [b1, b2]), false);
  });

  // Prueba 5: Mismo horario en consultorios distintos: no hay conflicto
  test("5. Mismo horario en consultorios distintos no genera conflicto", () => {
    const b1 = {
      id: "b1",
      officeId: "off-1",
      startTime: new Date("1970-01-01T08:00:00.000Z"),
      endTime: new Date("1970-01-01T12:00:00.000Z"),
    };
    const b2 = {
      id: "b2",
      officeId: "off-2",
      startTime: new Date("1970-01-01T08:00:00.000Z"),
      endTime: new Date("1970-01-01T12:00:00.000Z"),
    };

    assert.strictEqual(detectScheduleConflicts(b1, [b1, b2]), false);
  });

  // Comparación independiente de fechas arbitrarias en BD
  test("Conflictos recurrentes comparan UTC minutos independientemente de fecha arbitraria", () => {
    const b1 = {
      id: "b1",
      officeId: "off-1",
      startTime: new Date("2024-01-01T08:00:00.000Z"),
      endTime: new Date("2024-01-01T12:00:00.000Z"),
    };
    const b2 = {
      id: "b2",
      officeId: "off-1",
      startTime: new Date("2026-10-25T10:00:00.000Z"), // fecha distinta en BD
      endTime: new Date("2026-10-25T13:00:00.000Z"),
    };

    assert.strictEqual(detectScheduleConflicts(b1, [b1, b2]), true);
    assert.strictEqual(detectScheduleConflicts(b2, [b1, b2]), true);
  });

  console.log("\n--- SECCIÓN 2: PRUEBAS DE COBERTURA DE PERMISOS PARCIALES Y TOTALES ---");

  // Prueba 13: Bloque 08:00–12:00 con permiso 09:00–10:00: permiso parcial
  test("13. Bloque 08:00–12:00 con permiso 09:00–10:00 resulta PARTIALLY_ON_LEAVE con leaveIntervals", () => {
    const leaves = [
      {
        userId: "user-1",
        startDate: new Date("2026-10-19T09:00:00.000-05:00"),
        endDate: new Date("2026-10-19T10:00:00.000-05:00"),
        reason: "Cita personal",
      },
    ];
    const res = computeBlockLeaveStatus("2026-10-19", "08:00", "12:00", "user-1", leaves);
    assert.strictEqual(res.status, "PARTIALLY_ON_LEAVE");
    assert.strictEqual(res.statusLabel, "Permiso parcial");
    assert.strictEqual(res.leaveReason, "Permiso / Licencia aprobada");
    assert.strictEqual(res.leaveIntervals.length, 1);
    assert.strictEqual(res.leaveIntervals[0].startAt, "2026-10-19T09:00:00-05:00");
    assert.strictEqual(res.leaveIntervals[0].endAt, "2026-10-19T10:00:00-05:00");
  });

  // Prueba 14: Mismo bloque con permiso 08:00–12:00: ausencia total
  test("14. Bloque 08:00–12:00 con permiso 08:00–12:00 resulta ON_LEAVE", () => {
    const leaves = [
      {
        userId: "user-1",
        startDate: new Date("2026-10-19T08:00:00.000-05:00"),
        endDate: new Date("2026-10-19T12:00:00.000-05:00"),
        reason: "Descanso médico",
      },
    ];
    const res = computeBlockLeaveStatus("2026-10-19", "08:00", "12:00", "user-1", leaves);
    assert.strictEqual(res.status, "ON_LEAVE");
    assert.strictEqual(res.statusLabel, "En Permiso");
    assert.strictEqual(res.leaveReason, "Permiso / Licencia aprobada");
    assert.strictEqual(res.leaveIntervals.length, 1);
  });

  // Prueba 15: Permiso que empieza a las 12:00: no afecta al bloque 08:00–12:00
  test("15. Permiso que inicia exactamente al terminar el bloque (12:00) no lo afecta (PROGRAMMED)", () => {
    const leaves = [
      {
        userId: "user-1",
        startDate: new Date("2026-10-19T12:00:00.000-05:00"),
        endDate: new Date("2026-10-19T14:00:00.000-05:00"),
        reason: null,
      },
    ];
    const res = computeBlockLeaveStatus("2026-10-19", "08:00", "12:00", "user-1", leaves);
    assert.strictEqual(res.status, "PROGRAMMED");
    assert.strictEqual(res.statusLabel, "Programado");
    assert.strictEqual(res.leaveReason, null);
    assert.strictEqual(res.leaveIntervals.length, 0);
  });

  // Prueba 16: Permiso matinal y otro bloque 15:00–18:00: el segundo permanece programado
  test("16. Permiso matinal no afecta bloque vespertino (15:00–18:00)", () => {
    const leaves = [
      {
        userId: "user-1",
        startDate: new Date("2026-10-19T09:00:00.000-05:00"),
        endDate: new Date("2026-10-19T11:00:00.000-05:00"),
      },
    ];
    const res = computeBlockLeaveStatus("2026-10-19", "15:00", "18:00", "user-1", leaves);
    assert.strictEqual(res.status, "PROGRAMMED");
    assert.strictEqual(res.leaveIntervals.length, 0);
  });

  // Prueba 17: Varios permisos contiguos que juntos cubren todo el bloque: ausencia total
  test("17. Múltiples permisos contiguos que cubren todo el bloque resultan en ON_LEAVE", () => {
    const leaves = [
      {
        userId: "user-1",
        startDate: new Date("2026-10-19T08:00:00.000-05:00"),
        endDate: new Date("2026-10-19T10:00:00.000-05:00"),
      },
      {
        userId: "user-1",
        startDate: new Date("2026-10-19T10:00:00.000-05:00"),
        endDate: new Date("2026-10-19T12:00:00.000-05:00"),
      },
    ];
    const res = computeBlockLeaveStatus("2026-10-19", "08:00", "12:00", "user-1", leaves);
    assert.strictEqual(res.status, "ON_LEAVE");
    assert.strictEqual(res.leaveIntervals.length, 1); // Unificado
    assert.strictEqual(res.leaveIntervals[0].startAt, "2026-10-19T08:00:00-05:00");
    assert.strictEqual(res.leaveIntervals[0].endAt, "2026-10-19T12:00:00-05:00");
  });

  // Prueba 18: Permisos superpuestos: cobertura sin duplicación
  test("18. Permisos superpuestos (08:30-10:00 y 09:30-11:00) se fusionan sin duplicar", () => {
    const leaves = [
      {
        userId: "user-1",
        startDate: new Date("2026-10-19T08:30:00.000-05:00"),
        endDate: new Date("2026-10-19T10:00:00.000-05:00"),
      },
      {
        userId: "user-1",
        startDate: new Date("2026-10-19T09:30:00.000-05:00"),
        endDate: new Date("2026-10-19T11:00:00.000-05:00"),
      },
    ];
    const res = computeBlockLeaveStatus("2026-10-19", "08:00", "12:00", "user-1", leaves);
    assert.strictEqual(res.status, "PARTIALLY_ON_LEAVE");
    assert.strictEqual(res.leaveIntervals.length, 1);
    assert.strictEqual(res.leaveIntervals[0].startAt, "2026-10-19T08:30:00-05:00");
    assert.strictEqual(res.leaveIntervals[0].endAt, "2026-10-19T11:00:00-05:00");
  });

  // Prueba 19: Permiso que atraviesa medianoche se recorta al bloque consultado
  test("19. Permiso que atraviesa medianoche se recorta a la fecha y bloque", () => {
    const leaves = [
      {
        userId: "user-1",
        startDate: new Date("2026-10-18T22:00:00.000-05:00"),
        endDate: new Date("2026-10-19T10:00:00.000-05:00"),
      },
    ];
    const res = computeBlockLeaveStatus("2026-10-19", "08:00", "12:00", "user-1", leaves);
    assert.strictEqual(res.status, "PARTIALLY_ON_LEAVE");
    assert.strictEqual(res.leaveIntervals[0].startAt, "2026-10-19T08:00:00-05:00");
    assert.strictEqual(res.leaveIntervals[0].endAt, "2026-10-19T10:00:00-05:00");
  });

  // Prueba 20: Motivo sensible almacenado mantiene texto genérico
  test("20. Motivo clínico/confidencial almacenado se oculta y devuelve texto genérico", () => {
    const leaves = [
      {
        userId: "user-1",
        startDate: new Date("2026-10-19T09:00:00.000-05:00"),
        endDate: new Date("2026-10-19T10:00:00.000-05:00"),
        reason: "Cáncer - Tratamiento oncológico confidencial",
      },
    ];
    const res = computeBlockLeaveStatus("2026-10-19", "08:00", "12:00", "user-1", leaves);
    assert.strictEqual(res.leaveReason, "Permiso / Licencia aprobada");
    assert(!JSON.stringify(res).includes("oncológico"));
  });

  // Prueba 21: Permiso de día completo afecta el día correcto
  test("21. Permiso de día completo (00:00 a 23:59:59.999 en Lima) cubre el bloque", () => {
    const leaves = [
      {
        userId: "user-1",
        startDate: new Date("2026-10-19T00:00:00.000-05:00"),
        endDate: new Date("2026-10-19T23:59:59.999-05:00"),
      },
    ];
    const res = computeBlockLeaveStatus("2026-10-19", "08:00", "12:00", "user-1", leaves);
    assert.strictEqual(res.status, "ON_LEAVE");
  });

  console.log("\n--- SECCIÓN 3: PRUEBAS DE INTEGRACIÓN CON BASE DE DATOS (HU-0023 COMPLETA) ---");

  // Configuración de datos de prueba en la base de datos
  const testDate = "2026-10-19"; // Lunes (MONDAY)
  const loc = await prisma.location.findFirst({ where: { isActive: true } });
  assert(loc, "Se requiere al menos una sede activa en BD");

  // Crear o reutilizar consultorio de pruebas
  const officeTest = await prisma.office.create({
    data: {
      name: `Consultorio Test HU23-${Date.now()}`,
      capacity: 2,
      type: "CONSULTATION",
      locationId: loc.id,
      isActive: true,
    },
  });

  // Crear 2 psicólogos de prueba: Ana y Luis
  const psychRole = await prisma.role.findFirst({ where: { name: "PSYCHOLOGIST" } });
  assert(psychRole, "Rol PSYCHOLOGIST requerido en BD");

  const timestamp = Date.now();
  const ana = await prisma.user.create({
    data: {
      firstName: "Ana",
      lastName: `TestHU23-${timestamp}`,
      email: `ana_${timestamp}@test.com`,
      dni: `9${String(timestamp).slice(-7)}`,
      password: "dummy",
      isActive: true,
      roles: { create: { roleId: psychRole.id } },
    },
  });

  const luis = await prisma.user.create({
    data: {
      firstName: "Luis",
      lastName: `TestHU23-${timestamp}`,
      email: `luis_${timestamp}@test.com`,
      dni: `8${String(timestamp).slice(-7)}`,
      password: "dummy",
      isActive: true,
      roles: { create: { roleId: psychRole.id } },
    },
  });

  // Asignar horarios solapados en officeTest:
  // Ana: 08:00 - 12:00 (UTC)
  // Luis: 10:00 - 13:00 (UTC)
  const schedAna = await prisma.workSchedule.create({
    data: {
      userId: ana.id,
      officeId: officeTest.id,
      day: "MONDAY",
      startTime: new Date("1970-01-01T08:00:00.000Z"),
      endTime: new Date("1970-01-01T12:00:00.000Z"),
    },
  });

  const schedLuis = await prisma.workSchedule.create({
    data: {
      userId: luis.id,
      officeId: officeTest.id,
      day: "MONDAY",
      startTime: new Date("1970-01-01T10:00:00.000Z"),
      endTime: new Date("1970-01-01T13:00:00.000Z"),
    },
  });

  // Agregar permiso parcial a Ana de 09:00 a 10:00 en fecha 2026-10-19
  const leaveAna = await prisma.employeeLeave.create({
    data: {
      userId: ana.id,
      startDate: new Date("2026-10-19T09:00:00.000-05:00"),
      endDate: new Date("2026-10-19T10:00:00.000-05:00"),
      reason: "Permiso personal",
      isActive: true,
    },
  });

  try {
    // Prueba 1: Sin filtro de psicólogo, ambos tienen conflicto
    await test("1. Consulta general: Ana y Luis presentan isConflict: true", async () => {
      const res = await getConsolidatedDailyMatrixService({
        locationId: loc.id,
        date: testDate,
      });

      const anaBlock = res.blocks.find((b) => b.scheduleId === schedAna.id);
      const luisBlock = res.blocks.find((b) => b.scheduleId === schedLuis.id);

      assert(anaBlock, "Bloque de Ana debe existir");
      assert(luisBlock, "Bloque de Luis debe existir");

      assert.strictEqual(anaBlock.isConflict, true, "Ana debe tener isConflict: true");
      assert.strictEqual(luisBlock.isConflict, true, "Luis debe tener isConflict: true");
    });

    // Prueba 2: Filtrar al primero (Ana): su conflicto sigue siendo true
    await test("2. Filtrar por Ana: su conflicto SIGUE siendo true y solo ella aparece", async () => {
      const res = await getConsolidatedDailyMatrixService({
        locationId: loc.id,
        date: testDate,
        psychologistId: ana.id,
      });

      // Solo bloques de Ana
      assert(res.blocks.every((b) => b.psychologistId === ana.id), "Solo deben figurar bloques de Ana");
      const anaBlock = res.blocks.find((b) => b.scheduleId === schedAna.id);
      assert(anaBlock, "Bloque de Ana debe figurar");

      assert.strictEqual(anaBlock.isConflict, true, "isConflict de Ana debe mantenerse en true");
      assert.strictEqual(res.summary.professionalsCount, 1, "professionalsCount debe ser 1");
      assert.strictEqual(res.summary.blocksCount, 1, "blocksCount debe ser 1");
      assert.strictEqual(res.summary.conflictBlocksCount, 1, "conflictBlocksCount debe ser 1");
    });

    // Prueba 3: Filtrar al segundo (Luis): también mantiene true
    await test("3. Filtrar por Luis: su conflicto también se conserva en true", async () => {
      const res = await getConsolidatedDailyMatrixService({
        locationId: loc.id,
        date: testDate,
        psychologistId: luis.id,
      });

      assert(res.blocks.every((b) => b.psychologistId === luis.id));
      const luisBlock = res.blocks.find((b) => b.scheduleId === schedLuis.id);
      assert(luisBlock);
      assert.strictEqual(luisBlock.isConflict, true, "isConflict de Luis debe mantenerse en true");
    });

    // Prueba 6: El resumen filtrado cuenta solo los bloques visibles sin perder advertencias
    await test("6. El resumen filtrado refleja bloques visibles preservando advertencias de conflicto", async () => {
      const res = await getConsolidatedDailyMatrixService({
        locationId: loc.id,
        date: testDate,
        psychologistId: ana.id,
      });

      assert.strictEqual(res.summary.blocksCount, 1);
      assert.strictEqual(res.summary.conflictBlocksCount, 1);
      assert.strictEqual(res.summary.partiallyOnLeaveBlocksCount, 1);
      assert.strictEqual(res.summary.programmedBlocksCount, 0);
      assert.strictEqual(res.summary.onLeaveBlocksCount, 0);
    });

    // Prueba 7: Filtro de turno no elimina advertencias de solapamiento
    await test("7. El filtro por turno no elimina advertencias de solapamiento existentes", async () => {
      const res = await getConsolidatedDailyMatrixService({
        locationId: loc.id,
        date: testDate,
        shift: "MORNING",
      });

      const anaBlock = res.blocks.find((b) => b.scheduleId === schedAna.id);
      assert(anaBlock);
      assert.strictEqual(anaBlock.isConflict, true);
    });

    // Prueba 11: Consulta sin filtro no duplica bloques cruzados en blocksCount
    await test("11. Consulta sin filtro cuenta bloques una sola vez en blocksCount", async () => {
      const res = await getConsolidatedDailyMatrixService({
        locationId: loc.id,
        date: testDate,
      });
      assert.strictEqual(res.summary.blocksCount, res.blocks.length);
    });

    // Prueba 22: Contadores de programados, parciales y ausentes suman blocksCount
    await test("22. Contadores (programmed + partiallyOnLeave + onLeave) suman exactamente blocksCount", async () => {
      const res = await getConsolidatedDailyMatrixService({
        locationId: loc.id,
        date: testDate,
      });

      const { blocksCount, programmedBlocksCount, partiallyOnLeaveBlocksCount, onLeaveBlocksCount } =
        res.summary;
      assert.strictEqual(
        programmedBlocksCount + partiallyOnLeaveBlocksCount + onLeaveBlocksCount,
        blocksCount,
        "La suma de programados, parciales y en permiso debe ser igual a blocksCount"
      );
    });

    // Prueba de respuesta de permiso parcial en formato JSON
    await test("Contrato de respuesta incluye leaveIntervals, shiftCutoff y timeZone", async () => {
      const res = await getConsolidatedDailyMatrixService({
        locationId: loc.id,
        date: testDate,
        psychologistId: ana.id,
      });

      assert.strictEqual(res.timeZone, "America/Lima");
      assert.strictEqual(res.shiftCutoff, "14:00");
      const anaBlock = res.blocks[0];
      assert.strictEqual(anaBlock.status, "PARTIALLY_ON_LEAVE");
      assert.strictEqual(anaBlock.statusLabel, "Permiso parcial");
      assert.strictEqual(anaBlock.leaveReason, "Permiso / Licencia aprobada");
      assert(Array.isArray(anaBlock.leaveIntervals));
      assert.strictEqual(anaBlock.leaveIntervals.length, 1);
      assert.strictEqual(anaBlock.leaveIntervals[0].startAt, "2026-10-19T09:00:00-05:00");
      assert.strictEqual(anaBlock.leaveIntervals[0].endAt, "2026-10-19T10:00:00-05:00");
    });

    // Prueba de exportación CSV y Excel
    await test("Exportación CSV incluye columna Intervalos Permiso y refleja conflicto y permisos", async () => {
      const csvExport = await exportConsolidatedDailyMatrixService({
        locationId: loc.id,
        date: testDate,
        psychologistId: ana.id,
        format: "csv",
      });

      assert.strictEqual(csvExport.format, "csv");
      assert(csvExport.content.includes("Intervalos Permiso"));
      assert(csvExport.content.includes("09:00 - 10:00"));
      assert(csvExport.content.includes("Permiso parcial"));
      assert(csvExport.content.includes("Sí")); // Conflicto Sí
    });

    // Prueba de detalle de consultorio
    await test("getOfficeDailyDetailService refleja bloques con leaveIntervals y conflicto", async () => {
      const detail = await getOfficeDailyDetailService({
        params: { officeId: officeTest.id },
        query: { date: testDate },
      });

      assert.strictEqual(detail.blocks.length, 2);
      const anaB = detail.blocks.find((b) => b.psychologistId === ana.id);
      assert(anaB);
      assert.strictEqual(anaB.isConflict, true);
      assert.strictEqual(anaB.status, "PARTIALLY_ON_LEAVE");
      assert.strictEqual(anaB.leaveIntervals.length, 1);
    });

    // Prueba de matriz semanal
    await test("getConsolidatedWeeklyMatrixService incluye leaveIntervals y detecta conflictos", async () => {
      const weekly = await getConsolidatedWeeklyMatrixService({
        locationId: loc.id,
        weekStartDate: "2026-10-19",
        psychologistId: ana.id,
      });

      assert.strictEqual(weekly.shiftCutoff, "14:00");
      const officeData = weekly.offices.find((o) => o.officeId === officeTest.id);
      assert(officeData);
      const mondayBlocks = officeData.days["MONDAY"].blocks;
      assert.strictEqual(mondayBlocks.length, 1);
      assert.strictEqual(mondayBlocks[0].isConflict, true);
      assert.strictEqual(mondayBlocks[0].status, "PARTIALLY_ON_LEAVE");
    });

  } finally {
    // Limpieza de datos de prueba
    console.log("\nLimpiando datos de prueba...");
    await prisma.employeeLeave.deleteMany({ where: { id: leaveAna.id } });
    await prisma.workSchedule.deleteMany({ where: { id: { in: [schedAna.id, schedLuis.id] } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: [ana.id, luis.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [ana.id, luis.id] } } });
    await prisma.office.deleteMany({ where: { id: officeTest.id } });
    await prisma.$disconnect();
    console.log("Datos de prueba limpiados correctamente.");
  }

  console.log("\n===============================================================");
  console.log(`RESULTADO FINAL: ${passed}/${total} PRUEBAS PASADAS CON ÉXITO.`);
  console.log("===============================================================");
}

runAcceptanceTests().catch((err) => {
  console.error("Error crítico ejecutando suite de pruebas:", err);
  process.exit(1);
});
