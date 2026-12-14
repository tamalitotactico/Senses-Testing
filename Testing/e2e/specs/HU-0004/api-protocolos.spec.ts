import { test, expect } from "@playwright/test"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { createPatient, userIdByEmail } from "../../support/data"
import { purgar, purgarPacientes } from "../../support/limpieza"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0004 · Módulo B (API): guardado del protocolo de Triaje (FormSubmission).
 * Se crea una plantilla de Triaje propia (QA-E2E-PROT), un paciente y un PatientTest; se borran al terminar.
 */
const PREFIJO = "QA-E2E-PROT"
let plantillaId: string
let inactivaId: string
let psicologo: string
let historia: string
let testId: string
const creados = { submissions: [] as string[], patientTests: [] as string[] }

const CAMPOS = [
  {
    title: "Triaje",
    order: 0,
    fields: [
      { id: "motivo", label: "Motivo de consulta", type: "TEXTAREA", required: true, order: 0 },
      { id: "duracion", label: "Duración síntomas (días)", type: "NUMBER", required: true, order: 1 },
      { id: "inicio", label: "Fecha de inicio", type: "DATE", required: false, order: 2 },
      { id: "nivel", label: "Nivel de síntoma", type: "SELECT", required: true, order: 3, options: ["Leve", "Moderado", "Severo"] },
      { id: "antecedentes", label: "Antecedentes familiares", type: "RADIO", required: false, order: 4, options: ["true", "false"] },
      { id: "ansiedad", label: "Nivel de ansiedad", type: "SCALE", required: false, order: 5, scaleMin: 1, scaleMax: 10 },
    ],
    subsections: [],
  },
]
const COMPLETO = { motivo: "Dolor de cabeza frecuente", duracion: 5, inicio: "2026-06-01", nivel: "Moderado", antecedentes: true, ansiedad: 5 }

async function pedir(role: RoleKey, method: "get" | "post" | "put", path: string, data?: unknown) {
  const api = await apiAs(role)
  const r = await api[method](path, data === undefined ? undefined : { data })
  const body = await r.json().catch(() => null)
  await api.dispose()
  return { status: r.status(), body }
}

async function nuevoPatientTest() {
  const r = await pedir("psychologist", "post", "/api/v1/patientTests", { testId, clinicalHistoryId: historia, completedById: psicologo, submissionMode: "FORM" })
  if (![200, 201].includes(r.status)) throw new Error(`PatientTest: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`)
  const id = r.body?.id ?? r.body?.data?.id
  creados.patientTests.push(id)
  return id as string
}
async function enviar(responseData: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const r = await pedir("psychologist", "post", "/api/v1/form-submissions", { formTemplateId: plantillaId, responseData, completedById: psicologo, ...extra })
  const id = r.body?.id ?? r.body?.data?.id
  if (id) creados.submissions.push(id)
  return { ...r, id }
}

test.beforeAll(async () => {
  psicologo = await userIdByEmail("psychologist@gmail.com")
  const admin = await userIdByEmail("admin@gmail.com")
  const p = await createPatient({ psychologist: psicologo, body: { firstName: PREFIJO } })
  ;[{ clinicalHistoryId: historia }] = await sql<{ clinicalHistoryId: string }>(`SELECT "clinicalHistoryId" FROM "Patient" WHERE id = $1`, [p.id])
  ;[{ id: testId }] = await sql<{ id: string }>(`SELECT id FROM "Test" ORDER BY "createdAt" LIMIT 1`)
  const activa = await pedir("admin", "post", "/api/v1/form-templates", { name: `Triaje ${PREFIJO}`, fieldsSchema: CAMPOS, createdById: admin })
  expect([200, 201], JSON.stringify(activa.body).slice(0, 200)).toContain(activa.status)
  plantillaId = activa.body?.id ?? activa.body?.data?.id
  const inactiva = await pedir("admin", "post", "/api/v1/form-templates", { name: `Triaje inactiva ${PREFIJO}`, fieldsSchema: CAMPOS, createdById: admin })
  inactivaId = inactiva.body?.id ?? inactiva.body?.data?.id
  await pedir("admin", "put", `/api/v1/form-templates/${inactivaId}`, { isActive: false })
})
test.afterAll(async () => {
  await purgar("FormSubmission", creados.submissions)
  await purgar("PatientTest", creados.patientTests)
  await purgar("FormTemplate", (await sql<{ id: string }>(`SELECT id FROM "FormTemplate" WHERE name LIKE '%${PREFIJO}'`)).map((r) => r.id))
  await purgarPacientes((await sql<{ id: string }>(`SELECT id FROM "Patient" WHERE "firstName" = '${PREFIJO}'`)).map((r) => r.id))
})

