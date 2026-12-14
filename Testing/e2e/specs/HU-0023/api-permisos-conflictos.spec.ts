import { test, expect } from "@playwright/test"
import ExcelJS from "exceljs"
import { apiAs } from "../../support/api"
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
  nuevoPermiso,
  nuevoUsuario,
  type Consultorio,
  type Sede,
  type Usuario,
} from "../../support/horarios"

/**
 * Catálogo de Pruebas — HU-0023 · Módulos E (permisos sobre los bloques) y F (conflictos).
 * Backend real. Los permisos de día completo se registran por POST /employee-leaves exactamente
 * como lo hace la pantalla de licencias (00:00 a 23:59:59.999 hora de Lima); los permisos que la
 * API no permite registrar (superpuestos, inactivos) se insertan por SQL.
 */
const L = lunes(7)
const GENERIC = "Permiso / Licencia aprobada"

test.describe("HU-0023 — Permisos sobre los bloques (E)", () => {
  let sede: Sede
  let office: Consultorio

  test.beforeAll(async () => {
    sede = await nuevaSede()
    office = await nuevoConsultorio(sede.id, "E-1")
  })

  /** Psicólogo con un bloque 08:00–12:00 el lunes L en el consultorio E-1. */
  const conBloque = async (name: string) => {
    const user = await nuevoUsuario(name)
    await nuevoHorario(user.id, office.id, "MONDAY", "08:00", "12:00")
    return user
  }
  const estado = async (user: Usuario, date = L) => bloqueDe(await matrizDiaria({ locationId: sede.id, date }), user, office)!

  test("TCN-PE-HOR-ADM-025 — sin permiso, el bloque figura como 'Programado' (CA3)", async () => {
    const user = await conBloque("SinPermiso")
    expect(await estado(user)).toMatchObject({ status: "PROGRAMMED", statusLabel: "Programado", leaveReason: null, leaveIntervals: [] })
  })

  test("TCN-PE-HOR-ADM-026 — permiso de 09:00 a 10:00 deja el bloque en 'Permiso parcial' con el intervalo en hora de Lima (CA3)", async () => {
    const user = await conBloque("Parcial")
    await nuevoPermiso(user.id, `${L}T09:00`, `${L}T10:00`)
    expect(await estado(user)).toMatchObject({
      status: "PARTIALLY_ON_LEAVE",
      statusLabel: "Permiso parcial",
      leaveReason: GENERIC,
      leaveIntervals: [{ startAt: `${L}T09:00:00-05:00`, endAt: `${L}T10:00:00-05:00` }],
    })
  })

  test("TCN-PE-HOR-ADM-027 — permiso que cubre todo el bloque lo deja 'En Permiso' (CA3)", async () => {
    const user = await conBloque("Total")
    await nuevoPermiso(user.id, `${L}T08:00`, `${L}T12:00`)
    expect(await estado(user)).toMatchObject({ status: "ON_LEAVE", statusLabel: "En Permiso", leaveReason: GENERIC })
  })

  test("TCN-PE-HOR-ADM-028 — permiso que empieza justo al terminar el bloque (12:00) no lo afecta (valor límite)", async () => {
    const user = await conBloque("Contiguo")
    await nuevoPermiso(user.id, `${L}T12:00`, `${L}T14:00`)
    const antes = await conBloque("TerminaAlInicio")
    await nuevoPermiso(antes.id, `${L}T06:00`, `${L}T08:00`)
    expect((await estado(user)).status, "permiso 12:00–14:00").toBe("PROGRAMMED")
    expect((await estado(antes)).status, "permiso 06:00–08:00").toBe("PROGRAMMED")
  })

  test("TCN-PE-HOR-ADM-029 — permisos contiguos que cubren el bloque se unen; superpuestos no se duplican", async () => {
    const contiguos = await conBloque("Contiguos")
    await nuevoPermiso(contiguos.id, `${L}T08:00`, `${L}T10:00`)
    await nuevoPermiso(contiguos.id, `${L}T10:00`, `${L}T12:00`)
    expect(await estado(contiguos)).toMatchObject({
      status: "ON_LEAVE",
      leaveIntervals: [{ startAt: `${L}T08:00:00-05:00`, endAt: `${L}T12:00:00-05:00` }],
    })
    const superpuestos = await conBloque("Superpuestos")
    await nuevoPermiso(superpuestos.id, `${L}T08:30`, `${L}T10:00`)
    await nuevoPermiso(superpuestos.id, `${L}T09:30`, `${L}T11:00`)
    expect(await estado(superpuestos)).toMatchObject({
      status: "PARTIALLY_ON_LEAVE",
      leaveIntervals: [{ startAt: `${L}T08:30:00-05:00`, endAt: `${L}T11:00:00-05:00` }],
    })
  })

  test("TCN-PE-HOR-ADM-030 — permiso de día completo registrado como lo hace la app afecta solo ese día (CA3)", async () => {
    const user = await conBloque("DiaCompleto")
    const admin = await apiAs("admin")
    const leave = await admin.post("/api/v1/employee-leaves", {
      data: {
        userId: user.id,
        startDate: new Date(`${L}T00:00:00-05:00`).toISOString(),
        endDate: new Date(`${L}T23:59:59.999-05:00`).toISOString(),
        reason: "Descanso médico",
      },
    })
    expect(leave.status(), "POST /employee-leaves").toBe(201)
    expect((await estado(user, L)).status, "el día del permiso").toBe("ON_LEAVE")
    expect((await estado(user, addDays(L, 7))).status, "el lunes siguiente").toBe("PROGRAMMED")
    expect((await estado(user, addDays(L, -7))).status, "el lunes anterior").toBe("PROGRAMMED")
  })

  test("TCN-PE-HOR-ADM-031 — permiso de varios días: el día intermedio queda 'En Permiso'; permiso nocturno se recorta", async () => {
    const user = await conBloque("Vacaciones")
    await nuevoPermiso(user.id, `${addDays(L, -3)}T00:00`, `${addDays(L, 3)}T23:59`)
    expect((await estado(user)).status).toBe("ON_LEAVE")
    const noche = await conBloque("Nocturno")
    await nuevoPermiso(noche.id, `${addDays(L, -1)}T22:00`, `${L}T10:00`)
    expect(await estado(noche)).toMatchObject({
      status: "PARTIALLY_ON_LEAVE",
      leaveIntervals: [{ startAt: `${L}T08:00:00-05:00`, endAt: `${L}T10:00:00-05:00` }],
    })
  })

  test("TCN-PE-HOR-ADM-032 — un permiso desactivado (anulado) no afecta el bloque", async () => {
    const user = await conBloque("Anulado")
    await nuevoPermiso(user.id, `${L}T08:00`, `${L}T12:00`, { active: false })
    expect((await estado(user)).status).toBe("PROGRAMMED")
  })

  test("TCN-PE-HOR-ADM-033 — el motivo real del permiso nunca se expone (JSON diario, semanal, detalle, CSV y Excel)", async () => {
    const secret = `Tratamiento oncológico confidencial ${Date.now()}`
    const user = await conBloque("Privado")
    await nuevoPermiso(user.id, `${L}T09:00`, `${L}T11:00`, { reason: secret })

    const outputs: [string, string][] = []
    for (const [name, path, params] of [
      ["diaria", ENDPOINTS.diaria, { locationId: sede.id, date: L }],
      ["semanal", ENDPOINTS.semanal, { locationId: sede.id, weekStartDate: L }],
      ["detalle", ENDPOINTS.detalle(office.id), { date: L }],
      ["csv", ENDPOINTS.exportar, { locationId: sede.id, date: L, format: "csv" }],
    ] as const) {
      outputs.push([name, (await consultar("admission", path, params as Record<string, string>)).text])
    }
    const api = await apiAs("admission")
    const xlsx = await api.get(ENDPOINTS.exportar, { params: { locationId: sede.id, date: L, format: "xlsx" } })
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await xlsx.body())
    const cells: string[] = []
    workbook.worksheets[0].eachRow((row) => row.eachCell((cell) => cells.push(String(cell.value))))
    outputs.push(["xlsx", cells.join("|")])

    for (const [name, text] of outputs) {
      expect(text.includes("oncológico"), `${name} expone el motivo`).toBe(false)
      expect(text.includes(GENERIC), `${name} muestra el texto genérico`).toBe(true)
    }
  })
})

