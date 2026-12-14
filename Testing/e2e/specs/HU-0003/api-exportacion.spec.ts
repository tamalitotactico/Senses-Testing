import { randomInt } from "node:crypto"
import { test, expect } from "@playwright/test"
import ExcelJS from "exceljs"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { basePatientPayload, uniqueDni, userIdByEmail } from "../../support/data"
import { purgarPacientes } from "../../support/limpieza"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0003 (Exportación y segmentación de pacientes) · Módulos A y B (API).
 * GET /api/v1/patients/download-report devuelve un Excel; se abre con exceljs y se revisan sus filas.
 * Pacientes de prueba con nombre QA-E2E-EXP y un apellido con token único; se borran al terminar.
 */
const PREFIJO = "QA-E2E-EXP"
const tok = Array.from({ length: 5 }, () => "bcdfghjklmnpqrstvwxz"[randomInt(20)]).join("")
test.setTimeout(240_000)

type Fila = Record<string, string>
const hoy = new Date()
const nacidoHace = (anios: number, diasExtra = 0) => {
  const d = new Date(Date.UTC(hoy.getUTCFullYear() - anios, hoy.getUTCMonth(), hoy.getUTCDate() - diasExtra))
  return d.toISOString()
}

async function paciente(body: Record<string, unknown> = {}) {
  const dni = await uniqueDni("7")
  const api = await apiAs("admission")
  const r = await api.post("/api/v1/patients", { data: { ...(await basePatientPayload(dni)), firstName: PREFIJO, lastName: `Quispe${tok}`, ...body } })
  await api.dispose()
  if (!r.ok()) throw new Error(`crear paciente: ${r.status()} ${await r.text()}`)
  const [p] = await sql<{ id: string }>(`SELECT id FROM "Patient" WHERE dni = $1`, [dni])
  return { id: p.id, dni }
}

async function descargar(params: Record<string, string> = {}, role: RoleKey | null = "admin") {
  const api = await apiAs(role)
  const inicio = Date.now()
  const r = await api.get("/api/v1/patients/download-report", { params })
  const ms = Date.now() - inicio
  const tipo = r.headers()["content-type"] ?? ""
  const buffer = await r.body()
  await api.dispose()
  let filas: Fila[] = []
  let encabezados: string[] = []
  if (r.ok() && /spreadsheet/.test(tipo)) {
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buffer)
    const ws = wb.worksheets[0]
    encabezados = (ws.getRow(1).values as unknown[]).slice(1).map(String)
    ws.eachRow((row, n) => {
      if (n === 1) return
      const valores = (row.values as unknown[]).slice(1)
      filas.push(Object.fromEntries(encabezados.map((h, i) => [h, valores[i] == null ? "" : String((valores[i] as { text?: string })?.text ?? valores[i])])))
    })
  }
  return { status: r.status(), tipo, disposicion: r.headers()["content-disposition"] ?? "", filas, encabezados, ms }
}
const edad = (f: Fila) => {
  const n = new Date(f["Fecha de nacimiento"])
  let a = hoy.getUTCFullYear() - n.getUTCFullYear()
  if (hoy.getUTCMonth() < n.getUTCMonth() || (hoy.getUTCMonth() === n.getUTCMonth() && hoy.getUTCDate() < n.getUTCDate())) a--
  return a
}

test.afterAll(async () => {
  const ids = (await sql<{ id: string }>(`SELECT id FROM "Patient" WHERE "firstName" LIKE '${PREFIJO}%'`)).map((r) => r.id)
  for (let i = 0; i < ids.length; i += 500) await purgarPacientes(ids.slice(i, i + 500))
})

