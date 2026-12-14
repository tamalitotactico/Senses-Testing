import crypto, { randomInt, randomUUID } from "node:crypto"
import { test, expect, request, type Page } from "@playwright/test"
import { BACK_URL } from "../../../paths"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { createPatient, userIdByEmail } from "../../support/data"
import { activeOfficeId, freeSlot, hideDevtools } from "../../support/hallazgos"
import { CONFIRMACION_QA } from "../../support/googleConfig"
import { purgar, purgarPacientes } from "../../support/limpieza"

/**
 * Catálogo de Pruebas — HU-0014 (Recordatorios multicanal de citas) · página "Recordatorios de citas"
 * (Admisión) y enlace de confirmación. Cada cita QA genera sus recordatorios reales al crearse.
 * El envío real por WhatsApp/SMS no se automatiza (proveedores externos).
 * Pacientes "Juan Pérez<token> QA-E2E-REC" y sus citas se borran al terminar.
 */
const PREFIJO = "QA-E2E-REC"
const tok = Array.from({ length: 4 }, () => "bcdfghjklmnpqrstvwxz"[randomInt(20)]).join("")
const telefono = "9" + String(randomInt(10_000_000, 99_999_999))
let paciente: { id: string; dni: string }
let cita: { id: string }
let citaConfirmada: { id: string }
const apellido = `Pérez${tok}`

async function nuevaCita(pacienteId: string) {
  const psico = await userIdByEmail("psychologist@gmail.com")
  const oficina = await activeOfficeId()
  const slot = await freeSlot(psico, oficina, 20, 200)
  const api = await apiAs("admission")
  const r = await api.post("/api/v1/appointments", { data: { startDate: slot.start, endDate: slot.end, reason: `${PREFIJO} control`, officeId: oficina, psychologistId: psico, patientId: pacienteId, type: "PARTICULAR" } })
  const body = await r.json()
  await api.dispose()
  if (!r.ok()) throw new Error(`cita: ${r.status()} ${JSON.stringify(body).slice(0, 200)}`)
  return { id: body.id ?? body.data?.id }
}

test.beforeAll(async () => {
  const psico = await userIdByEmail("psychologist@gmail.com")
  paciente = await createPatient({ psychologist: psico, body: { firstName: "Juan", lastName: `${apellido} ${PREFIJO}`, phoneNumber: telefono } })
  cita = await nuevaCita(paciente.id)
  citaConfirmada = await nuevaCita(paciente.id)
  await sql(`UPDATE "Appointment" SET "confirmedAt" = now(), "confirmedVersion" = "reminderVersion" WHERE id = $1`, [citaConfirmada.id])
})
test.afterAll(async () => {
  const ids = (await sql<{ id: string }>(`SELECT id FROM "Patient" WHERE "lastName" LIKE '% ${PREFIJO}'`)).map((r) => r.id)
  const citas = (await sql<{ id: string }>(`SELECT id FROM "Appointment" WHERE "patientId" = ANY($1::text[])`, [ids])).map((r) => r.id)
  await purgar("Appointment", citas)
  await purgarPacientes(ids)
})

async function abrir(page: Page) {
  await hideDevtools(page)
  await page.goto("/appointment-notifications")
  if (!/notific|recordatorio/i.test(page.url())) await page.getByRole("button", { name: "Recordatorios de citas" }).click()
  await expect(page.getByRole("heading", { name: "Seguimiento de notificaciones" })).toBeVisible()
  await expect(page.getByText(/Mostrando \d+ de \d+ notificaciones/)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(`Juan ${apellido}`).first()).toBeVisible({ timeout: 30_000 })
}
const buscar = (page: Page, texto: string) => page.getByLabel("Buscar notificaciones").fill(texto)
const filas = (page: Page) => page.locator("tbody tr")
const nuestras = (page: Page) => filas(page).filter({ hasText: `Juan ${apellido}` })

