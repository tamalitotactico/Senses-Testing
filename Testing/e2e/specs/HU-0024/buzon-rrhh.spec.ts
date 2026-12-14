import fs from "node:fs"
import path from "node:path"
import { test, expect, type Locator, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { TESTING } from "../../../paths"
import { buzon, enviar, filaSugerencia, gestionar, token } from "../../support/buzon"

/**
 * Catálogo de Pruebas — HU-0024 · Módulo J (interfaz de RR. HH.): bandeja, ficha física,
 * detalle (clasificación, plan de acción, cierre), concurrencia y reporte mensual.
 * Frontend real contra backend real; los casos se crean por la API y se verifican en la base.
 */
const DOWNLOADS = path.join(TESTING, "reports", "downloads", "HU-0024")

const hideDevtools = (page: Page) =>
  page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style")
      style.textContent = ".tsqd-parent-container, .tsqd-open-btn-container { display: none !important; }"
      document.head.appendChild(style)
    })
  })

/** Contenedores de campo cuya etiqueta coincide (en la página o dentro de un diálogo). */
const campos = (root: Page | Locator, label: RegExp) => {
  const page = "page" in root && typeof root.page === "function" ? (root as Locator).page() : (root as Page)
  return root.locator("div.space-y-2").filter({ has: page.locator("label").filter({ hasText: label }) })
}
const campo = (root: Page | Locator, label: RegExp) => campos(root, label).last()
const filaCodigo = (page: Page, code: string) => page.locator("tbody tr").filter({ hasText: code })
const abrirDetalle = async (page: Page, id: string, code: string) => {
  await page.goto(`/suggestions/${id}`)
  await expect(page.getByRole("heading", { name: code })).toBeVisible()
}