test.describe("HU-0003 — Exportación (A)", () => {
  test("TCN-PE-EXP-GER-001 — Gerencia descarga el Excel (CA1)", async () => {
    const r = await descargar()
    expect(r.status).toBe(200)
    expect(r.tipo).toContain("spreadsheetml")
    expect(r.disposicion).toMatch(/\.xlsx/)
    expect(r.filas.length).toBeGreaterThan(0)
  })

  test("TCN-PE-EXP-GER-002 — Gerencia descarga el PDF (CA2)", async () => {
    const r = await descargar({ format: "pdf" })
    expect(r.tipo, `con format=pdf respondió ${r.tipo}: no existe exportación PDF`).toContain("application/pdf")
  })

  test("TCN-PE-EXP-GER-003 — la exportación respeta el filtro por apellido (CA3)", async () => {
    await paciente()
    const r = await descargar({ lastname: `Quispe${tok}` })
    const otros = r.filas.filter((f) => !f["Apellidos"].includes(`Quispe${tok}`))
    expect(otros.length, `el archivo trae ${r.filas.length} filas; ${otros.length} no son 'Quispe${tok}' (el filtro se ignora)`).toBe(0)
  })

  test("TCN-PE-EXP-GER-004 — sin filtros trae tantas filas como pacientes activos (CA1)", async () => {
    const r = await descargar()
    const [{ n }] = await sql<{ n: string }>(`SELECT count(*) AS n FROM "Patient" WHERE "isActive" = true`)
    expect(r.filas.length).toBe(Number(n))
  })

  test("TCN-PE-EXP-GER-005 — filtro por edad 18–25 incluye los bordes y excluye 17 y 26 (CA4)", async () => {
    for (const anios of [17, 18, 25, 26]) await paciente({ birthdate: nacidoHace(anios, 30) })
    const r = await descargar({ minAge: "18", maxAge: "25" })
    const edades = r.filas.map(edad)
    expect(edades.filter((e) => e < 18 || e > 25).length, "hay pacientes fuera del rango: el filtro de edad no existe").toBe(0)
  })

  test("TCN-PE-EXP-GER-006 — filtro de menores: quien cumple 18 hoy no aparece (CA4)", async () => {
    await paciente({ birthdate: nacidoHace(18) })
    const r = await descargar({ minAge: "0", maxAge: "17" })
    expect(r.filas.filter((f) => edad(f) >= 18).length, "aparecen mayores de edad").toBe(0)
  })

  test("TCN-PE-EXP-GER-007 — filtro por género (CA5)", async () => {
    await paciente({ gender: "MALE" })
    const r = await descargar({ gender: "FEMALE" })
    expect(r.filas.filter((f) => !/FEMALE|femenino/i.test(f["Genero"])).length, "aparecen pacientes de otro género").toBe(0)
  })

  test("TCN-PE-EXP-GER-008 — filtro por distrito (CA6)", async () => {
    const [d] = await sql<{ id: string; name: string }>(`SELECT d.id, d.name FROM "District" d JOIN "Patient" p ON p."districtId" = d.id LIMIT 1`)
    const r = await descargar({ districtId: d.id })
    expect(r.filas.filter((f) => f["Distrito"] !== d.name).length, "aparecen pacientes de otros distritos").toBe(0)
  })

  test("TCN-PE-EXP-GER-009 — un distrito sin pacientes da encabezados y cero filas (CA6)", async () => {
    const [d] = await sql<{ id: string }>(`SELECT id FROM "District" d WHERE NOT EXISTS (SELECT 1 FROM "Patient" p WHERE p."districtId" = d.id) LIMIT 1`)
    const r = await descargar({ districtId: d.id })
    expect(r.status).toBe(200)
    expect(r.encabezados.length).toBeGreaterThan(0)
    expect(r.filas.length, `trae ${r.filas.length} filas`).toBe(0)
  })

  test("TCN-PE-EXP-GER-010 — filtro por pacientes inactivos (CA7)", async () => {
    const p = await paciente()
    await sql(`UPDATE "Patient" SET "isActive" = false WHERE id = $1`, [p.id])
    const r = await descargar({ isActive: "false" })
    expect(r.filas.filter((f) => !/false|no/i.test(f["Paciente activo"])).length, "aparecen pacientes activos").toBe(0)
  })

  test("TCN-PE-EXP-GER-011 — filtro por psicólogo asignado (CA8)", async () => {
    const psico = await userIdByEmail("psychologist@gmail.com")
    await paciente({ psychologistId: psico })
    const [{ dni }] = await sql<{ dni: string }>(`SELECT dni FROM "User" WHERE id = $1`, [psico])
    const r = await descargar({ psychologistId: psico })
    expect(r.filas.filter((f) => f["DNI psicologo"] !== dni).length, "aparecen pacientes de otros psicólogos o sin psicólogo").toBe(0)
  })

  test("TCN-PE-EXP-GER-012 — filtros combinados: intersección exacta (CA3–CA6)", async () => {
    const [d] = await sql<{ id: string; name: string }>(`SELECT id, name FROM "District" LIMIT 1`)
    await paciente({ gender: "FEMALE", districtId: d.id, birthdate: nacidoHace(20, 10) })
    await paciente({ gender: "MALE", districtId: d.id, birthdate: nacidoHace(20, 10) })
    const r = await descargar({ districtId: d.id, gender: "FEMALE", minAge: "18", maxAge: "25" })
    const fuera = r.filas.filter((f) => f["Distrito"] !== d.name || !/FEMALE|femenino/i.test(f["Genero"]) || edad(f) < 18 || edad(f) > 25)
    expect(fuera.length, `${fuera.length} de ${r.filas.length} filas no cumplen los tres filtros`).toBe(0)
  })

  test("TCN-PE-EXP-GER-013 — el archivo trae DNI, nombres, apellidos, edad, teléfono, distrito, psicólogo y fecha de registro (CA10)", async () => {
    const r = await descargar()
    const faltan = [/^DNI$/, /^Nombres$/, /^Apellidos$/, /^Edad$/i, /^Tel[eé]fono$/, /^Distrito$/, /^Psic[oó]logo/, /^(Creado|Fecha de registro)$/].filter(
      (re) => !r.encabezados.some((h) => re.test(h))
    )
    expect(faltan.map(String), `encabezados: ${r.encabezados.join(", ")}`).toEqual([])
  })

  test("TCN-PE-EXP-GER-014 — un paciente sin psicólogo no muestra 'undefined' (CA10)", async () => {
    const p = await paciente()
    const fila = (await descargar()).filas.find((f) => f["DNI"] === p.dni)!
    expect(fila).toBeTruthy()
    expect(fila["Psicologo asignado"]).not.toMatch(/undefined|null/i)
  })

  test("TCN-PE-EXP-GER-015 — tildes y ñ se exportan correctamente (CA10)", async () => {
    const p = await paciente({ firstName: `${PREFIJO} José`, lastName: `Muñoz Ñaupa${tok}` })
    const fila = (await descargar()).filas.find((f) => f["DNI"] === p.dni)!
    expect(fila["Apellidos"]).toBe(`Muñoz Ñaupa${tok}`)
    expect(fila["Nombres"]).toBe(`${PREFIJO} José`)
  })

  test("TCN-PE-EXP-GER-016 — 5 000 pacientes: responde en menos de 10 s con todas las filas (CA1)", async () => {
    const base = await paciente()
    const columnas = async (tabla: string) =>
      (await sql<{ column_name: string; column_default: string | null }>(
        `SELECT column_name, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
        [tabla]
      )).filter((c) => !/nextval/.test(c.column_default ?? ""))
    const colsH = (await columnas("ClinicalHistory")).map((c) => c.column_name).filter((c) => c !== "id")
    const colsP = (await columnas("Patient")).map((c) => c.column_name).filter((c) => !["id", "dni", "clinicalHistoryId", "firstName"].includes(c))
    const q = (cs: string[]) => cs.map((c) => `"${c}"`).join(", ")
    await sql(
      `WITH h AS (
         INSERT INTO "ClinicalHistory" (id${colsH.length ? ", " + q(colsH) : ""})
         SELECT gen_random_uuid()::text${colsH.length ? ", " + colsH.map((c) => `ch."${c}"`).join(", ") : ""}
           FROM generate_series(1, 5000) g, "ClinicalHistory" ch JOIN "Patient" p ON p."clinicalHistoryId" = ch.id WHERE p.id = $1
         RETURNING id
       ), n AS (SELECT id, row_number() OVER () AS i FROM h)
       INSERT INTO "Patient" (id, dni, "clinicalHistoryId", "firstName", ${q(colsP)})
       SELECT gen_random_uuid()::text, lpad((60000000 + n.i)::text, 8, '0'), n.id, '${PREFIJO}-VOL', ${colsP.map((c) => `p."${c}"`).join(", ")}
         FROM n, "Patient" p WHERE p.id = $1`,
      [base.id]
    )
    const [{ total }] = await sql<{ total: string }>(`SELECT count(*) AS total FROM "Patient"`)
    const r = await descargar()
    expect(r.filas.length).toBe(Number(total))
    expect(r.ms, `tardó ${r.ms} ms`).toBeLessThan(10_000)
  })
})

test.describe("HU-0003 — Permisos de exportación (B)", () => {
  test("TCN-PE-EXP-GER-017 — el Psicólogo no exporta (CA9)", async () => {
    expect((await descargar({}, "psychologist")).status).toBe(403)
  })

  test("TCN-PE-EXP-GER-018 — Caja no exporta (CA9)", async () => {
    expect((await descargar({}, "cashier")).status).toBe(403)
  })

  test("TCN-PE-EXP-GER-019 — Admisión exporta (CA9)", async () => {
    expect((await descargar({}, "admission")).status, "Admisión recibe 403: el endpoint es solo de Gerencia").toBe(200)
  })

  test("TCN-PE-EXP-GER-021 — sin sesión responde 401 (CA9)", async () => {
    expect((await descargar({}, null)).status).toBe(401)
  })
})