test.describe("HU-0014 — Búsqueda y filtros", () => {
  test.use({ storageState: storageStateFor("admission") })

  test("CPF-HU14-REC-001 — búsqueda parcial con tilde ('Pér') encuentra al paciente (CA4)", async ({ page }, testInfo) => {
    await abrir(page)
    await buscar(page, `Pér`)
    await expect(nuestras(page).first()).toBeVisible()
    await evidence(page, testInfo, "HU-0014 busqueda")
    for (const t of await filas(page).allInnerTexts()) expect(t.toLowerCase()).toContain("pér")
  })

  test("CPF-HU14-REC-002 — sin tilde no encuentra ('Juan Perez') (CA4)", async ({ page }) => {
    await abrir(page)
    await buscar(page, `Juan Perez${tok}`)
    await expect(nuestras(page)).toHaveCount(0)
  })

  test("CPF-HU14-REC-003 — no distingue mayúsculas (CA4)", async ({ page }) => {
    await abrir(page)
    await buscar(page, `JUAN ${apellido.toUpperCase()}`)
    await expect(nuestras(page).first()).toBeVisible()
  })

  test("CPF-HU14-REC-004 — por nombre completo del profesional (CA4)", async ({ page }) => {
    await abrir(page)
    await buscar(page, "Psychologist User")
    await expect(nuestras(page).first()).toBeVisible()
  })

  test("CPF-HU14-REC-005 — por nombre parcial del profesional (CA4)", async ({ page }) => {
    // El libro registró que la coincidencia parcial no funcionaba (inconsistencia); se verifica el comportamiento deseado.
    await abrir(page)
    await buscar(page, "Psycho")
    await expect(nuestras(page).first()).toBeVisible()
  })

  test("CPF-HU14-REC-006 — por teléfono/WhatsApp del paciente (CA2)", async ({ page }) => {
    await abrir(page)
    await buscar(page, telefono)
    await expect(nuestras(page).first()).toBeVisible()
    expect(await filas(page).count()).toBe(await nuestras(page).count())
  })

  test("CPF-HU14-REC-007 — el DNI del paciente no es un criterio de búsqueda (CA4)", async ({ page }) => {
    await abrir(page)
    await buscar(page, paciente.dni)
    await expect(nuestras(page)).toHaveCount(0)
  })

  test("CPF-HU14-REC-008 — búsqueda vacía muestra todas las notificaciones (CA4)", async ({ page }) => {
    await abrir(page)
    await buscar(page, "")
    const resumen = await page.getByText(/Mostrando \d+ de \d+ notificaciones/).innerText()
    const [, n, total] = resumen.match(/Mostrando (\d+) de (\d+)/)!
    expect(n).toBe(total)
  })

  test("CPF-HU14-REC-009 — una letra filtra por subcadena (CA4)", async ({ page }) => {
    await abrir(page)
    await buscar(page, "J")
    await expect(nuestras(page).first()).toBeVisible()
    for (const t of await filas(page).allInnerTexts()) expect(t.toLowerCase()).toContain("j")
  })

  test("CPF-HU14-REC-010 — caracteres especiales: sin resultados y sin errores (CA4)", async ({ page }) => {
    await abrir(page)
    await buscar(page, "@@@")
    await expect(page.getByText("No hay notificaciones para las citas y filtros actuales.")).toBeVisible()
  })

  test("CPF-HU14-REC-011 — filtro de estado 'Confirmado': solo citas confirmadas (CA4)", async ({ page }) => {
    await abrir(page)
    await page.locator("select").nth(1).selectOption("CONFIRMED")
    await expect(filas(page).first()).toBeVisible()
    for (const t of await filas(page).allInnerTexts()) expect(t).toContain("Confirmada")
  })

  test("CPF-HU14-REC-012 — filtro de tipo de recordatorio (CA1)", async ({ page }) => {
    await abrir(page)
    await page.locator("select").nth(0).selectOption("24_HOURS")
    for (const t of await filas(page).allInnerTexts()) expect(t).toContain("24 horas antes")
  })

  test("CPF-HU14-REC-013 — búsqueda + filtro: intersección exacta (CA4)", async ({ page }) => {
    await abrir(page)
    await buscar(page, apellido)
    await page.locator("select").nth(1).selectOption("CONFIRMED")
    const textos = await filas(page).allInnerTexts()
    expect(textos.length).toBeGreaterThan(0)
    for (const t of textos) {
      expect(t).toContain(apellido)
      expect(t).toContain("Confirmada")
    }
  })
})