test.describe("HU-0024 — Interfaz de RR. HH. (J)", () => {
  test.use({ storageState: storageStateFor("hr") })
  test.beforeEach(({ page }) => hideDevtools(page))

  test("TCN-PE-BUZ-RRH-055 — bandeja: búsqueda, canal y remitente, sin datos de contacto (CA4)", async ({ page }, testInfo) => {
    const tag = token()
    const anon = await enviar("admission", { message: `Bandeja anónima ${tag}` })
    const ident = await enviar("cashier", { message: `Bandeja identificada ${tag}`, contactConsent: true, contactName: `Contacto ${tag}`, contactPhone: "987000111" })
    await page.goto("/suggestions")
    await page.getByPlaceholder("Buscar código o texto").fill(tag)
    await expect(page.locator("tbody tr")).toHaveCount(2)
    await expect(filaCodigo(page, anon.code)).toContainText("Anónimo")
    await expect(filaCodigo(page, ident.code)).toContainText("Identificado")
    await expect(filaCodigo(page, ident.code)).toContainText("Sistema")
    await expect(page.getByText(`Contacto ${tag}`)).toHaveCount(0)
    await expect(page.getByText("2 registros")).toBeVisible()
    await evidence(page, testInfo, "HU-0024 bandeja")
  })

  test("TCN-PE-BUZ-RRH-056 — el filtro de canal 'Formulario público' de la bandeja funciona", async ({ page }, testInfo) => {
    await page.goto("/suggestions")
    await expect(page.locator("tbody tr").first()).toBeVisible()
    const response = page.waitForResponse((r) => r.url().includes("channel=PUBLIC_FORM"))
    await page.locator("select").filter({ has: page.locator('option[value="PUBLIC_FORM"]') }).selectOption("PUBLIC_FORM")
    const sent = await response
    await page.waitForTimeout(300)
    await evidence(page, testInfo, "HU-0024 filtro formulario publico")
    await expect(page.getByText("No se pudo cargar la bandeja"), `GET ?channel=PUBLIC_FORM → ${sent.status()}: el backend solo acepta SYSTEM y PHYSICAL_FORM`).toHaveCount(0)
  })

  test("TCN-PE-BUZ-RRH-057 — RR. HH. transcribe una ficha física sin importancia percibida", async ({ page }) => {
    const tag = token()
    await page.goto("/suggestions")
    await page.getByRole("button", { name: "Registrar ficha física" }).click()
    const dialog = page.locator(".fixed.inset-0")
    await campo(dialog, /^Procedencia/).locator("select").selectOption("PSYCHOLOGIST")
    await campo(dialog, /^Tipo de registro/).locator("select").selectOption("RECOGNITION")
    await campo(dialog, /^Área relacionada/).locator("select").selectOption("PSYCHOLOGICAL_CARE")
    await campo(dialog, /^Cuéntanos brevemente/).locator("textarea").fill(`Ficha física ${tag}`)
    await dialog.getByRole("button", { name: "Registrar ficha" }).click()
    await expect(dialog.getByRole("status")).toContainText("Código: REC-")
    const [caso] = (await buzon("hr", "get", "", { params: { q: tag } })).body.data
    expect(await filaSugerencia(caso.id)).toMatchObject({ channel: "PHYSICAL_FORM", perceivedImportance: null, authorId: null })
  })

  test("TCN-PE-BUZ-RRH-058 — la ficha física ofrece solo procedencias que el sistema acepta (Paciente)", async ({ page }, testInfo) => {
    await page.goto("/suggestions")
    await page.getByRole("button", { name: "Registrar ficha física" }).click()
    const dialog = page.locator(".fixed.inset-0")
    const procedencia = campo(dialog, /^Procedencia/).locator("select")
    const offered = await procedencia.locator("option").allInnerTexts()
    if (!offered.includes("Paciente")) return
    await procedencia.selectOption("PATIENT")
    await campo(dialog, /^Tipo de registro/).locator("select").selectOption("SUGGESTION")
    await campo(dialog, /^Área relacionada/).locator("select").selectOption("INFRASTRUCTURE")
    await campo(dialog, /^Cuéntanos brevemente/).locator("textarea").fill(`Ficha de paciente ${token()}`)
    const response = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/suggestions"))
    await dialog.getByRole("button", { name: "Registrar ficha" }).click()
    const sent = await response
    await page.waitForTimeout(300)
    await evidence(page, testInfo, "HU-0024 ficha fisica paciente")
    expect(sent.status(), `la ficha ofrece ${offered.filter(Boolean).join(", ")}; con "Paciente" el backend responde ${sent.status()} (solo admite personal)`).toBe(201)
  })

  test("TCN-PE-BUZ-RRH-059 — clasificar en el detalle: prioridad crítica, responsable y estado, con aviso e historial (CA3)", async ({ page }, testInfo) => {
    const receipt = await enviar("admission")
    await abrirDetalle(page, receipt.id, receipt.code)
    await campo(page, /^Prioridad$/).locator("select").selectOption("CRITICAL")
    await campos(page, /^Responsable$/).first().locator("input").fill("Coordinación QA")
    await campo(page, /^Estado$/).locator("select").selectOption("IN_ANALYSIS")
    await page.getByRole("button", { name: "Guardar clasificación" }).click()
    await expect(page.getByText("Prioridad crítica: requiere atención inmediata.")).toBeVisible()
    await expect(page.getByRole("listitem").last()).toContainText("HR User")
    await evidence(page, testInfo, "HU-0024 clasificacion")
    expect(await filaSugerencia(receipt.id)).toMatchObject({ priority: "CRITICAL", responsible: "Coordinación QA", status: "IN_ANALYSIS" })
  })

  test("TCN-PE-BUZ-RRH-060 — en el detalle se puede volver a 'Sin asignar' la prioridad y borrar el responsable", async ({ page }) => {
    const receipt = await enviar("admission")
    await gestionar(receipt.id, { priority: "HIGH", responsible: "Persona equivocada" }, 1)
    await abrirDetalle(page, receipt.id, receipt.code)
    await campo(page, /^Prioridad$/).locator("select").selectOption("")
    await campos(page, /^Responsable$/).first().locator("input").fill("")
    const response = page.waitForResponse((r) => r.request().method() === "PATCH")
    await page.getByRole("button", { name: "Guardar clasificación" }).click()
    const sent = (await response).request().postDataJSON()
    const row = await filaSugerencia(receipt.id)
    expect(
      { priority: row.priority, responsible: row.responsible },
      `la pantalla envió ${JSON.stringify(sent)}: reemplaza el vacío por el valor anterior`
    ).toEqual({ priority: null, responsible: null })
  })

  test("TCN-PE-BUZ-RRH-061 — en una observación se puede evaluar si es recurrente (el reporte lo usa) (CA3, CA5)", async ({ page }, testInfo) => {
    const receipt = await enviar("psychologist", { recordType: "OBSERVATION" })
    await abrirDetalle(page, receipt.id, receipt.code)
    await evidence(page, testInfo, "HU-0024 detalle observacion")
    await expect(page.getByText(/recurren/i).first(), "no hay ningún control de recurrencia; el reporte cuenta estas observaciones como 'sin evaluar'").toBeVisible({ timeout: 3000 })
  })

  test("TCN-PE-BUZ-RRH-062 — el detalle muestra el canal con su nombre ('Sistema'), no el código interno", async ({ page }) => {
    const receipt = await enviar("admission")
    await abrirDetalle(page, receipt.id, receipt.code)
    const canal = page.locator("p").filter({ hasText: /^Canal:/ })
    await expect(canal).toHaveText("Canal: Sistema")
  })

  test("TCN-PE-BUZ-RRH-063 — plan de acción en pantalla: agregar, acreditar evidencia y registrar resultado (CA3)", async ({ page }, testInfo) => {
    const receipt = await enviar("admission")
    await abrirDetalle(page, receipt.id, receipt.code)
    await campo(page, /^Acción/).locator("textarea").fill("Reorganizar la sala de espera")
    await campos(page, /^Responsable$/).last().locator("input").fill("Logística")
    await campo(page, /^Plazo$/).locator("input").fill("2026-12-15")
    await campo(page, /^Evidencia esperada$/).locator("input").fill("Fotos del antes y después")
    await page.getByRole("button", { name: "Agregar acción" }).click()
    await expect(page.getByText("Reorganizar la sala de espera")).toBeVisible()
    await expect(page.getByText("Logística · 2026-12-15")).toBeVisible()
    expect((await filaSugerencia(receipt.id)).status).toBe("ACTION_PLANNED")
    await page.getByLabel("Evidencia real de implementación").fill("Acta de entrega 2026-12-10")
    await page.getByLabel("Resultado de acción").selectOption("3")
    await expect(page.getByText("Resultado: 3 · Mejoró significativamente")).toBeVisible()
    await evidence(page, testInfo, "HU-0024 plan de accion")
    const [action] = (await buzon("hr", "get", `/${receipt.id}`)).body.actions
    expect(action).toMatchObject({ implementationEvidence: "Acta de entrega 2026-12-10", resultScore: 3 })
  })

  test("TCN-PE-BUZ-RRH-064 — cerrar con resultado y criterio, y reabrir desde la pantalla (CA3)", async ({ page }, testInfo) => {
    const receipt = await enviar("admission")
    await abrirDetalle(page, receipt.id, receipt.code)
    const cierre = page.locator("div.space-y-3").filter({ has: page.getByRole("button", { name: "Cerrar registro" }) })
    await expect(page.getByRole("button", { name: "Cerrar registro" })).toBeDisabled()
    await campo(page, /^Resultado$/).locator("select").selectOption("2")
    await campo(page, /^Criterio de cierre$/).locator("select").selectOption("ADMINISTRATIVE")
    await expect(page.getByRole("button", { name: "Cerrar registro" }), "administrativo sin justificación").toBeDisabled()
    await campo(page, /^Justificación/).locator("textarea").fill("Duplicado")
    await cierre.getByRole("button", { name: "Cerrar registro" }).click()
    await expect(page.getByText("Registro cerrado")).toBeVisible()
    await expect(page.getByText("Cierre administrativo · Resultado 2")).toBeVisible()
    await evidence(page, testInfo, "HU-0024 cerrado")
    await page.getByRole("button", { name: "Reabrir registro" }).click()
    await expect(page.getByText("Resultado y cierre")).toBeVisible()
    expect(await filaSugerencia(receipt.id)).toMatchObject({ status: "IN_ANALYSIS", closureReason: null })
  })

  test("TCN-PE-BUZ-RRH-065 — si otra persona modificó el caso, la pantalla avisa y no pisa el cambio", async ({ page }) => {
    const receipt = await enviar("admission")
    await abrirDetalle(page, receipt.id, receipt.code)
    await gestionar(receipt.id, { responsible: "Cambio de otra persona" }, 1)
    await campos(page, /^Responsable$/).first().locator("input").fill("Mi cambio")
    await page.getByRole("button", { name: "Guardar clasificación" }).click()
    await expect(page.getByText(/No se guardaron los cambios.*actualizado por otra persona/)).toBeVisible()
    expect((await filaSugerencia(receipt.id)).responsible).toBe("Cambio de otra persona")
  })

  test("TCN-PE-BUZ-RRH-066 — un mensaje con HTML o script se muestra como texto y no se ejecuta", async ({ page }) => {
    const payload = `<img src=x onerror="window.__xss=1"><script>window.__xss=2</script> ${token()}`
    const receipt = await enviar("admission", { message: payload })
    const dialogs: string[] = []
    page.on("dialog", (d) => { dialogs.push(d.message()); void d.dismiss() })
    await abrirDetalle(page, receipt.id, receipt.code)
    await expect(page.getByText(payload)).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined()
    expect(dialogs).toEqual([])
  })

  test("TCN-PE-BUZ-RRH-067 — reporte del mes en pantalla y exportación a PDF y Excel (CA5)", async ({ page }, testInfo) => {
    const month = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit" }).format(new Date())
    const expected = (await buzon("hr", "get", "/report", { params: { month } })).body.metrics.receivedCount
    await page.goto("/suggestions/report")
    await page.getByLabel(/mes/i).or(page.locator('input[type="month"]')).first().fill(month)
    const recibidos = page.locator("div").filter({ has: page.getByText("Recibidos", { exact: true }) }).locator("p.text-2xl").first()
    await expect(recibidos).toHaveText(String(expected))
    await evidence(page, testInfo, "HU-0024 reporte mensual")
    fs.mkdirSync(DOWNLOADS, { recursive: true })
    for (const [button, ext] of [["Exportar PDF", "pdf"], ["Exportar Excel", "xlsx"]]) {
      const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: button }).click()])
      expect(download.suggestedFilename()).toBe(`buzon-sugerencias-${month}.${ext}`)
      await download.saveAs(path.join(DOWNLOADS, `ui-${download.suggestedFilename()}`))
    }
  })

  test("TCN-PE-BUZ-RRH-068 — el mes por defecto del reporte es el mes de Lima (31/10 a las 20:00 sigue siendo octubre)", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-10-31T20:00:00-05:00"))
    await page.goto("/suggestions/report")
    const value = await page.locator('input[type="month"]').inputValue()
    expect(value, "toma el mes de la fecha UTC (01/11 01:00 UTC)").toBe("2026-10")
  })
})