test.describe("HU-0004 — Valores que se guardan (B)", () => {
  for (const [id, campo, valor] of [
    ["003", "motivo", "a"],
    ["008", "duracion", 0],
    ["009", "duracion", 1],
    ["010", "inicio", "2026-06-01"],
    ["015", "antecedentes", true],
    ["016", "antecedentes", false],
    ["019", "ansiedad", 1],
    ["020", "ansiedad", 2],
    ["021", "ansiedad", 9],
  ] as const) {
    // Casos CPF-HU04-PROT-003, CPF-HU04-PROT-008, CPF-HU04-PROT-009, CPF-HU04-PROT-010, CPF-HU04-PROT-015,
    // CPF-HU04-PROT-016, CPF-HU04-PROT-019, CPF-HU04-PROT-020 y CPF-HU04-PROT-021
    test(`CPF-HU04-PROT-${id} — ${campo} = ${JSON.stringify(valor)} se guarda en responseData (CA2)`, async () => {
      const r = await enviar({ ...COMPLETO, [campo]: valor })
      expect(r.status, JSON.stringify(r.body).slice(0, 200)).toBe(201)
      const [fila] = await sql<{ responseData: Record<string, unknown> }>(`SELECT "responseData" FROM "FormSubmission" WHERE id = $1`, [r.id])
      expect(fila.responseData[campo]).toEqual(valor)
    })
  }
})

test.describe("HU-0004 — Reglas del servidor (B)", () => {
  test("CPF-HU04-PROT-017 — un valor no booleano en 'Antecedentes familiares' se rechaza (CA2)", async () => {
    const r = await enviar({ ...COMPLETO, antecedentes: "si" })
    expect(r.status, "el backend guarda cualquier valor: no valida responseData contra la plantilla").toBe(400)
  })

  test("CPF-HU04-PROT-025 — plantilla activa y PatientTest sin respuesta: crea la respuesta y marca el modo FORM (CA2)", async () => {
    const pt = await nuevoPatientTest()
    await sql(`UPDATE "PatientTest" SET "submissionMode" = 'DOCUMENT' WHERE id = $1`, [pt])
    const r = await enviar(COMPLETO, { patientTestId: pt })
    expect(r.status).toBe(201)
    const [fila] = await sql<{ submissionMode: string }>(`SELECT "submissionMode" FROM "PatientTest" WHERE id = $1`, [pt])
    expect(fila.submissionMode).toBe("FORM")
  })

  test("CPF-HU04-PROT-026 — plantilla inactiva o inexistente: se rechaza (CA2)", async () => {
    const inactiva = await pedir("psychologist", "post", "/api/v1/form-submissions", { formTemplateId: inactivaId, responseData: COMPLETO, completedById: psicologo })
    expect([400, 404]).toContain(inactiva.status)
    const inexistente = await pedir("psychologist", "post", "/api/v1/form-submissions", { formTemplateId: "00000000-0000-4000-8000-000000000000", responseData: COMPLETO, completedById: psicologo })
    expect([400, 404]).toContain(inexistente.status)
  })

  test("CPF-HU04-PROT-027 — un PatientTest que ya tiene respuesta: 409 (CA2)", async () => {
    const pt = await nuevoPatientTest()
    expect((await enviar(COMPLETO, { patientTestId: pt })).status).toBe(201)
    expect((await enviar(COMPLETO, { patientTestId: pt })).status).toBe(409)
  })

  test("CPF-HU04-PROT-028 — falta un campo obligatorio en responseData: 400 (CA2)", async () => {
    const { motivo: _motivo, ...sinMotivo } = COMPLETO
    const r = await enviar(sinMotivo)
    expect(r.status, "se guardó sin 'Motivo de consulta': el backend no valida los obligatorios").toBe(400)
  })

  test("CPF-HU04-PROT-029 — editar el protocolo durante la cita: 200 con las respuestas nuevas (CA3)", async () => {
    const r = await enviar(COMPLETO)
    const edicion = await pedir("psychologist", "put", `/api/v1/form-submissions/${r.id}`, { responseData: { ...COMPLETO, motivo: "Insomnio" } })
    expect(edicion.status).toBe(200)
    const [fila] = await sql<{ responseData: Record<string, unknown> }>(`SELECT "responseData" FROM "FormSubmission" WHERE id = $1`, [r.id])
    expect(fila.responseData.motivo).toBe("Insomnio")
  })
})
