import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { hideDevtools } from "../../support/hallazgos"
import { limpiarSedes, sembrarSedes, type Sedes } from "../../support/sedes"

/**
 * Catálogo de Pruebas — HU-0029 (Filtro por sedes en el Dashboard Gerencial) · Módulos A y C (pantalla).
 * Dashboard gerencial en "/" con sesión de Gerencia. Sedes QA aisladas (ver support/sedes.ts).
 */
test.use({ storageState: storageStateFor("admin") })
test.afterAll(limpiarSedes)

let S: Sedes
test.beforeAll(async () => {
  S = await sembrarSedes()
})

async function abrir(page: Page) {
  await hideDevtools(page)
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "Dashboard gerencial" })).toBeVisible()
  await page.waitForLoadState("networkidle")
}
const sede = (page: Page) => page.getByLabel("Sede")
const tarjeta = async (page: Page, titulo: string) =>
  Number((await page.getByText(titulo, { exact: true }).locator("xpath=..").textContent())!.replace(titulo, "").replace(/[^\d.]/g, ""))

test.describe("HU-0029 — Selector de sede (CA1)", () => {
  test("TCN-PE-SED-GER-001 — el selector 'Sede' existe, inicia en 'Todas las sedes' y está habilitado", async ({ page }, testInfo) => {
    await abrir(page)
    await evidence(page, testInfo, "HU-0029 filtros del dashboard")
    await expect(sede(page)).toBeVisible()
    await expect(sede(page).locator("option:checked")).toHaveText("Todas las sedes")
    await expect(sede(page), "el selector está deshabilitado: 'El filtro por sede estará disponible cuando el servidor admita este cálculo'").toBeEnabled()
  })

  test("TCN-PE-SED-GER-002 — lista las sedes activas y no las inactivas", async ({ page }) => {
    await abrir(page)
    const opciones = await sede(page).locator("option").allInnerTexts()
    expect(opciones).toContain(S.nombreA)
    expect(opciones).not.toContain(S.nombreC)
  })
})

test.describe("HU-0029 — Recalcular al elegir una sede (CA2)", () => {
  test("TCN-PE-SED-GER-003 — elegir una sede recalcula KPIs y gráficos con datos de esa sede", async ({ page }) => {
    await abrir(page)
    const conSede: string[] = []
    page.on("request", (r) => r.url().includes("/dashboard/") && r.url().includes(`locationId=${S.a}`) && conSede.push(new URL(r.url()).pathname))
    await sede(page).selectOption({ label: S.nombreA }, { timeout: 5000 })
    await page.waitForLoadState("networkidle")
    expect(conSede.length, "no se pidió ningún indicador con locationId").toBeGreaterThanOrEqual(5)
    expect(await tarjeta(page, "Número de pacientes")).toBe(1)
    expect(await tarjeta(page, "Número de psicólogos")).toBe(1)
  })

  test("TCN-PE-SED-GER-016 — la sede se combina con período, psicólogo y consultorio", async ({ page }) => {
    await abrir(page)
    const urls: string[] = []
    page.on("request", (r) => r.url().includes("/dashboard/psychologists-with-patients") && urls.push(r.url()))
    await sede(page).selectOption({ label: S.nombreA }, { timeout: 5000 })
    await page.getByLabel("Período").selectOption("day")
    await page.waitForLoadState("networkidle")
    const ultima = new URL(urls.at(-1) ?? "http://x/")
    expect(ultima.searchParams.get("locationId")).toBe(S.a)
    expect(ultima.searchParams.get("from")).toBeTruthy()
  })
})

test.describe("HU-0029 — Maquetación y responsividad (CA3, CA4)", () => {
  test("TCN-PE-SED-GER-017 — grilla jerarquizada: filtros, KPIs arriba, luego gráficos, sin superposiciones (1440 px)", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await abrir(page)
    const y = async (t: string) => (await page.getByText(t, { exact: true }).first().boundingBox())!.y
    const kpi = await y("Número de pacientes")
    expect(await y("Filtros")).toBeLessThan(kpi)
    const graficos = await page.locator("svg.recharts-surface").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top + window.scrollY))
    expect(graficos.length).toBeGreaterThan(0)
    for (const g of graficos) expect(g).toBeGreaterThan(kpi)
    const cajas = await page.locator('main [data-slot="card"]').evaluateAll((els) =>
      els.map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0).map((r) => ({ x: r.left, y: r.top + window.scrollY, w: r.width, h: r.height }))
    )
    const choques: string[] = []
    cajas.forEach((p, i) => cajas.slice(i + 1).forEach((q, j) => {
      const dentro = (p.x >= q.x && p.y >= q.y && p.x + p.w <= q.x + q.w && p.y + p.h <= q.y + q.h) || (q.x >= p.x && q.y >= p.y && q.x + q.w <= p.x + p.w && q.y + q.h <= p.y + p.h)
      const cruzan = p.x < q.x + q.w - 1 && q.x < p.x + p.w - 1 && p.y < q.y + q.h - 1 && q.y < p.y + p.h - 1
      if (cruzan && !dentro) choques.push(`${i}/${i + j + 1}`)
    }))
    expect(choques, "tarjetas superpuestas").toEqual([])
  })

  test("TCN-PE-SED-GER-018 — a 375 px no hay scroll horizontal", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 })
    await abrir(page)
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth)
    expect(ancho).toBeLessThanOrEqual(375)
  })
})
