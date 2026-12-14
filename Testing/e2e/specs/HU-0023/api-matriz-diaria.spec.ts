import { test, expect } from "@playwright/test"
import { apiAs } from "../../support/api"
import { userIdByEmail } from "../../support/data"
import {
  ENDPOINTS,
  addDays,
  bloqueDe,
  consultar,
  lunes,
  matrizDiaria,
  nuevaSede,
  nuevoConsultorio,
  nuevoHorario,
  nuevoUsuario,
  setSedeActiva,
  type Consultorio,
  type Sede,
  type Usuario,
} from "../../support/horarios"

/**
 * Catálogo de Pruebas — HU-0023 (Vista consolidada de horarios de psicólogos por sede)
 * Módulos A (acceso), B (validación), C (contenido diario) y D (turnos, filtros y resumen).
 * Backend real. Cada bloque `describe` arma su propia sede con datos creados por la prueba.
 */
const L = lunes(6) // lunes de referencia (futuro)

test.describe("HU-0023 — Acceso por rol (A)", () => {
  let sede: Sede
  let office: Consultorio
  test.beforeAll(async () => {
    sede = await nuevaSede()
    office = await nuevoConsultorio(sede.id, "A-101")
    await nuevoHorario((await nuevoUsuario("Acceso")).id, office.id, "MONDAY", "08:00", "12:00")
  })
  const endpoints = () => [
    { name: "matriz diaria", path: ENDPOINTS.diaria, params: { locationId: sede.id, date: L } },
    { name: "matriz semanal", path: ENDPOINTS.semanal, params: { locationId: sede.id, weekStartDate: L } },
    { name: "filtros", path: ENDPOINTS.filtros, params: { locationId: sede.id } },
    { name: "exportación", path: ENDPOINTS.exportar, params: { locationId: sede.id, date: L, format: "csv" } },
    { name: "detalle de consultorio", path: ENDPOINTS.detalle(office.id), params: { date: L } },
  ]

  test("TCN-PE-HOR-ADM-001 — Admisión consulta los 5 endpoints de la vista consolidada (CA7)", async () => {
    for (const e of endpoints()) {
      const r = await consultar("admission", e.path, e.params)
      expect(r.status, `${e.name}: ${r.text.slice(0, 200)}`).toBe(200)
    }
  })

  for (const role of ["admin", "hr"] as const) {
    test(`TCN-PE-HOR-ADM-002 — el rol ${role} también puede consultar la vista consolidada (CA7)`, async () => {
      for (const e of endpoints()) {
        expect((await consultar(role, e.path, e.params)).status, e.name).toBe(200)
      }
    })
  }

  for (const role of ["psychologist", "cashier", "internal"] as const) {
    test(`TCN-PE-HOR-ADM-003 — el rol ${role} recibe 403 en los 5 endpoints (CA7)`, async () => {
      for (const e of endpoints()) {
        expect((await consultar(role, e.path, e.params)).status, e.name).toBe(403)
      }
    })
  }

  test("TCN-PE-HOR-ADM-004 — sin sesión los 5 endpoints responden 401", async () => {
    for (const e of endpoints()) {
      expect((await consultar(null, e.path, e.params)).status, e.name).toBe(401)
    }
  })

  test("TCN-PE-HOR-ADM-005 — la vista es de solo lectura: Admisión no crea ni edita horarios", async () => {
    const api = await apiAs("admission")
    const user = await nuevoUsuario("SoloLectura")
    const created = await api.post("/api/v1/work-schedules", {
      data: { day: "MONDAY", startTime: "1970-01-01T13:00:00.000Z", endTime: "1970-01-01T14:00:00.000Z", userId: user.id, officeId: office.id },
    })
    expect(created.status(), "POST /work-schedules").toBe(403)
    const scheduleId = await nuevoHorario(user.id, office.id, "TUESDAY", "08:00", "09:00")
    const updated = await api.put(`/api/v1/work-schedules/${scheduleId}`, { data: { endTime: "1970-01-01T10:00:00.000Z" } })
    expect(updated.status(), "PUT /work-schedules/:id").toBe(403)
  })
})

