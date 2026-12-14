import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor, type RoleKey } from "../../fixtures/users"
import { userIdByEmail } from "../../support/data"
import { buzon, filaSugerencia, token } from "../../support/buzon"

/**
 * Catálogo de Pruebas — HU-0024 · Módulo J (interfaz del colaborador y acceso por rol).
 * Frontend real contra backend real. Lo enviado por pantalla se verifica en la BASE.
 *
 * Los <Label> del formulario no están asociados a sus campos (no hay htmlFor/id), así que los
 * campos se ubican por el contenedor que contiene el texto de la etiqueta.
 */
const hideDevtools = (page: Page) =>
  page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style")
      style.textContent = ".tsqd-parent-container, .tsqd-open-btn-container { display: none !important; }"
      document.head.appendChild(style)
    })
  })

const campo = (page: Page, label: RegExp) =>
  page.locator("div.space-y-2").filter({ has: page.locator("label").filter({ hasText: label }) }).last()

/** Llena el formulario del colaborador. `skip` omite campos para probar validaciones. */
async function llenar(page: Page, message: string, options: { importance?: string | null; contact?: { name?: string; phone?: string } } = {}) {
  await campo(page, /^Procedencia/).locator("select").selectOption("ADMINISTRATIVE_STAFF")
  await campo(page, /^Tipo de registro/).locator("select").selectOption("OBSERVATION")
  await campo(page, /^Área relacionada/).locator("select").selectOption("ADMISSION")
  await campo(page, /^Cuéntanos brevemente/).locator("textarea").fill(message)
  if (options.contact) {
    await page.getByLabel("Sí, pueden comunicarse conmigo").check()
    if (options.contact.name) await campo(page, /^Nombre \(opcional\)/).locator("input").fill(options.contact.name)
    if (options.contact.phone) await campo(page, /^Celular \(opcional\)/).locator("input").fill(options.contact.phone)
  }
  if (options.importance !== null) await page.getByRole("radio", { name: options.importance ?? "Media", exact: true }).check()
}

/** Busca el caso enviado (por su token) como RR. HH. */
async function casoPorToken(tag: string) {
  const list = await buzon("hr", "get", "", { params: { q: tag } })
  return list.body.data as { id: string; code: string }[]
}

test.describe("HU-0024 — Menú y acceso por rol en la interfaz (J)", () => {
  const menu = (page: Page) => page.locator('[data-sidebar="menu-button"]')

  for (const [role, expected] of [
    ["admission", "Buzón de sugerencias"],
    ["cashier", "Buzón de sugerencias"],
    ["psychologist", "Buzón de sugerencias"],
    ["hr", "Gestión del buzón"],
    ["admin", null],
  ] as [RoleKey, string | null][]) {
    test(`TCN-PE-BUZ-RRH-047 — menú del rol ${role}: ${expected ?? "sin buzón"} (CA1, CA4)`, async ({ browser }) => {
      const context = await browser.newContext({ storageState: storageStateFor(role) })
      const page = await context.newPage()
      await page.goto("/")
      await expect(menu(page).first()).toBeVisible()
      const items = await menu(page).allInnerTexts()
      if (expected) expect(items.map((t) => t.trim())).toContain(expected)
      else expect(items.join("|")).not.toMatch(/buzón/i)
      await context.close()
    })
  }

  test("TCN-PE-BUZ-RRH-048 — Admisión no entra a la bandeja ni al reporte de RR. HH. (CA4)", async ({ browser }) => {
    const context = await browser.newContext({ storageState: storageStateFor("admission") })
    const page = await context.newPage()
    for (const url of ["/suggestions", "/suggestions/report"]) {
      await page.goto(url)
      await expect(page, url).toHaveURL(/access-denied|not-found/)
    }
    await context.close()
  })
})