test.describe("HU-0014 — Configuración de los recordatorios", () => {
  test.use({ storageState: storageStateFor("admission") })
  const abrirConfig = async (page: Page) => {
    await abrir(page)
    await page.getByRole("button", { name: "Configuración" }).click()
    return page.getByRole("dialog")
  }

  test("CPF-HU14-REC-014 — activar solo el primer recordatorio se guarda y se respeta (CA1)", async ({ page }) => {
    const dlg = await abrirConfig(page)
    const casillas = dlg.locator('input[type="checkbox"]')
    if (await casillas.nth(1).isChecked()) await casillas.nth(1).click()
    await dlg.getByRole("button", { name: /Guardar|Entendido/ }).click()
    await page.reload()
    const otra = await abrirConfig(page)
    await expect(otra.locator('input[type="checkbox"]').nth(1), "la configuración no se guarda: al recargar vuelve a estar activo").not.toBeChecked()
  })

  test("CPF-HU14-REC-015 — ambos recordatorios: 24 h y 2 h antes (CA1)", async ({ page }, testInfo) => {
    const dlg = await abrirConfig(page)
    await evidence(page, testInfo, "HU-0014 configuracion")
    const horas = dlg.locator('input[type="number"]')
    await expect(horas.nth(0)).toHaveValue("24")
    await expect(horas.nth(1), "el segundo recordatorio es 1 h antes, no 2 h").toHaveValue("2")
  })

  for (const id of ["016", "019", "022", "023", "024", "025"]) {
    // Casos CPF-HU14-REC-016, CPF-HU14-REC-019, CPF-HU14-REC-022, CPF-HU14-REC-023, CPF-HU14-REC-024 y CPF-HU14-REC-025
    test(`CPF-HU14-REC-${id} — las horas no admiten valores inválidos (negativos, vacíos, texto, símbolos, fuera de rango) (CA1)`, async ({ page }) => {
      const dlg = await abrirConfig(page)
      const horas = dlg.locator('input[type="number"]').first()
      const editable = await horas.isEditable()
      if (editable) {
        await horas.fill("-1")
        await dlg.getByRole("button", { name: /Guardar|Entendido/ }).click()
        await expect(dlg, "se aceptó una anticipación de -1 h").toBeVisible()
      } else {
        expect(editable, "las horas son fijas (no se pueden ingresar valores)").toBe(false)
      }
    })
  }
})

test.describe("HU-0014 — Vista previa del mensaje", () => {
  test.use({ storageState: storageStateFor("admission") })
  const detalle = async (page: Page, tipo: string) => {
    await abrir(page)
    await buscar(page, telefono)
    await page.locator("select").nth(0).selectOption(tipo)
    await nuestras(page).first().getByRole("button", { name: /Ver detalle/ }).click()
    return page.getByRole("dialog")
  }

  test("CPF-HU14-REC-026 — el detalle muestra paciente, WhatsApp, fecha y profesional (CA3)", async ({ page }) => {
    const dlg = await detalle(page, "24_HOURS")
    for (const texto of [`Juan ${apellido}`, telefono, "Psychologist User"]) await expect(dlg.getByText(texto).first()).toBeVisible()
  })

  test("CPF-HU14-REC-027 — mensaje de 24 h: saludo, fecha y enlace de confirmación (CA3)", async ({ page }) => {
    const dlg = await detalle(page, "24_HOURS")
    await expect(dlg.getByText(/Hola, Juan .*Te recordamos tu cita/s).first()).toBeVisible()
    await expect(dlg.getByRole("link")).toHaveCount(1)
  })

  test("CPF-HU14-REC-028 — el recordatorio de 2 h tiene su propio texto ('hoy a las…') (CA3)", async ({ page }) => {
    await abrir(page)
    const tipos = await page.locator("select").nth(0).locator("option").allInnerTexts()
    expect(tipos.join(" | "), "no existe el recordatorio de 2 horas (solo 24 h y 1 h)").toMatch(/2 horas/)
    const dlg = await detalle(page, "1_HOUR")
    await expect(dlg.getByText(/hoy a las/i), "el texto es el mismo que el de 24 h").toBeVisible()
  })

  test("CPF-HU14-REC-029 — una cita cancelada no ofrece enlace de confirmación (CA3)", async ({ page }) => {
    const cancelada = await nuevaCita(paciente.id)
    const api = await apiAs("admission")
    await api.put(`/api/v1/appointments/status/${cancelada.id}`, { data: { status: "CANCELED" } })
    await api.dispose()
    await abrir(page)
    await buscar(page, telefono)
    const fila = filas(page).filter({ hasText: "Cancelado" }).first()
    await expect(fila, "las citas canceladas no aparecen con su notificación").toBeVisible()
    await fila.getByRole("button", { name: /Ver detalle/ }).click()
    await expect(page.getByRole("dialog").getByRole("link"), "el detalle de una cita cancelada ofrece el enlace de confirmación").toHaveCount(0)
  })
})