test.describe("HU-0023 — Validación de parámetros (B)", () => {
  let sede: Sede
  test.beforeAll(async () => {
    sede = await nuevaSede()
    await nuevoHorario((await nuevoUsuario("Valida")).id, (await nuevoConsultorio(sede.id, "B-101")).id, "TUESDAY", "08:00", "12:00")
  })

  test("TCN-PE-HOR-ADM-006 — sede inexistente responde 404 'Sede no encontrada'", async () => {
    const r = await consultar("admission", ENDPOINTS.diaria, { locationId: "00000000-0000-4000-8000-000000000000", date: L })
    expect(r.status).toBe(404)
    expect(r.body?.message).toMatch(/sede no encontrada/i)
  })

  test("TCN-PE-HOR-ADM-007 — sede inactiva responde 400", async () => {
    const inactive = await nuevaSede()
    await setSedeActiva(inactive.id, false)
    const r = await consultar("admission", ENDPOINTS.diaria, { locationId: inactive.id, date: L })
    expect(r.status).toBe(400)
    expect(r.body?.message).toMatch(/inactiva/i)
  })

  for (const date of ["2026-02-30", "2026-13-01", "2027-02-29", "hoy", "2026/11/16", "16-11-2026", ""]) {
    test(`TCN-PE-HOR-ADM-008 — fecha inválida "${date}" responde 400`, async () => {
      expect((await consultar("admission", ENDPOINTS.diaria, { locationId: sede.id, date })).status).toBe(400)
    })
  }

  test("TCN-PE-HOR-ADM-008 — 29/02 de un año bisiesto (2028) es válido y se resuelve como martes", async () => {
    const matriz = await matrizDiaria({ locationId: sede.id, date: "2028-02-29" })
    expect(matriz.dayOfWeek).toBe("TUESDAY")
    expect(matriz.blocks).toHaveLength(1)
  })

  test("TCN-PE-HOR-ADM-009 — filtro de psicólogo: inexistente 404, inactivo 400, sin rol de psicólogo 400", async () => {
    const missing = await consultar("admission", ENDPOINTS.diaria, { locationId: sede.id, date: L, psychologistId: "00000000-0000-4000-8000-000000000000" })
    expect(missing.status, "inexistente").toBe(404)
    const inactive = await nuevoUsuario("Inactivo", { active: false })
    expect((await consultar("admission", ENDPOINTS.diaria, { locationId: sede.id, date: L, psychologistId: inactive.id })).status, "inactivo").toBe(400)
    const cashier = await userIdByEmail("cashier@gmail.com")
    const notPsychologist = await consultar("admission", ENDPOINTS.diaria, { locationId: sede.id, date: L, psychologistId: cashier })
    expect(notPsychologist.status, "Caja").toBe(400)
    expect(notPsychologist.body?.message).toMatch(/rol de psic[oó]logo/i)
  })

  test("TCN-PE-HOR-ADM-010 — turno inválido o identificadores mal formados responden 400", async () => {
    expect((await consultar("admission", ENDPOINTS.diaria, { locationId: sede.id, date: L, shift: "NIGHT" })).status, "shift=NIGHT").toBe(400)
    expect((await consultar("admission", ENDPOINTS.diaria, { locationId: "sede-1", date: L })).status, "locationId no UUID").toBe(400)
    expect((await consultar("admission", ENDPOINTS.diaria, { locationId: sede.id, date: L, psychologistId: "ana" })).status, "psychologistId no UUID").toBe(400)
    expect((await consultar("admission", ENDPOINTS.diaria, { date: L })).status, "sin sede").toBe(400)
  })
})

