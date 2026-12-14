import { test, expect } from "@playwright/test"
import ExcelJS from "exceljs"
import { apiAs, bodyOf } from "../../support/api"
import { sql } from "../../support/db"
import { basePatientPayload, createPatient, MARKETING_FLAT, patientByDni, uniqueDni, type CreatedPatient } from "../../support/data"
import { readFrontFile, stringArrayConst, inlineOptionsFor } from "../../../support/frontSource"

/**
 * Catálogo de Pruebas — HU-0018 (Acceso gerencial y exportación de datos de marketing)
 * Módulo D: autorización y contenido de la API de pacientes — Backend real.
 *
 * Los datos comerciales se detectan por VALORES MARCADORES (no por la forma del JSON):
 * si alguno aparece en la respuesta, el rol recibió información de marketing/socioeconómica.
 */
const MARKERS = [
  MARKETING_FLAT.whoReferred,
  MARKETING_FLAT.whatAttractedAttention,
  MARKETING_FLAT.incomeRange,
  MARKETING_FLAT.workSector,
  "ACQUISITION_SOURCE",
  "howFoundUs",
]
const leakedMarkers = (text: string) => MARKERS.filter((marker) => text.includes(marker))

let own: CreatedPatient
let other: CreatedPatient

test.beforeAll(async () => {
  own = await createPatient({ psychologist: true, marketing: true })
  other = await createPatient({ marketing: true })
})

test.describe("HU-0018 — Autorización de la API de pacientes", () => {
  test("TCN-PE-MKT-GER-031 — Gerencia lee la ficha con los datos comerciales (CA1)", async () => {
    const api = await apiAs("admin")
    const response = await api.get(`/api/v1/patients/${other.id}`)
    expect(response.status()).toBe(200)
    expect(leakedMarkers(await response.text())).toEqual(MARKERS)
  })

  test("TCN-PE-MKT-GER-026 — el Psicólogo NO recibe datos comerciales de su paciente por la API (CA3)", async () => {
    const api = await apiAs("psychologist")
    const response = await api.get(`/api/v1/patients/${own.id}`)
    if (response.status() === 200) {
      expect(leakedMarkers(await response.text()), "La API entrega la encuesta comercial/socioeconómica al psicólogo").toEqual([])
    } else {
      expect(response.status()).toBe(403)
    }
  })

  test("TCN-PE-MKT-GER-026 — el Psicólogo no accede a la ficha de un paciente ajeno (CA3)", async () => {
    const api = await apiAs("psychologist")
    expect((await api.get(`/api/v1/patients/${other.id}`)).status()).toBe(403)
  })

  test("TCN-PE-MKT-GER-027 — el Psicólogo no descarga el reporte de pacientes (CA3)", async () => {
    const api = await apiAs("psychologist")
    expect((await api.get("/api/v1/patients/download-report")).status()).toBe(403)
  })

  test("TCN-PE-MKT-GER-028 — el Psicólogo no lista a todos los pacientes (CA3)", async () => {
    const api = await apiAs("psychologist")
    expect((await api.get("/api/v1/patients?page=1&take=10")).status()).toBe(403)
  })

  test("TCN-PE-MKT-GER-040 — el autocompletado compartido no expone datos comerciales", async () => {
    const api = await apiAs("psychologist")
    const response = await api.get(`/api/v1/patients/search?dni=${own.dni}`)
    expect(response.status()).toBe(200)
    const [found] = await response.json()
    expect(Object.keys(found).sort()).toEqual(["dni", "firstName", "id", "lastName"])
  })

  test("TCN-PE-MKT-GER-039 — el Psicólogo no puede modificar la encuesta comercial de su paciente (CA3)", async () => {
    const patient = await createPatient({ psychologist: true, marketing: true })
    const api = await apiAs("psychologist")
    const response = await api.put(`/api/v1/patients/${patient.id}`, {
      data: { howFoundUs: "TikTok", incomeRange: "Más de S/ 4000", whoReferred: "Cambio del psicólogo" },
    })
    const admin = await apiAs("admin")
    const after = await (await admin.get(`/api/v1/patients/${patient.id}`)).text()
    expect(
      { status: response.status(), keptReferral: after.includes(MARKETING_FLAT.whoReferred) },
      "El psicólogo pudo reescribir datos comerciales"
    ).toEqual({ status: 403, keptReferral: true })
  })

  test("TCN-PE-MKT-GER-029 — Gerencia no modifica pacientes por la API (solo lectura)", async () => {
    const admin = await apiAs("admin")
    const response = await admin.put(`/api/v1/patients/${other.id}`, { data: { phoneNumber: "912345678" } })
    const [row] = await sql<{ phoneNumber: string }>(`SELECT "phoneNumber" FROM "Patient" WHERE id = $1`, [other.id])
    if (row.phoneNumber !== "987654321") {
      const admission = await apiAs("admission")
      await admission.put(`/api/v1/patients/${other.id}`, { data: { phoneNumber: "987654321" } })
    }
    expect({ status: response.status(), phone: row.phoneNumber }, "La solo lectura de Gerencia es solo visual").toEqual({
      status: 403,
      phone: "987654321",
    })
  })

  test("TCN-PE-MKT-GER-030 — Gerencia no crea pacientes por la API", async () => {
    const dni = await uniqueDni("94")
    const admin = await apiAs("admin")
    const response = await admin.post("/api/v1/patients", { data: await basePatientPayload(dni) })
    expect(response.status(), `Gerencia creó al paciente ${dni}`).toBe(403)
    expect(await patientByDni(dni)).toBeUndefined()
  })

  test("TCN-PE-MKT-GER-032 — sin sesión no se descarga el reporte", async () => {
    const api = await apiAs(null)
    expect((await api.get("/api/v1/patients/download-report")).status()).toBe(401)
  })

  for (const role of ["cashier", "hr"] as const) {
    test(`TCN-PE-MKT-GER-037 — el rol ${role} no accede a datos de pacientes ni al reporte`, async () => {
      const api = await apiAs(role)
      const statuses = {
        ficha: (await api.get(`/api/v1/patients/${other.id}`)).status(),
        listado: (await api.get("/api/v1/patients?page=1&take=10")).status(),
        reporte: (await api.get("/api/v1/patients/download-report")).status(),
      }
      expect(statuses).toEqual({ ficha: 403, listado: 403, reporte: 403 })
    })
  }
})