test.describe("HU-0024 — El colaborador envía desde la pantalla (J)", () => {
  test.use({ storageState: storageStateFor("admission") })
  test.beforeEach(async ({ page }) => {
    await hideDevtools(page)
    await page.goto("/suggestions/new")
    await expect(page.getByText("Este buzón no es un canal de emergencia")).toBeVisible()
  })

  test("TCN-PE-BUZ-RRH-049 — envío anónimo: confirmación con el código y sin identidad guardada (CA1, CA2)", async ({ page }, testInfo) => {
    const tag = token()
    await test.step("1. Completar el formulario dejando 'No, prefiero mantenerlo anónimo'", () => llenar(page, `Anónimo desde la UI ${tag}`))
    await test.step("2. Pulsar 'Enviar'", () => page.getByRole("button", { name: "Enviar" }).click())
    const status = page.getByRole("status")
    await expect(status).toContainText(/Gracias.*Código: (SUG|OBS|REC|SIT)-\d{4}-\d{3,}/)
    await evidence(page, testInfo, "HU-0024 envio anonimo")
    const [caso] = await casoPorToken(tag)
    await expect(status).toContainText(caso.code)
    expect(await filaSugerencia(caso.id)).toMatchObject({ isAnonymous: true, authorId: null, contactName: null, contactPhone: null, channel: "SYSTEM" })
    await expect(campo(page, /^Cuéntanos brevemente/).locator("textarea"), "el formulario se limpia").toHaveValue("")
  })

  test("TCN-PE-BUZ-RRH-050 — envío identificado: guarda autor y celular normalizado (CA2)", async ({ page }) => {
    const tag = token()
    await llenar(page, `Identificado desde la UI ${tag}`, { contact: { name: "Ana Admisión", phone: "987 654 321" } })
    await page.getByRole("button", { name: "Enviar" }).click()
    await expect(page.getByRole("status")).toContainText("Código")
    const [caso] = await casoPorToken(tag)
    expect(await filaSugerencia(caso.id)).toMatchObject({
      isAnonymous: false, authorId: await userIdByEmail("admission@gmail.com"), contactName: "Ana Admisión", contactPhone: "+51987654321",
    })
  })

  test("TCN-PE-BUZ-RRH-051 — enviar vacío muestra qué falta, en español y sin llamar al servidor (CA1)", async ({ page }, testInfo) => {
    const posts: string[] = []
    page.on("request", (r) => r.method() === "POST" && r.url().includes("/suggestions") && posts.push(r.url()))
    await page.getByRole("button", { name: "Enviar" }).click()
    const alerts = page.getByRole("alert")
    await expect(alerts.first()).toBeVisible()
    const texts = await alerts.allInnerTexts()
    await evidence(page, testInfo, "HU-0024 validaciones vacio")
    expect(posts, "no se envía nada").toEqual([])
    expect(texts.length, "procedencia, tipo, área y descripción").toBeGreaterThanOrEqual(4)
    expect(texts.join(" | "), `mensajes mostrados: ${texts.join(" | ")}`).not.toMatch(/Required|Invalid|Expected|received/)
  })

  test("TCN-PE-BUZ-RRH-052 — la importancia percibida obligatoria se valida en pantalla (CA1)", async ({ page }, testInfo) => {
    const tag = token()
    await llenar(page, `Sin importancia ${tag}`, { importance: null })
    const response = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/suggestions"), { timeout: 5000 }).catch(() => null)
    await page.getByRole("button", { name: "Enviar" }).click()
    const sent = await response
    await evidence(page, testInfo, "HU-0024 sin importancia")
    const alerts = (await page.getByRole("alert").allInnerTexts()).join(" | ")
    expect(
      alerts,
      `se envió igual (POST ${sent?.status() ?? "—"}) y la pantalla solo dice: "${alerts}" — no indica que falta la importancia percibida`
    ).toMatch(/importancia/i)
  })

  test("TCN-PE-BUZ-RRH-053 — un celular inválido se informa como tal (no un error genérico)", async ({ page }, testInfo) => {
    await llenar(page, `Celular malo ${token()}`, { contact: { phone: "12345" } })
    await page.getByRole("button", { name: "Enviar" }).click()
    await expect(page.getByRole("alert").first()).toBeVisible()
    await evidence(page, testInfo, "HU-0024 celular invalido")
    const alerts = (await page.getByRole("alert").allInnerTexts()).join(" | ")
    expect(alerts, `la pantalla dice: "${alerts}"`).toMatch(/celular|tel[eé]fono/i)
  })
})

test.describe("HU-0024 — Formulario público /buzon (J)", () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test("TCN-PE-BUZ-RRH-054 — el formulario público /buzon registra el mensaje sin iniciar sesión", async ({ page }, testInfo) => {
    await hideDevtools(page)
    await page.goto("/buzon")
    await expect(page.getByRole("heading", { name: /Buzón institucional/ })).toBeVisible()
    await campo(page, /^Procedencia/).locator("select").selectOption("PATIENT")
    await campo(page, /^Tipo de registro/).locator("select").selectOption("SUGGESTION")
    await campo(page, /^Área relacionada/).locator("select").selectOption("INFRASTRUCTURE")
    await campo(page, /^Cuéntanos brevemente/).locator("textarea").fill(`Desde el buzón público ${token()}`)
    await page.getByRole("radio", { name: "Media", exact: true }).check()
    const response = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/suggestions"))
    await page.getByRole("button", { name: "Enviar" }).click()
    const sent = await response
    await page.waitForTimeout(500)
    await evidence(page, testInfo, "HU-0024 buzon publico")
    const alerts = (await page.getByRole("alert").allInnerTexts()).join(" | ")
    expect(sent.status(), `POST ${new URL(sent.url()).pathname} → ${sent.status()}; la pantalla dice: "${alerts}"`).toBe(201)
    await expect(page.getByRole("status")).toContainText("Código")
  })
})