test.describe("HU-0023 — Contenido de la matriz diaria (C)", () => {
  let sede: Sede
  let c1: Consultorio, c2: Consultorio, c3: Consultorio, inactiveOffice: Consultorio
  let ana: Usuario, luis: Usuario, multi: Usuario, inactive: Usuario, cashier: Usuario

  test.beforeAll(async () => {
    sede = await nuevaSede()
    c2 = await nuevoConsultorio(sede.id, "C-202")
    c1 = await nuevoConsultorio(sede.id, "C-201")
    c3 = await nuevoConsultorio(sede.id, "C-203 libre")
    inactiveOffice = await nuevoConsultorio(sede.id, "C-299 inactivo", { active: false })
    ana = await nuevoUsuario("Ana")
    luis = await nuevoUsuario("Luis")
    multi = await nuevoUsuario("Rita", { roles: ["PSYCHOLOGIST", "ADMIN"] })
    inactive = await nuevoUsuario("Baja", { active: false })
    cashier = await nuevoUsuario("Cajero", { roles: ["CASHIER"] })
    await nuevoHorario(luis.id, c1.id, "MONDAY", "15:00", "18:00")
    await nuevoHorario(ana.id, c1.id, "MONDAY", "08:00", "12:00")
    await nuevoHorario(ana.id, c2.id, "MONDAY", "13:00", "14:00")
    await nuevoHorario(multi.id, c2.id, "MONDAY", "09:00", "11:00")
    await nuevoHorario(ana.id, c1.id, "TUESDAY", "08:00", "12:00")
    await nuevoHorario(luis.id, c1.id, "SUNDAY", "09:00", "11:30")
    await nuevoHorario(ana.id, inactiveOffice.id, "MONDAY", "08:00", "12:00")
    await nuevoHorario(inactive.id, c3.id, "MONDAY", "08:00", "12:00")
    await nuevoHorario(cashier.id, c3.id, "MONDAY", "08:00", "12:00")
    // Otra sede con el mismo psicólogo: no debe mezclarse.
    const otra = await nuevaSede()
    await nuevoHorario(ana.id, (await nuevoConsultorio(otra.id, "Otra-1")).id, "MONDAY", "15:00", "16:00")
  })

  test("TCN-PE-HOR-ADM-011 — contrato: fecha, zona America/Lima, corte 14:00, día, sede, bloques, filas, matriz y resumen", async () => {
    const m = await matrizDiaria({ locationId: sede.id, date: L })
    expect(m).toMatchObject({ date: L, timeZone: "America/Lima", shiftCutoff: "14:00", dayOfWeek: "MONDAY" })
    expect(m.location).toMatchObject({ id: sede.id, name: sede.name })
    expect(m.rows).toHaveLength(m.blocks.length)
    for (const block of m.blocks) {
      expect(block).toEqual(
        expect.objectContaining({
          scheduleId: expect.any(String),
          psychologistName: expect.any(String),
          officeName: expect.any(String),
          timeRange: `${block.startTime} - ${block.endTime}`,
          shiftLabel: expect.any(String),
          statusLabel: expect.any(String),
          isConflict: expect.any(Boolean),
        })
      )
    }
  })

  test("TCN-PE-HOR-ADM-012 — solo aparecen los bloques del día de la semana de la fecha consultada (CA1)", async () => {
    const monday = await matrizDiaria({ locationId: sede.id, date: L })
    expect(monday.blocks.map((b) => `${b.officeName} ${b.timeRange}`).sort()).toEqual(
      ["C-201 08:00 - 12:00", "C-201 15:00 - 18:00", "C-202 09:00 - 11:00", "C-202 13:00 - 14:00"]
    )
    const tuesday = await matrizDiaria({ locationId: sede.id, date: addDays(L, 1) })
    expect(tuesday.dayOfWeek).toBe("TUESDAY")
    expect(tuesday.blocks.map((b) => b.timeRange)).toEqual(["08:00 - 12:00"])
  })

  test("TCN-PE-HOR-ADM-013 — el domingo se consulta como cualquier día (horarios SUNDAY)", async () => {
    const sunday = await matrizDiaria({ locationId: sede.id, date: addDays(L, 6) })
    expect(sunday.dayOfWeek).toBe("SUNDAY")
    expect(sunday.blocks.map((b) => `${b.psychologistName} ${b.timeRange}`)).toEqual([`${luis.fullName} 09:00 - 11:30`])
  })

  test("TCN-PE-HOR-ADM-014 — excluye consultorios inactivos, psicólogos inactivos y personal sin rol de psicólogo", async () => {
    const m = await matrizDiaria({ locationId: sede.id, date: L })
    const names = m.blocks.map((b) => b.psychologistName)
    expect(m.blocks.some((b) => b.officeId === inactiveOffice.id), "consultorio inactivo").toBe(false)
    expect(m.matrix.some((o) => o.officeId === inactiveOffice.id), "consultorio inactivo en la matriz").toBe(false)
    expect(names, "psicólogo inactivo").not.toContain(inactive.fullName)
    expect(names, "usuario de Caja").not.toContain(cashier.fullName)
  })

  test("TCN-PE-HOR-ADM-015 — incluye a un psicólogo que además tiene otro rol (Psicólogo + Gerente)", async () => {
    const m = await matrizDiaria({ locationId: sede.id, date: L })
    expect(bloqueDe(m, multi, c2)?.timeRange).toBe("09:00 - 11:00")
  })

  test("TCN-PE-HOR-ADM-016 — los horarios del mismo psicólogo en otra sede no se mezclan", async () => {
    const m = await matrizDiaria({ locationId: sede.id, date: L })
    expect(m.blocks.filter((b) => b.psychologistId === ana.id).map((b) => b.officeName).sort()).toEqual(["C-201", "C-202"])
    expect(m.blocks.some((b) => b.officeName === "Otra-1")).toBe(false)
  })

  test("TCN-PE-HOR-ADM-017 — la matriz lista todos los consultorios activos; el que no tiene bloques dice 'Sin asignación laboral'", async () => {
    const m = await matrizDiaria({ locationId: sede.id, date: L })
    expect(m.matrix.map((o) => o.officeName)).toEqual(["C-201", "C-202", "C-203 libre"])
    const libre = m.matrix.find((o) => o.officeId === c3.id)!
    expect(libre).toMatchObject({ hasAssignments: false, morningStatusLabel: "Sin asignación laboral", afternoonStatusLabel: "Sin asignación laboral" })
    expect(m.summary.totalOfficesInLocation).toBe(3)
  })

  test("TCN-PE-HOR-ADM-018 — los bloques salen ordenados por consultorio y hora de inicio", async () => {
    const m = await matrizDiaria({ locationId: sede.id, date: L })
    expect(m.blocks.map((b) => `${b.officeName} ${b.startTime}`)).toEqual(["C-201 08:00", "C-201 15:00", "C-202 09:00", "C-202 13:00"])
  })

  test("TCN-PE-HOR-ADM-019 — la hora mostrada es la hora registrada (hora de Lima, sin desfase)", async () => {
    const m = await matrizDiaria({ locationId: sede.id, date: L })
    const block = bloqueDe(m, ana, c1)!
    expect(block).toMatchObject({ startTime: "08:00", endTime: "12:00", timeRange: "08:00 - 12:00" })
  })
})