test.describe("HU-0023 — Conflictos de consultorio (F)", () => {
  let sede: Sede
  let c1: Consultorio, c2: Consultorio, c3: Consultorio, c4: Consultorio
  let ana: Usuario, luis: Usuario, mara: Usuario, nico: Usuario, olga: Usuario, pia: Usuario, doble: Usuario

  test.beforeAll(async () => {
    sede = await nuevaSede()
    c1 = await nuevoConsultorio(sede.id, "F-1 solapado")
    c2 = await nuevoConsultorio(sede.id, "F-2 contiguo")
    c3 = await nuevoConsultorio(sede.id, "F-3 mismo horario")
    c4 = await nuevoConsultorio(sede.id, "F-4 otro día")
    ;[ana, luis, mara, nico, olga, pia, doble] = await Promise.all(
      ["Ana", "Luis", "Mara", "Nico", "Olga", "Pia", "Doble"].map((name) => nuevoUsuario(name))
    )
    await nuevoHorario(ana.id, c1.id, "MONDAY", "08:00", "12:00") // solapa con Luis en F-1
    await nuevoHorario(luis.id, c1.id, "MONDAY", "10:00", "15:00")
    await nuevoHorario(mara.id, c2.id, "MONDAY", "08:00", "10:00") // contiguo con Nico en F-2
    await nuevoHorario(nico.id, c2.id, "MONDAY", "10:00", "12:00")
    await nuevoHorario(olga.id, c3.id, "MONDAY", "08:00", "12:00") // mismo horario que Ana, otro consultorio
    await nuevoHorario(pia.id, c4.id, "MONDAY", "08:00", "12:00") // mismo consultorio, días distintos
    await nuevoHorario(olga.id, c4.id, "TUESDAY", "08:00", "12:00")
  })

  test("TCN-PE-HOR-ADM-034 — dos psicólogos solapados en el mismo consultorio quedan marcados con la nota de conflicto (CA4)", async () => {
    const m = await matrizDiaria({ locationId: sede.id, date: L })
    for (const user of [ana, luis]) {
      expect(bloqueDe(m, user, c1), user.firstName).toMatchObject({
        isConflict: true,
        conflictNote: "Conflicto: solapamiento de horario con otra asignación en este consultorio",
      })
    }
  })

  test("TCN-PE-HOR-ADM-035 — bloques contiguos (08:00–10:00 y 10:00–12:00) no son conflicto (valor límite)", async () => {
    const m = await matrizDiaria({ locationId: sede.id, date: L })
    expect(bloqueDe(m, mara, c2)?.isConflict).toBe(false)
    expect(bloqueDe(m, nico, c2)?.isConflict).toBe(false)
  })

  test("TCN-PE-HOR-ADM-036 — el mismo horario en consultorios distintos o en días distintos no es conflicto", async () => {
    const m = await matrizDiaria({ locationId: sede.id, date: L })
    expect(bloqueDe(m, olga, c3)?.isConflict, "otro consultorio").toBe(false)
    expect(bloqueDe(m, pia, c4)?.isConflict, "otro día de la semana").toBe(false)
  })

  test("TCN-PE-HOR-ADM-037 — la advertencia se conserva al filtrar por psicólogo o por turno (CA4)", async () => {
    const soloAna = await matrizDiaria({ locationId: sede.id, date: L, psychologistId: ana.id })
    expect(soloAna.blocks.map((b) => b.isConflict)).toEqual([true])
    expect(soloAna.summary.conflictBlocksCount).toBe(1)
    const tarde = await matrizDiaria({ locationId: sede.id, date: L, shift: "AFTERNOON" })
    expect(bloqueDe(tarde, luis, c1)?.isConflict, "Luis en la tarde, aunque Ana quede fuera del filtro").toBe(true)
    expect(bloqueDe(tarde, ana, c1), "Ana termina antes del corte").toBeUndefined()
  })

  test("TCN-PE-HOR-ADM-038 — una misma persona asignada a dos consultorios en horarios solapados se advierte (CA4)", async () => {
    await nuevoHorario(doble.id, c2.id, "WEDNESDAY", "08:00", "12:00")
    await nuevoHorario(doble.id, c3.id, "WEDNESDAY", "11:00", "13:00")
    const m = await matrizDiaria({ locationId: sede.id, date: addDays(L, 2) })
    const blocks = m.blocks.filter((b) => b.psychologistId === doble.id)
    expect(blocks).toHaveLength(2)
    expect(
      blocks.map((b) => b.isConflict),
      `${doble.fullName} figura a la vez en F-2 (08:00–12:00) y F-3 (11:00–13:00) y ningún bloque se marca: la detección solo compara dentro del mismo consultorio`
    ).toEqual([true, true])
  })

  test("TCN-PE-HOR-ADM-039 — no se puede registrar un bloque que termina antes de empezar (la matriz lo mostraría como 'Mañana')", async () => {
    const admin = await apiAs("admin")
    const user = await nuevoUsuario("Invertido")
    const response = await admin.post("/api/v1/work-schedules", {
      data: { day: "THURSDAY", startTime: "1970-01-01T18:00:00.000Z", endTime: "1970-01-01T09:00:00.000Z", userId: user.id, officeId: c1.id },
    })
    if (response.status() === 201) {
      const m = await matrizDiaria({ locationId: sede.id, date: addDays(L, 3), psychologistId: user.id })
      const block = m.blocks[0]
      expect(response.status(), `se registró y la matriz lo muestra como "${block?.timeRange}" · ${block?.shiftLabel} · ${block?.statusLabel} (ver BUG-GER-005)`).toBe(400)
    }
    expect(response.status()).toBe(400)
  })
})
