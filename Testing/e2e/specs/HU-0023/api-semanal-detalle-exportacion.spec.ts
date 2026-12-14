import fs from "node:fs"
import path from "node:path"
import { test, expect } from "@playwright/test"
import ExcelJS from "exceljs"
import { TESTING } from "../../../paths"
import { apiAs } from "../../support/api"
import { createPatient } from "../../support/data"
import {
  ENDPOINTS,
  addDays,
  consultar,
  lunes,
  matrizDiaria,
  nuevaSede,
  nuevoConsultorio,
  nuevoHorario,
  nuevoPermiso,
  nuevoUsuario,
  setSedeActiva,
  type Consultorio,
  type Sede,
  type Usuario,
} from "../../support/horarios"

/**
 * Catálogo de Pruebas — HU-0023 · Módulos G (vista semanal), H (opciones de filtro),
 * I (detalle de consultorio) y J (exportación Excel/CSV). Backend real.
 * Los archivos exportados quedan como evidencia en reports/downloads/HU-0023/.
 */
const L = lunes(8)
const DOWNLOADS = path.join(TESTING, "reports", "downloads", "HU-0023")
const saveDownload = (name: string, body: Buffer) => {
  fs.mkdirSync(DOWNLOADS, { recursive: true })
  fs.writeFileSync(path.join(DOWNLOADS, name), body)
}

interface Semana {
  weekRange: { from: string; to: string }
  days: { date: string; dayOfWeek: string }[]
  offices: { officeId: string; officeName: string; days: Record<string, { date: string; blocks: any[] }> }[]
}

