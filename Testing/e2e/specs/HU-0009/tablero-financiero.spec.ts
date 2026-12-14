import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { apiAs } from "../../support/api"
import { hideDevtools, money } from "../../support/hallazgos"
import { cobro, diasLibres, egreso, enLima, inicioLima, limpiarFinanzas, sumarDias } from "../../support/finanzas"

/**
 * Catálogo de Pruebas — HU-0009 · Módulos B, C (flujo diario) y D en el tablero de Gerencia.
 *
 * El flujo de fondos por día (saldo inicial, ingresos, egresos, saldo final) lo calcula la pantalla
 * a partir de ingresos, egresos y balance de la API, así que esos casos se prueban aquí.
 * Se siembran 3 días seguidos del pasado sin otros movimientos y se usa el rango "Personalizado":
 *   D1: cobro S/ 300 (Efectivo, 10:00) y egreso VARIABLE S/ 80 (11:00).
 *   D2: sin movimientos.
 *   D3: cobro S/ 100 (Yape, 19:30 Lima = 00:30 UTC del día siguiente), cobro S/ 50 (Tarjeta, 23:59),
 *       egreso FIXED S/ 40 y egreso ASSET S/ 25.
 */
let D1: string, D2: string, D3: string
const fecha = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`

test.beforeAll(async () => {
  ;[D1, D2, D3] = await diasLibres(3)
  await cobro(300, { pago: "CASH", paidAt: enLima(D1, "10:00") })
  await egreso(80, { tipo: "VARIABLE", fecha: enLima(D1, "11:00") })
  await cobro(100, { pago: "YAPE", paidAt: enLima(D3, "19:30") })
  await cobro(50, { pago: "CARD", paidAt: enLima(D3, "23:59") })
  await egreso(40, { tipo: "FIXED", fecha: enLima(D3, "12:00") })
  await egreso(25, { tipo: "ASSET", fecha: enLima(D3, "13:00") })
})
test.afterAll(limpiarFinanzas)

test.use({ storageState: storageStateFor("admin") })

async function abrir(page: Page, desde: string, hasta: string) {
  await hideDevtools(page)
  await page.goto("/financial-dashboard")
  await page.getByRole("button", { name: "Personalizado" }).click()
  const fechas = page.locator('input[type="date"]')
  await fechas.nth(0).fill(desde)
  await fechas.nth(1).fill(hasta)
  await expect(page.getByRole("heading", { name: "Flujo de Fondos" })).toBeVisible()
  await page.waitForLoadState("networkidle")
}

const kpi = async (page: Page, titulo: RegExp) => money(await page.getByText(titulo).locator("xpath=following-sibling::p[1]").textContent())

/** Filas del flujo: { fecha, anterior, ingresos, totalEgresos, final }. */
async function filasFlujo(page: Page) {
  const tabla = page.getByRole("heading", { name: "Flujo de Fondos" }).locator("xpath=../..")
  const filas = await tabla.locator("tbody tr").all()
  const out = []
  for (const fila of filas) {
    const c = await fila.locator("td").allTextContents()
    if (c.length < 8) continue
    out.push({ fecha: c[0], anterior: money(c[1]), ingresos: money(c[2]), fijos: money(c[3]), variables: money(c[4]), activo: money(c[5]), totalEgresos: money(c[6]), final: money(c[7]) })
  }
  return out
}

/** Monto de una tarjeta/barra por su etiqueta dentro de la sección `seccion`. */
async function montoEn(page: Page, seccion: string, etiqueta: string) {
  const card = page.getByRole("heading", { name: seccion }).locator("xpath=..")
  const fila = card.locator("div").filter({ has: page.getByText(etiqueta, { exact: true }) }).last()
  return money((await fila.textContent())!.replace(etiqueta, "").split("(")[0])
}

test.describe("HU-0009 — Gráficos del tablero (B)", () => {
  test("TCN-PE-FIN-GER-006 — 'Egresos por tipo' muestra la suma de cada tipo (CA3)", async ({ page }, testInfo) => {
    await abrir(page, D1, D3)
    await evidence(page, testInfo, "HU-0009 egresos por tipo")
    const porTipo = {
      Fijo: await montoEn(page, "Egresos por tipo", "Fijo"),
      Variable: await montoEn(page, "Egresos por tipo", "Variable"),
      Activo: await montoEn(page, "Egresos por tipo", "Activo"),
    }
    expect(porTipo, `la pantalla muestra ${JSON.stringify(porTipo)} (el backend envía FIXED/VARIABLE/ASSET)`).toEqual({ Fijo: 40, Variable: 80, Activo: 25 })
  })

  test("TCN-PE-FIN-GER-007 — los egresos por tipo suman 'Egresos Aprobados' (CA3)", async ({ page }) => {
    await abrir(page, D1, D3)
    const aprobados = await kpi(page, /^Egresos Aprobados$/i)
    const card = page.getByRole("heading", { name: "Egresos por tipo" }).locator("xpath=..")
    const suma = (await card.locator("p.text-xl").allTextContents()).reduce((s, t) => s + money(t), 0)
    expect(aprobados).toBe(145)
    expect(suma, `las tarjetas suman S/ ${suma.toFixed(2)}`).toBeCloseTo(aprobados, 2)
  })

  test("TCN-PE-FIN-GER-008 — ingresos por forma de pago (CA2)", async ({ page }) => {
    await abrir(page, D1, D3)
    const porPago = {
      Efectivo: await montoEn(page, "Ingresos por forma de pago", "Efectivo"),
      Yape: await montoEn(page, "Ingresos por forma de pago", "Yape"),
      Tarjeta: await montoEn(page, "Ingresos por forma de pago", "Tarjeta"),
    }
    expect(porPago).toEqual({ Efectivo: 300, Yape: 100, Tarjeta: 50 })
    expect(await kpi(page, /^Ingresos$/i)).toBe(450)
  })
})

test.describe("HU-0009 — Flujo de fondos por día (C)", () => {
  test("TCN-PE-FIN-GER-009 — un día con ingreso y egreso: saldo final = inicial + ingresos − egresos (CA4)", async ({ page }, testInfo) => {
    await abrir(page, D1, D3)
    await page.getByRole("heading", { name: "Flujo de Fondos" }).scrollIntoViewIfNeeded()
    await evidence(page, testInfo, "HU-0009 flujo de fondos")
    const d1 = (await filasFlujo(page)).find((f) => f.fecha === fecha(D1))
    expect(d1, `no hay fila del ${fecha(D1)}`).toBeTruthy()
    expect({ ingresos: d1!.ingresos, egresos: d1!.totalEgresos }).toEqual({ ingresos: 300, egresos: 80 })
    expect(d1!.final).toBeCloseTo(d1!.anterior + 300 - 80, 2)
  })

  test("TCN-PE-FIN-GER-010 — el saldo final de un día es el inicial del siguiente (CA5)", async ({ page }) => {
    await abrir(page, D1, D3)
    const filas = await filasFlujo(page)
    expect(filas.length).toBeGreaterThanOrEqual(2)
    for (let i = 1; i < filas.length; i++) expect(filas[i].anterior, `${filas[i].fecha}`).toBeCloseTo(filas[i - 1].final, 2)
    for (const f of filas) expect(f.final, `${f.fecha}: cuadre`).toBeCloseTo(f.anterior + f.ingresos - f.totalEgresos, 2)
  })

  test("TCN-PE-FIN-GER-011 — un día sin movimientos arrastra el saldo sin cambios (CA5)", async ({ page }) => {
    await abrir(page, D1, D3)
    const filas = await filasFlujo(page)
    const d1 = filas.find((f) => f.fecha === fecha(D1))!
    const d2 = filas.find((f) => f.fecha === fecha(D2))
    const d3 = filas.find((f) => f.fecha === fecha(D3))
    if (d2) expect(d2.final, "el día vacío no cambia el saldo").toBeCloseTo(d2.anterior, 2)
    expect(d3, `no hay fila del ${fecha(D3)}`).toBeTruthy()
    expect(d3!.anterior).toBeCloseTo(d1.final, 2)
  })

  test("TCN-PE-FIN-GER-014 — un cobro a las 19:30 de Lima cuenta en ese día de Lima (CA8)", async ({ page }) => {
    await abrir(page, D1, D3)
    const filas = await filasFlujo(page)
    const fechas = filas.map((f) => f.fecha)
    const d3 = filas.find((f) => f.fecha === fecha(D3))
    expect(fechas, `fechas del flujo: ${fechas.join(", ")}`).not.toContain(fecha(sumarDias(D3, 1)))
    expect(d3?.ingresos, `ingresos del ${fecha(D3)}`).toBe(150)
  })

  test("TCN-PE-FIN-GER-015 — un cobro a las 23:59 de Lima entra en el rango que termina ese día (CA8)", async ({ page }) => {
    await abrir(page, D3, D3)
    expect(await kpi(page, /^Ingresos$/i), "el rango D3–D3 incluye los cobros de las 19:30 y 23:59").toBe(150)
  })
})

test.describe("HU-0009 — Selector de fechas y comisiones (D)", () => {
  test("TCN-PE-FIN-GER-016 — cambiar el rango recalcula KPIs y flujo (CA6)", async ({ page }) => {
    await abrir(page, D1, D3)
    expect(await kpi(page, /^Ingresos$/i)).toBe(450)
    const fechas = page.locator('input[type="date"]')
    await fechas.nth(0).fill(D2)
    await fechas.nth(1).fill(D2)
    await page.waitForLoadState("networkidle")
    await expect.poll(() => kpi(page, /^Ingresos$/i)).toBe(0)
    expect(await kpi(page, /^Egresos Aprobados$/i)).toBe(0)
    await expect(page.getByText("No hay movimientos en el período seleccionado")).toBeVisible()
  })

  test("TCN-PE-FIN-GER-017 — las comisiones del tablero coinciden con el reporte de comisiones (CA7)", async ({ page }) => {
    await abrir(page, D1, D3)
    const api = await apiAs("admin")
    const r = await api.get("/api/v1/accounting/commissions/report", { params: { from: new Date(inicioLima(D1)).toISOString(), to: new Date(inicioLima(sumarDias(D3, 1))).toISOString(), take: "100" } })
    expect(r.status()).toBe(200)
    const body = await r.json()
    await api.dispose()
    const esperado = Number(body?.summary?.commissionAmount ?? 0)
    const enPantalla = await kpi(page, /^Comisiones Generadas$/i)
    expect(enPantalla).toBeCloseTo(esperado, 2)
    await expect(page.getByRole("heading", { name: "Comisiones por Psicólogo" })).toBeVisible()
  })

  test("TCN-PE-FIN-GER-018 — el detalle de un día del flujo lista sus movimientos (CA4)", async ({ page }) => {
    await abrir(page, D1, D3)
    const tabla = page.getByRole("heading", { name: "Flujo de Fondos" }).locator("xpath=../..")
    await tabla.locator("tbody tr").filter({ hasText: fecha(D1) }).click()
    await expect(page.getByRole("dialog"), "al pulsar un día del flujo no se abre su detalle").toBeVisible({ timeout: 3000 })
  })
})

test.describe("HU-0009 — Permisos en pantalla (E)", () => {
  test.use({ storageState: storageStateFor("admission") })
  test("TCN-PE-FIN-GER-021 — Admisión no ve el tablero financiero (CA9)", async ({ page }) => {
    await page.goto("/financial-dashboard")
    await expect(page.getByText(/no tienes permisos para ver esta página/i)).toBeVisible()
    await expect(page.getByRole("heading", { name: "Flujo de Fondos" })).toHaveCount(0)
  })
})