test.describe("HU-0018 — Reporte Excel consolidado (API)", () => {
  test("TCN-PE-MKT-GER-025 — el Excel de Gerencia trae los datos comerciales del paciente (CA2)", async () => {
    const admin = await apiAs("admin")
    const response = await admin.get("/api/v1/patients/download-report")
    expect(response.status()).toBe(200)
    expect(response.headers()["content-type"]).toContain("spreadsheetml")
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load((await response.body()) as never)
    const sheet = workbook.getWorksheet("Pacientes")!
    const headers = sheet.getRow(1).values as string[]
    const col = (name: string) => headers.indexOf(name)
    let row: ExcelJS.Row | undefined
    sheet.eachRow((r) => {
      if (r.getCell(col("DNI")).value === other.dni) row = r
    })
    expect(row, `El paciente ${other.dni} no está en el Excel`).toBeDefined()
    expect(row!.getCell(col("Referido por")).value).toBe(MARKETING_FLAT.whoReferred)
    expect(row!.getCell(col("Nota de atraccion")).value).toBe(MARKETING_FLAT.whatAttractedAttention)
    expect(row!.getCell(col("Rango de ingresos")).value).toBe(MARKETING_FLAT.incomeRange)
    expect(String(row!.getCell(col("Intake - Como nos conocio")).value)).toContain("Facebook")
  })
})

// --- Integridad: cada opción que la interfaz ofrece llega al catálogo estructurado ---------
// El Excel y los análisis por canal usan el catálogo (selecciones / rango de ingresos), no el
// texto libre. Las opciones se leen del CÓDIGO del formulario: si la UI cambia, la prueba sigue.
const form = readFrontFile("features/patients/components/PatientForm.tsx")
const SINGLE_CHOICE: Record<string, { options: string[]; group: string | null }> = {
  employmentStatus: { options: stringArrayConst(form, "employmentStatusOptions"), group: "EMPLOYMENT_STATUS" },
  workMode: { options: inlineOptionsFor(form, "workMode"), group: "WORK_MODE" },
  incomeRange: { options: stringArrayConst(form, "incomeRangeOptions"), group: null },
}
const MULTI_CHOICE: Record<string, { options: string[]; group: string }> = {
  howFoundUs: { options: stringArrayConst(form, "howFoundUsOptions"), group: "ACQUISITION_SOURCE" },
  paymentMethods: { options: stringArrayConst(form, "paymentMethodOptions"), group: "PAYMENT_METHOD" },
}

const storedSelections = async (dni: string, group: string) =>
  (
    await sql<{ name: string }>(
      `SELECT o.name FROM "Patient" p
         JOIN "PatientIntakeInfo" i ON i."patientId" = p.id
         JOIN "PatientIntakeSelection" s ON s."patientIntakeInfoId" = i.id
         JOIN "IntakeOption" o ON o.id = s."intakeOptionId"
         JOIN "IntakeOptionGroup" g ON g.id = o."groupId"
        WHERE p.dni = $1 AND g.code = $2`,
      [dni, group]
    )
  ).map((r) => r.name)

const storedIncomeRange = async (dni: string) =>
  (
    await sql<{ label: string | null }>(
      `SELECT r.label FROM "Patient" p JOIN "PatientIntakeInfo" i ON i."patientId" = p.id
         LEFT JOIN "IncomeRange" r ON r.id = i."incomeRangeId" WHERE p.dni = $1`,
      [dni]
    )
  )[0]?.label ?? null

test.describe("HU-0018 — Cada opción del formulario queda en el catálogo (datos consolidados)", () => {
  for (const [field, { options, group }] of Object.entries(SINGLE_CHOICE)) {
    for (const value of options) {
      test(`TCN-PE-MKT-GER-041 — ${field} = "${value}" se registra en el catálogo`, async () => {
        const patient = await createPatient({ marketing: { [field]: value, acceptDataPolicy: true } })
        const stored = group ? await storedSelections(patient.dni, group) : [await storedIncomeRange(patient.dni)].filter(Boolean)
        expect(stored.length, `"${value}" no se tradujo a ninguna opción del catálogo: el Excel lo mostrará vacío`).toBe(1)
      })
    }
  }

  for (const [field, { options, group }] of Object.entries(MULTI_CHOICE)) {
    test(`TCN-PE-MKT-GER-041 — ${field}: todas las opciones (${options.length}) se registran en el catálogo`, async () => {
      const patient = await createPatient({ marketing: { [field]: options.join(", "), acceptDataPolicy: true } })
      expect((await storedSelections(patient.dni, group)).length).toBe(options.length)
    })
  }
})

test("TCN-PE-MKT-GER-031 — (precondición) los pacientes de prueba tienen encuesta registrada", async () => {
  const admin = await apiAs("admin")
  const body = await bodyOf(await admin.get(`/api/v1/patients/${own.id}`))
  expect(JSON.stringify(body)).toContain(MARKETING_FLAT.whoReferred)
})