test.describe("HU-0023 — Turnos, filtros y resumen (D)", () => {
  let sede: Sede
  let c1: Consultorio, c2: Consultorio, c3: Consultorio
  let manana: Usuario, tarde: Usuario, cruza: Usuario, limite: Usuario, corto: Usuario

  test.beforeAll(async () => {
    sede = await nuevaSede()
    c1 = await nuevoConsultorio(sede.id, "D-1")
    c2 = await nuevoConsultorio(sede.id, "D-2")
    c3 = await nuevoConsultorio(sede.id, "D-3")
    manana = await nuevoUsuario("Mañana")
    tarde = await nuevoUsuario("Tarde")
    cruza = await nuevoUsuario("Cruza")
    limite = await nuevoUsuario("Límite")
    corto = await nuevoUsuario("Corto")
    await nuevoHorario(manana.id, c1.id, "MONDAY", "08:00", "14:00")
    await nuevoHorario(tarde.id, c1.id, "MONDAY", "14:00", "18:00")
    await nuevoHorario(cruza.id, c2.id, "MONDAY", "10:00", "18:00")
    await nuevoHorario(limite.id, c3.id, "MONDAY", "13:30", "14:30")
    await nuevoHorario(corto.id, c3.id, "MONDAY", "14:30", "15:00")
  })

  test("TCN-PE-HOR-ADM-020 — clasificación de turnos con corte 14:00 (valores límite)", async () => {
    const m = await matrizDiaria({ locationId: sede.id, date: L })
    const label = (u: Usuario) => m.blocks.find((b) => b.psychologistId === u.id)?.shiftLabel
    expect(label(manana), "08:00–14:00 termina en el corte").toBe("Mañana")
    expect(label(tarde), "14:00–18:00 empieza en el corte").toBe("Tarde")
    expect(label(cruza), "10:00–18:00 cruza el corte").toBe("Mañana y tarde")
    expect(label(limite), "13:30–14:30 cruza el corte").toBe("Mañana y tarde")
    expect(label(corto), "14:30–15:00").toBe("Tarde")
  })

  test("TCN-PE-HOR-ADM-021 — filtro de turno: Mañana incluye los que cruzan el corte; Tarde también; Todos muestra todo (CA2)", async () => {
    const names = async (shift: string) =>
      (await matrizDiaria({ locationId: sede.id, date: L, shift })).blocks.map((b) => b.psychologistName.split(" ")[0]).sort()
    expect(await names("MORNING")).toEqual(["Cruza", "Límite", "Mañana"])
    expect(await names("AFTERNOON")).toEqual(["Corto", "Cruza", "Límite", "Tarde"])
    expect(await names("ALL")).toEqual(["Corto", "Cruza", "Límite", "Mañana", "Tarde"])
  })

  test("TCN-PE-HOR-ADM-022 — celdas de la matriz con filtro: 'Asignado' vs 'Fuera del filtro'", async () => {
    const m = await matrizDiaria({ locationId: sede.id, date: L, shift: "MORNING" })
    const d1 = m.matrix.find((o) => o.officeId === c1.id)!
    expect(d1.morningStatusLabel).toBe("Asignado")
    expect(d1.afternoonStatusLabel).toBe("Fuera del filtro")
    const d2 = m.matrix.find((o) => o.officeId === c2.id)!
    expect(d2.morningShifts.map((b) => b.psychologistId)).toEqual([cruza.id])
    expect(d2.afternoonShifts.map((b) => b.psychologistId), "el bloque que cruza el corte figura en ambas celdas").toEqual([cruza.id])
  })

  test("TCN-PE-HOR-ADM-023 — filtro por psicólogo: solo sus bloques y solo los consultorios donde trabaja (CA2)", async () => {
    const m = await matrizDiaria({ locationId: sede.id, date: L, psychologistId: cruza.id })
    expect(m.blocks.every((b) => b.psychologistId === cruza.id)).toBe(true)
    expect(m.blocks).toHaveLength(1)
    expect(m.matrix.map((o) => o.officeId)).toEqual([c2.id])
    expect(m.summary).toMatchObject({ professionalsCount: 1, blocksCount: 1, assignedOfficesCount: 1, totalOfficesInLocation: 3 })
  })

  test("TCN-PE-HOR-ADM-024 — el resumen cuenta solo lo visible y los estados suman el total de bloques", async () => {
    for (const shift of ["ALL", "MORNING", "AFTERNOON"]) {
      const m = await matrizDiaria({ locationId: sede.id, date: L, shift })
      const s = m.summary
      expect(s.blocksCount, shift).toBe(m.blocks.length)
      expect(s.programmedBlocksCount + s.partiallyOnLeaveBlocksCount + s.onLeaveBlocksCount, shift).toBe(s.blocksCount)
      expect(s.professionalsCount, shift).toBe(new Set(m.blocks.map((b) => b.psychologistId)).size)
      expect(s.assignedOfficesCount, shift).toBe(new Set(m.blocks.map((b) => b.officeId)).size)
      expect(s.conflictBlocksCount, shift).toBe(m.blocks.filter((b) => b.isConflict).length)
    }
  })
})