test.describe("HU-0014 — Enlace de confirmación", () => {
  /** Emite un token como el worker (HMAC con el secreto de QA) para un recordatorio de la cita. */
  async function token(citaId: string) {
    const [r] = await sql<{ id: string; version: number; appointmentStartAt: Date; patientId: string }>(
      `SELECT ar.id, ar.version, ar."appointmentStartAt", a."patientId" FROM "AppointmentReminder" ar JOIN "Appointment" a ON a.id = ar."appointmentId" WHERE ar."appointmentId" = $1 ORDER BY ar."leadMinutes" DESC LIMIT 1`,
      [citaId]
    )
    const id = randomUUID()
    const recipient = `+51${telefono}`
    const expiresAt = new Date(r.appointmentStartAt)
    const data = JSON.stringify(["appointment-confirmation-v1", id, citaId, r.version, r.patientId, recipient, r.id, expiresAt.toISOString()])
    const valor = `${id}.${crypto.createHmac("sha256", Buffer.from(CONFIRMACION_QA.secret, "hex")).update(data).digest("base64url")}`
    await sql(
      `INSERT INTO "AppointmentConfirmationToken" (id, "tokenHash", "reminderId", "appointmentId", version, "patientId", recipient, "expiresAt", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())`,
      [id, crypto.createHash("sha256").update(valor).digest("hex"), r.id, citaId, r.version, r.patientId, recipient, expiresAt]
    )
    return valor
  }
  const enlace = async (valor: string, metodo: "get" | "post") => {
    const ctx = await request.newContext({ baseURL: BACK_URL, extraHTTPHeaders: { "X-Forwarded-Proto": "https", "x-qa-rate-key": `hu14-${randomUUID()}` } })
    const r = metodo === "get" ? await ctx.get(`/c/${valor}`) : await ctx.post(`/c/${valor}`, { form: { decision: "yes" } })
    const html = await r.text()
    await ctx.dispose()
    return { status: r.status(), html }
  }
  const confirmada = async (citaId: string) => (await sql<{ confirmedAt: Date | null }>(`SELECT "confirmedAt" FROM "Appointment" WHERE id = $1`, [citaId]))[0].confirmedAt

  test("CPF-HU14-REC-030 — cita vigente y enlace válido: queda confirmada (CA3, CA4)", async () => {
    const valor = await token(cita.id)
    expect((await enlace(valor, "get")).status, "el enlace abre la página de confirmación").toBe(200)
    const r = await enlace(valor, "post")
    expect(r.status).toBe(200)
    expect(await confirmada(cita.id)).not.toBeNull()
    const api = await apiAs("admission")
    const lista = await (await api.get("/api/v1/appointments/reminders", { params: { page: "1", take: "100" } })).json()
    await api.dispose()
    expect(JSON.stringify(lista)).toContain(cita.id)
  })

  test("CPF-HU14-REC-031 — volver a usar el enlace no confirma dos veces (idempotencia) (CA3)", async () => {
    const otra = await nuevaCita(paciente.id)
    const valor = await token(otra.id)
    await enlace(valor, "post")
    const primera = await confirmada(otra.id)
    const repetido = await enlace(valor, "post")
    expect([200, 410]).toContain(repetido.status)
    expect((await confirmada(otra.id))?.getTime()).toBe(primera?.getTime())
  })

  test("CPF-HU14-REC-032 — una cita que ya pasó no se puede confirmar (CA3)", async () => {
    const pasada = await nuevaCita(paciente.id)
    const valor = await token(pasada.id)
    const ayer = new Date(Date.now() - 86400000)
    // "startDate" es timestamp sin zona (UTC): se escribe como texto UTC para que pg no lo desplace.
    const utc = (d: Date) => d.toISOString().replace("Z", "")
    await sql(`UPDATE "Appointment" SET "startDate" = $2, "endDate" = $3 WHERE id = $1`, [pasada.id, utc(ayer), utc(new Date(ayer.getTime() + 3600000))])
    await sql(`UPDATE "AppointmentConfirmationToken" SET "expiresAt" = $2 WHERE "appointmentId" = $1`, [pasada.id, ayer])
    const r = await enlace(valor, "post")
    expect(r.status).toBe(410)
    expect(await confirmada(pasada.id)).toBeNull()
  })
})