test.describe("HU-0023 — Vista semanal (G)", () => {
  let sede: Sede
  let c1: Consultorio, c2: Consultorio
  let ana: Usuario, beto: Usuario

  test.beforeAll(async () => {
    sede = await nuevaSede()
    c1 = await nuevoConsultorio(sede.id, "G-1")
    c2 = await nuevoConsultorio(sede.id, "G-2")
    ana = await nuevoUsuario("Ana")
    beto = await nuevoUsuario("Beto")
    for (const day of ["MONDAY", "WEDNESDAY", "SATURDAY"] as const) await nuevoHorario(ana.id, c1.id, day, "08:00", "12:00")
    await nuevoHorario(beto.id, c2.id, "TUESDAY", "14:00", "18:00")
    await nuevoHorario(beto.id, c2.id, "SUNDAY", "09:00", "12:00")
    await nuevoPermiso(ana.id, `${addDays(L, 2)}T08:00`, `${addDays(L, 2)}T12:00`) // miércoles
  })

  const semana = async (weekStartDate: string, psychologistId?: string) => {
    const r = await consultar<Semana>("admission", ENDPOINTS.semanal, { locationId: sede.id, weekStartDate, ...(psychologistId ? { psychologistId } : {}) })
    expect(r.status, r.text.slice(0, 200)).toBe(200)
    return r.body!.data
  }

  test("TCN-PE-HOR-ADM-040 — la semana va de lunes a sábado con los bloques de cada día", async () => {
    const w = await semana(L)
    expect(w.weekRange).toEqual({ from: L, to: addDays(L, 5) })
    expect(w.days.map((d) => d.dayOfWeek)).toEqual(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"])
    const g1 = w.offices.find((o) => o.officeId === c1.id)!
    expect(Object.entries(g1.days).filter(([, d]) => d.blocks.length).map(([day]) => day)).toEqual(["MONDAY", "WEDNESDAY", "SATURDAY"])
    expect(w.offices.find((o) => o.officeId === c2.id)!.days.TUESDAY.blocks[0].timeRange).toBe("14:00 - 18:00")
  })

  test("TCN-PE-HOR-ADM-041 — el permiso del miércoles solo afecta al miércoles", async () => {
    const days = (await semana(L)).offices.find((o) => o.officeId === c1.id)!.days
    expect(days.MONDAY.blocks[0].status).toBe("PROGRAMMED")
    expect(days.WEDNESDAY.blocks[0].status).toBe("ON_LEAVE")
    expect(days.SATURDAY.blocks[0].status).toBe("PROGRAMMED")
  })

  test("TCN-PE-HOR-ADM-042 — una semana que cruza el fin de año calcula bien fechas y días (28/12/2026 → 02/01/2027)", async () => {
    const w = await semana("2026-12-28")
    expect(w.days).toEqual([
      { date: "2026-12-28", dayOfWeek: "MONDAY" },
      { date: "2026-12-29", dayOfWeek: "TUESDAY" },
      { date: "2026-12-30", dayOfWeek: "WEDNESDAY" },
      { date: "2026-12-31", dayOfWeek: "THURSDAY" },
      { date: "2027-01-01", dayOfWeek: "FRIDAY" },
      { date: "2027-01-02", dayOfWeek: "SATURDAY" },
    ])
  })

  test("TCN-PE-HOR-ADM-043 — si la semana no empieza en lunes se rechaza o se ajusta al lunes (no salta días)", async () => {
    const miercoles = addDays(L, 2)
    const r = await consultar<Semana>("admission", ENDPOINTS.semanal, { locationId: sede.id, weekStartDate: miercoles })
    if (r.status === 400) return
    expect(r.status).toBe(200)
    const days = r.body!.data.days.map((d) => d.dayOfWeek)
    expect(
      days,
      `weekStartDate=${miercoles} (miércoles) devolvió ${days.join(", ")}: incluye el domingo y omite el martes (el martes de Beto no se ve)`
    ).toEqual(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"])
  })

  test("TCN-PE-HOR-ADM-044 — filtro por psicólogo en la semana: solo sus consultorios y bloques", async () => {
    const w = await semana(L, beto.id)
    expect(w.offices.map((o) => o.officeId)).toEqual([c2.id])
    const blocks = Object.values(w.offices[0].days).flatMap((d) => d.blocks)
    expect(blocks.every((b) => b.psychologistId === beto.id)).toBe(true)
  })
})

test.describe("HU-0023 — Opciones de filtro (H)", () => {
  test("TCN-PE-HOR-ADM-045 — sin sede: lista solo sedes activas y solo psicólogos activos", async () => {
    const activa = await nuevaSede()
    const inactiva = await nuevaSede()
    await setSedeActiva(inactiva.id, false)
    const activo = await nuevoUsuario("FiltroActivo")
    const inactivo = await nuevoUsuario("FiltroInactivo", { active: false })
    const r = await consultar<{ locations: { id: string }[]; psychologists: { id: string }[] }>("admission", ENDPOINTS.filtros)
    expect(r.status).toBe(200)
    const locations = r.body!.data.locations.map((l) => l.id)
    const psychologists = r.body!.data.psychologists.map((p) => p.id)
    expect(locations).toContain(activa.id)
    expect(locations).not.toContain(inactiva.id)
    expect(psychologists).toContain(activo.id)
    expect(psychologists).not.toContain(inactivo.id)
  })

  test("TCN-PE-HOR-ADM-046 — con sede: solo los psicólogos con horario en consultorios activos de esa sede", async () => {
    const sede = await nuevaSede()
    const activo = await nuevoConsultorio(sede.id, "H-1")
    const cerrado = await nuevoConsultorio(sede.id, "H-2", { active: false })
    const [conHorario, enCerrado, sinHorario] = await Promise.all(["ConHorario", "EnCerrado", "SinHorario"].map((n) => nuevoUsuario(n)))
    await nuevoHorario(conHorario.id, activo.id, "MONDAY", "08:00", "10:00")
    await nuevoHorario(conHorario.id, activo.id, "TUESDAY", "08:00", "10:00") // no se duplica
    await nuevoHorario(enCerrado.id, cerrado.id, "MONDAY", "08:00", "10:00")
    const r = await consultar<{ psychologists: { id: string; fullName: string }[] }>("admission", ENDPOINTS.filtros, { locationId: sede.id })
    expect(r.status).toBe(200)
    expect(r.body!.data.psychologists.map((p) => p.fullName)).toEqual([conHorario.fullName])
    expect(sinHorario.id).toBeTruthy()
  })

  test("TCN-PE-HOR-ADM-047 — filtros con sede inexistente 404 e inactiva 400", async () => {
    expect((await consultar("admission", ENDPOINTS.filtros, { locationId: "00000000-0000-4000-8000-000000000000" })).status).toBe(404)
    const inactiva = await nuevaSede()
    await setSedeActiva(inactiva.id, false)
    expect((await consultar("admission", ENDPOINTS.filtros, { locationId: inactiva.id })).status).toBe(400)
  })
})

test.describe("HU-0023 — Detalle de consultorio (I)", () => {
  let sede: Sede
  let office: Consultorio
  let ana: Usuario, luis: Usuario
  let patientDni: string
  const created: Record<string, number> = {}

  test.beforeAll(async () => {
    sede = await nuevaSede()
    office = await nuevoConsultorio(sede.id, "I-1")
    ana = await nuevoUsuario("Ana")
    luis = await nuevoUsuario("Luis")
    await nuevoHorario(ana.id, office.id, "MONDAY", "07:00", "12:00")
    await nuevoHorario(luis.id, office.id, "MONDAY", "11:00", "21:00")
    await nuevoPermiso(ana.id, `${L}T09:00`, `${L}T10:00`)
    const patient = await createPatient()
    patientDni = patient.dni
    const admission = await apiAs("admission")
    const cita = async (key: string, psychologist: Usuario, start: string, end: string) => {
      const response = await admission.post("/api/v1/appointments", {
        data: { reason: `Motivo clínico QA ${key}`, officeId: office.id, psychologistId: psychologist.id, patientId: patient.id, startDate: new Date(start).toISOString(), endDate: new Date(end).toISOString() },
      })
      created[key] = response.status()
      return response.ok() ? (await response.json()).id : undefined
    }
    await cita("07:00", ana, `${L}T07:00:00-05:00`, `${L}T08:00:00-05:00`)
    await cita("20:00", luis, `${L}T20:00:00-05:00`, `${L}T21:00:00-05:00`)
    await cita("00:30 día siguiente", luis, `${addDays(L, 1)}T00:30:00-05:00`, `${addDays(L, 1)}T01:00:00-05:00`)
    const cancelada = await cita("cancelada 15:00", luis, `${L}T15:00:00-05:00`, `${L}T16:00:00-05:00`)
    if (cancelada) await admission.put(`/api/v1/appointments/status/${cancelada}`, { data: { status: "CANCELED" } })
  })

  const detalle = async (date = L) => {
    const r = await consultar<any>("admission", ENDPOINTS.detalle(office.id), { date })
    expect(r.status, r.text.slice(0, 200)).toBe(200)
    return { data: r.body!.data, text: r.text }
  }

  test("TCN-PE-HOR-ADM-048 — el detalle muestra todos los bloques del consultorio con estado y conflicto (CA5)", async () => {
    const { data } = await detalle()
    expect(data.office).toMatchObject({ id: office.id, name: "I-1", location: { id: sede.id } })
    expect(data.blocks.map((b: any) => `${b.timeRange} ${b.statusLabel} ${b.isConflict}`)).toEqual([
      "07:00 - 12:00 Permiso parcial true",
      "11:00 - 21:00 Programado true",
    ])
  })

  test("TCN-PE-HOR-ADM-049 — citas del día en hora de Lima, sin canceladas (07:00 y 20:00 sí; 00:30 del día siguiente no)", async () => {
    expect(created, "precondición: citas registradas por la API").toMatchObject({ "07:00": 201, "20:00": 201, "00:30 día siguiente": 201, "cancelada 15:00": 201 })
    const { data } = await detalle()
    const horas = data.appointments.map((a: any) =>
      new Date(a.startDate).toLocaleTimeString("es-PE", { timeZone: "America/Lima", hour: "2-digit", minute: "2-digit", hour12: false })
    )
    expect(horas).toEqual(["07:00", "20:00"])
    expect(data.appointments.every((a: any) => a.status !== "CANCELED")).toBe(true)
  })

  test("TCN-PE-HOR-ADM-050 — el detalle no expone datos de pacientes ni el motivo de la cita", async () => {
    const { data, text } = await detalle()
    expect(Object.keys(data.appointments[0]).sort()).toEqual(["endDate", "id", "psychologist", "service", "startDate", "status"])
    expect(text).not.toContain(patientDni)
    expect(text).not.toMatch(/Motivo clínico QA/)
  })

  test("TCN-PE-HOR-ADM-051 — consultorio inactivo responde 404 y el de una sede inactiva 400", async () => {
    const otra = await nuevaSede()
    const cerrado = await nuevoConsultorio(otra.id, "I-cerrado", { active: false })
    expect((await consultar("admission", ENDPOINTS.detalle(cerrado.id), { date: L })).status).toBe(404)
    const sedeCerrada = await nuevaSede()
    const enSedeCerrada = await nuevoConsultorio(sedeCerrada.id, "I-2")
    await setSedeActiva(sedeCerrada.id, false)
    expect((await consultar("admission", ENDPOINTS.detalle(enSedeCerrada.id), { date: L })).status).toBe(400)
  })
})

test.describe("HU-0023 — Exportación Excel y CSV (J)", () => {
  let sede: Sede
  let c1: Consultorio, c2: Consultorio
  let ana: Usuario, luis: Usuario, tarde: Usuario, formula: Usuario

  test.beforeAll(async () => {
    sede = await nuevaSede()
    c1 = await nuevoConsultorio(sede.id, "J-1")
    c2 = await nuevoConsultorio(sede.id, "J-2")
    ana = await nuevoUsuario("Ana")
    luis = await nuevoUsuario("Luis")
    tarde = await nuevoUsuario("Tarde, Pérez") // coma en el nombre: debe ir entre comillas en el CSV
    formula = await nuevoUsuario('=HYPERLINK("http://example.invalid","Ver")')
    await nuevoHorario(ana.id, c1.id, "MONDAY", "08:00", "12:00")
    await nuevoHorario(luis.id, c1.id, "MONDAY", "10:00", "13:00")
    await nuevoHorario(tarde.id, c2.id, "MONDAY", "15:00", "19:00")
    await nuevoHorario(formula.id, c2.id, "MONDAY", "08:00", "09:00")
    await nuevoPermiso(ana.id, `${L}T09:00`, `${L}T10:00`)
  })

  const exportar = async (params: Record<string, string>) => {
    const api = await apiAs("admission")
    const response = await api.get(ENDPOINTS.exportar, { params: { locationId: sede.id, date: L, ...params } })
    return { response, body: await response.body() }
  }
  const csvRows = (text: string) =>
    text
      .replace(/^﻿/, "")
      .split("\r\n")
      .map((line) => [...line.matchAll(/("([^"]|"")*"|[^,]*)(,|$)/g)].map((m) => m[1].replace(/^"|"$/g, "").replace(/""/g, '"')).slice(0, -1))

  test("TCN-PE-HOR-ADM-052 — Excel: tipo y nombre de archivo, título, encabezados y una fila por bloque (CA6)", async () => {
    const { response, body } = await exportar({})
    expect(response.status()).toBe(200)
    expect(response.headers()["content-type"]).toContain("spreadsheetml")
    expect(response.headers()["content-disposition"]).toMatch(new RegExp(`attachment; filename="Matriz_Horarios_.+_${L}\\.xlsx"`))
    saveDownload(`matriz-${L}.xlsx`, body)
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(body)
    const sheet = workbook.worksheets[0]
    expect(String(sheet.getCell("A1").value)).toContain(sede.name.toUpperCase())
    expect(sheet.getRow(4).values).toEqual([undefined, "Consultorio", "Tipo", "Capacidad", "Turno", "Inicio", "Fin", "Horario", "Psicólogo", "DNI", "Estado", "Motivo Permiso", "Intervalos Permiso", "Conflicto"])
    const dataRows: string[] = []
    sheet.eachRow((row, n) => n > 4 && dataRows.push(`${row.getCell(1).value} ${row.getCell(7).value} ${row.getCell(10).value} ${row.getCell(12).value} ${row.getCell(13).value}`))
    expect(dataRows).toEqual([
      "J-1 08:00 - 12:00 Permiso parcial 09:00 - 10:00 Conflicto",
      "J-1 10:00 - 13:00 Programado - Conflicto",
      "J-2 08:00 - 09:00 Programado - Normal",
      "J-2 15:00 - 19:00 Programado - Normal",
    ])
  })

  test("TCN-PE-HOR-ADM-053 — CSV: UTF-8 con BOM, encabezados, una fila por bloque, campos con coma entre comillas (CA6)", async () => {
    const { response, body } = await exportar({ format: "csv" })
    expect(response.status()).toBe(200)
    expect(response.headers()["content-type"]).toContain("text/csv")
    expect(response.headers()["content-disposition"]).toMatch(/filename=".+\.csv"/)
    saveDownload(`matriz-${L}.csv`, body)
    expect([...body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const rows = csvRows(body.toString("utf8"))
    expect(rows[0]).toEqual(["Fecha", "Sede", "Consultorio", "Tipo Consultorio", "Capacidad", "Turno", "Horario Inicio", "Horario Fin", "Rango Horario", "Psicólogo", "DNI", "Estado", "Motivo Permiso", "Intervalos Permiso", "Conflicto"])
    expect(rows).toHaveLength(5)
    const tardeRow = rows.find((r) => r[9] === tarde.fullName)
    expect(tardeRow, "el nombre con coma queda en una sola columna").toBeTruthy()
    expect(rows.find((r) => r[9] === ana.fullName)).toEqual(expect.arrayContaining(["Permiso parcial", "09:00 - 10:00", "Sí"]))
  })

  test("TCN-PE-HOR-ADM-054 — la exportación respeta los filtros de psicólogo y turno (igual que la vista)", async () => {
    for (const params of [{ psychologistId: luis.id }, { shift: "AFTERNOON" }, { shift: "MORNING", psychologistId: ana.id }]) {
      const { body } = await exportar({ format: "csv", ...params })
      const exported = csvRows(body.toString("utf8")).slice(1).map((r) => `${r[2]} ${r[8]} ${r[9]}`).sort()
      const view = (await matrizDiaria({ locationId: sede.id, date: L, ...params })).blocks.map((b) => `${b.officeName} ${b.timeRange} ${b.psychologistName}`).sort()
      expect(exported, JSON.stringify(params)).toEqual(view)
    }
  })

  test("TCN-PE-HOR-ADM-055 — formato no soportado (pdf) responde 400", async () => {
    expect((await exportar({ format: "pdf" })).response.status()).toBe(400)
  })

  test("TCN-PE-HOR-ADM-056 — el CSV neutraliza textos que Excel ejecutaría como fórmula (=, +, -, @)", async () => {
    const { body } = await exportar({ format: "csv" })
    const cell = csvRows(body.toString("utf8")).find((r) => r[9]?.includes("HYPERLINK"))?.[9] ?? ""
    expect(cell, `el CSV exporta la celda "${cell}" tal cual: al abrirlo en Excel se interpreta como fórmula (inyección CSV)`).not.toMatch(/^[=+\-@]/)
  })

  test("TCN-PE-HOR-ADM-057 — el Excel guarda ese mismo nombre como texto, no como fórmula", async () => {
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load((await exportar({})).body)
    let found = false
    workbook.worksheets[0].eachRow((row) => {
      const cell = row.getCell(8)
      if (String(cell.value).includes("HYPERLINK")) {
        found = true
        expect(cell.type, "tipo de celda").toBe(ExcelJS.ValueType.String)
      }
    })
    expect(found).toBe(true)
  })
})
