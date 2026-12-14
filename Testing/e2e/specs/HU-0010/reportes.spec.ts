import fs from "node:fs"
import ExcelJS from "exceljs"
import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { apiAs } from "../../support/api"
import { hideDevtools, money } from "../../support/hallazgos"
import { cambioAprobado, cobro, egreso, finDeMesLibre, enLima, limpiarFinanzas, psicologoQA, sumarDias } from "../../support/finanzas"

/**
 * Catálogo de Pruebas — HU-0010 (Reportes administrativos y financieros) · pantalla /reports de Gerencia,
 * contra el backend real. Se siembra un fin de mes del pasado sin otros movimientos (D1 = último día
 * del mes, D2 = primero del siguiente):
 *   D1: cobro 100 (Efectivo) de un psicólogo QA con tasa 10 %, egreso VARIABLE 40 aprobado,
 *       egreso FIXED 25 pendiente y egreso ASSET 15 rechazado, cobro 60 (Yape) anulado.
 *   D2: cobro 80 (Tarjeta) corregido a 70.
 * El libro original se escribió contra un prototipo HTML; los casos se ejecutan sobre la pantalla real.
 */
test.use({ storageState: storageStateFor("admin") })
test.setTimeout(150_000)
test.afterAll(limpiarFinanzas)

let D1 = ""
let D2 = ""
let psico: { id: string; nombre: string }

test.beforeAll(async () => {
  D1 = await finDeMesLibre()
  if (!D1) throw new Error("no hay un fin de mes libre de movimientos")
  D2 = sumarDias(D1, 1)
  psico = await psicologoQA(10, "2015-01-01T05:00:00.000Z")
  await cobro(100, { psicologo: psico.id, pago: "CASH", paidAt: enLima(D1, "10:00") })
  await egreso(40, { tipo: "VARIABLE", fecha: enLima(D1, "11:00") })
  await egreso(25, { tipo: "FIXED", fecha: enLima(D1, "12:00"), aprobar: false })
  const rechazado = await egreso(15, { tipo: "ASSET", fecha: enLima(D1, "13:00"), aprobar: false })
  const api = await apiAs("cashier")
  const rr = await api.patch(`/api/v1/accounting-expenses/${rechazado.id}/status`, { data: { status: "REJECTED", reviewComment: "QA-E2E-FIN rechazo" } })
  if (!rr.ok()) throw new Error(`rechazo de egreso: ${rr.status()} ${await rr.text()}`)
  await api.dispose()
  const anulado = await cobro(60, { psicologo: psico.id, pago: "YAPE", paidAt: enLima(D1, "14:00") })
  await cambioAprobado(anulado.id, "CANCELLATION")
  const corregido = await cobro(80, { psicologo: psico.id, pago: "CARD", paidAt: enLima(D2, "10:00") })
  await cambioAprobado(corregido.id, "CORRECTION", {}, { totalAmount: 70, paymentMethod: "CARD", allocations: [{ appointmentId: corregido.citaId, amount: 70 }] })
})

async function abrir(page: Page, tipo: string, desde = D1, hasta = D2) {
  await hideDevtools(page)
  await page.goto("/reports")
  await expect(page.getByText("Filtros del reporte")).toBeVisible()
  await page.locator("select").first().selectOption({ label: tipo })
  const fechas = page.locator('input[type="date"]')
  await fechas.nth(0).fill(desde)
  await fechas.nth(1).fill(hasta)
  await page.waitForLoadState("networkidle")
}
const tabla = (page: Page) => page.locator("table").first()
const textoTabla = async (page: Page) => (await tabla(page).innerText().catch(() => "")) ?? ""

test.describe("HU-0010 — Periodo", () => {
  test("TCN-PE-REP-GER-001 — el periodo se elige con fecha de inicio y fin (CA1)", async ({ page }) => {
    await abrir(page, "Ingresos")
    await expect(page.locator('input[type="date"]')).toHaveCount(2)
  })

  test("TCN-PE-REP-GER-002 — un rango que cruza dos meses incluye los movimientos de ambos (CA1)", async ({ page }, testInfo) => {
    await abrir(page, "Ingresos")
    await evidence(page, testInfo, "HU-0010 ingresos dos meses")
    const t = await textoTabla(page)
    expect(t).toContain(`${D1.slice(8, 10)}/${D1.slice(5, 7)}`)
    expect(t).toContain(`${D2.slice(8, 10)}/${D2.slice(5, 7)}`)
  })

  test("TCN-PE-REP-GER-003 — un rango invertido muestra un error y no genera el reporte (CA1)", async ({ page }) => {
    await abrir(page, "Ingresos", D2, D1)
    await expect(page.getByText(/fecha|rango/i).filter({ hasText: /anterior|posterior|inv[aá]lid|mayor|menor/i }).first()).toBeVisible()
    await expect(tabla(page)).toHaveCount(0)
  })
})

test.describe("HU-0010 — Ingresos", () => {
  for (const [id, criterio] of [["004", "día"], ["005", "psicólogo"], ["006", "servicio"], ["007", "forma de pago"]] as const) {
    // Casos TCN-PE-REP-GER-004, TCN-PE-REP-GER-005, TCN-PE-REP-GER-006 y TCN-PE-REP-GER-007
    test(`TCN-PE-REP-GER-${id} — ingresos agrupados por ${criterio} con su total (CA2)`, async ({ page }) => {
      await abrir(page, "Ingresos")
      await expect(page.getByText(new RegExp(`(ingresos )?por ${criterio}`, "i")).first(), `el reporte de ingresos lista recibos, sin resumen por ${criterio}`).toBeVisible({ timeout: 5000 })
    })
  }

  test("TCN-PE-REP-GER-008 — un recibo anulado no aparece en los ingresos (CA2)", async ({ page }) => {
    await abrir(page, "Ingresos")
    const filas = await tabla(page).locator("tbody tr").allInnerTexts()
    expect(filas.some((f) => /Anulad/i.test(f) && /60\.00/.test(f)), "el recibo anulado de S/ 60 figura en ingresos").toBe(false)
  })
})

test.describe("HU-0010 — Egresos", () => {
  for (const [id, criterio] of [["009", "tipo"], ["010", "área"], ["012", "estado"]] as const) {
    // Casos TCN-PE-REP-GER-009, TCN-PE-REP-GER-010 y TCN-PE-REP-GER-012
    test(`TCN-PE-REP-GER-${id} — egresos agrupados por ${criterio} con su total (CA2)`, async ({ page }) => {
      await abrir(page, "Egresos")
      await expect(page.getByText(new RegExp(`por ${criterio}`, "i")).first(), `el reporte de egresos no resume por ${criterio}`).toBeVisible({ timeout: 5000 })
    })
  }

  test("TCN-PE-REP-GER-011 — el reporte de egresos suma solo los aprobados (CA2)", async ({ page }) => {
    await abrir(page, "Egresos")
    // En el periodo sembrado solo hay egresos QA: 40 aprobado, 25 pendiente y 15 rechazado.
    await expect(page.getByText(/Aprobados:/)).toContainText("S/ 40.00")
  })

  test("TCN-PE-REP-GER-012 — un egreso rechazado figura como Rechazado (estado correcto en el reporte) (CA2)", async ({ page }) => {
    await abrir(page, "Egresos")
    const fila = tabla(page).locator("tbody tr").filter({ hasText: "QA-E2E-FIN egreso ASSET" })
    await expect(fila, "el egreso rechazado se muestra como Pendiente").toContainText("Rechazado")
  })
})

test.describe("HU-0010 — Recibos", () => {
  test("TCN-PE-REP-GER-013 — los recibos emitidos se ven en Reportes (CA2)", async ({ page }) => {
    await abrir(page, "Recibos emitidos / anulados")
    expect((await tabla(page).locator("tbody tr").count())).toBeGreaterThanOrEqual(3)
  })

  test("TCN-PE-REP-GER-014 — cantidad y monto de recibos anulados del periodo (CA2)", async ({ page }) => {
    await abrir(page, "Recibos emitidos / anulados")
    const anulados = tabla(page).locator("tbody tr").filter({ hasText: /Anulad/i })
    await expect(anulados).toHaveCount(1)
    await expect(page.getByText(/anulados?:?\s*1|1\s*anulado/i).first(), "no hay indicador de cantidad y monto de anulados").toBeVisible({ timeout: 4000 })
  })

  test("TCN-PE-REP-GER-015 — cantidad y monto de recibos corregidos del periodo (CA2)", async ({ page }) => {
    await abrir(page, "Recibos emitidos / anulados")
    await expect(tabla(page).locator("tbody tr").filter({ hasText: /Corregid/i }).first(), "el recibo corregido no aparece").toBeVisible()
    await expect(page.getByText(/corregidos?:?\s*1|1\s*corregido/i).first(), "no hay indicador de corregidos").toBeVisible({ timeout: 4000 })
  })
})

test.describe("HU-0010 — Comisiones y flujo de fondos", () => {
  test("TCN-PE-REP-GER-016 — fila por psicólogo con bruto, %, comisión, Senses 8 %, IGV 18 % y costos (CA3)", async ({ page }) => {
    await abrir(page, "Comisiones por psicólogo")
    const encabezados = (await tabla(page).locator("th").allInnerTexts()).join(" | ")
    for (const col of [/Bruto/, /%/, /Comisi[oó]n/, /Senses/, /IGV/, /Costos/]) expect(encabezados, `columnas: ${encabezados}`).toMatch(col)
  })

  test("TCN-PE-REP-GER-017 — indicador 'Cuadra' cuando la suma coincide con el bruto (CA3)", async ({ page }) => {
    await abrir(page, "Comisiones por psicólogo")
    await expect(page.getByText(/Cuadra/i).first()).toBeVisible({ timeout: 4000 })
  })

  test("TCN-PE-REP-GER-018 — el detalle de un psicólogo lista sus pagos (CA3)", async ({ page }) => {
    await abrir(page, "Comisiones por psicólogo")
    await tabla(page).locator("tbody tr").filter({ hasText: psico.nombre.split(" ").pop()! }).click()
    await expect(page.getByRole("dialog"), "no hay detalle por psicólogo en Reportes").toBeVisible({ timeout: 4000 })
  })

  test("TCN-PE-REP-GER-019 / TCN-PE-REP-GER-022 / TCN-PE-REP-GER-033 — comisiones y flujo de fondos son reportes de Reportes, accesibles para Gerencia (CA3, CA4)", async ({ page }) => {
    await abrir(page, "Ingresos")
    const tipos = await page.locator("select").first().locator("option").allInnerTexts()
    expect(tipos).toEqual(expect.arrayContaining(["Ingresos", "Egresos", "Comisiones por psicólogo", "Flujo de fondos"]))
  })

  test("TCN-PE-REP-GER-020 — flujo de fondos por día con saldo anterior, ingresos, egresos y saldo final (CA4)", async ({ page }) => {
    await abrir(page, "Flujo de fondos")
    const enc = (await tabla(page).locator("th").allInnerTexts()).join(" | ")
    for (const col of ["Fecha", "Saldo anterior", "Ingresos", "Egr. fijos", "Egr. variables", "Saldo final"]) expect(enc).toContain(col)
    const d1 = tabla(page).locator("tbody tr").filter({ hasText: `${D1.slice(8, 10)}/${D1.slice(5, 7)}` })
    const c = await d1.locator("td").allInnerTexts()
    expect(money(c[7])).toBeCloseTo(money(c[1]) + money(c[2]) - money(c[6]), 2)
  })

  test("TCN-PE-REP-GER-021 — el saldo final del mes es el saldo inicial del mes siguiente (CA4)", async ({ page }) => {
    await abrir(page, "Flujo de fondos", D1, D1)
    const final = money((await tabla(page).locator("tbody tr").last().locator("td").allInnerTexts())[7])
    await abrir(page, "Flujo de fondos", D2, D2)
    const inicial = money((await tabla(page).locator("tbody tr").first().locator("td").allInnerTexts())[1])
    expect(inicial).toBeCloseTo(final, 2)
  })
})

test.describe("HU-0010 — Filtros", () => {
  test("TCN-PE-REP-GER-023 — filtro por paciente (CA5)", async ({ page }) => {
    await abrir(page, "Ingresos")
    await expect(page.getByPlaceholder("Buscar por nombre o DNI...")).toBeVisible()
  })

  test("TCN-PE-REP-GER-024 — filtro por psicólogo recalcula el reporte (CA5)", async ({ page }) => {
    await abrir(page, "Ingresos")
    const sel = page.locator("select").filter({ has: page.locator("option", { hasText: "Todos" }) }).first()
    const antes = await tabla(page).locator("tbody tr").count()
    await sel.selectOption({ index: 1 })
    await page.waitForLoadState("networkidle")
    expect(await tabla(page).locator("tbody tr").count()).toBeLessThanOrEqual(antes)
  })

  test("TCN-PE-REP-GER-025 — filtro por forma de pago recalcula el reporte (CA5)", async ({ page }) => {
    await abrir(page, "Ingresos")
    await page.locator("select").filter({ has: page.locator("option", { hasText: "Todas" }) }).first().selectOption({ label: "Efectivo" })
    await page.waitForLoadState("networkidle")
    for (const f of await tabla(page).locator("tbody tr").allInnerTexts()) if (!/sin|no hay/i.test(f)) expect(f).toContain("Efectivo")
  })

  for (const [id, filtro] of [["026", "servicio"], ["027", "tipo de egreso"]] as const) {
    // Casos TCN-PE-REP-GER-026 y TCN-PE-REP-GER-027
    test(`TCN-PE-REP-GER-${id} — filtro por ${filtro} (CA5)`, async ({ page }) => {
      await abrir(page, id === "026" ? "Ingresos" : "Egresos")
      const etiquetas = (await page.locator("label").allInnerTexts()).join(" | ")
      expect(etiquetas.toLowerCase(), `filtros disponibles: ${etiquetas}`).toContain(filtro === "servicio" ? "servicio" : "tipo de egreso")
    })
  }
})

test.describe("HU-0010 — Exportación", () => {
  test("TCN-PE-REP-GER-028 — la vista de impresión / PDF muestra las tablas del reporte (CA6)", async ({ page }) => {
    await abrir(page, "Ingresos")
    // Para Ingresos la app abre una ventana de impresión (window.print) en lugar de descargar un archivo.
    await page.context().addInitScript(() => { window.print = () => undefined })
    const [vista] = await Promise.all([page.waitForEvent("popup"), page.getByRole("button", { name: /PDF/ }).click()])
    await expect(vista.locator("table")).toBeVisible()
    await expect(vista.locator("table")).toContainText("100.00")
  })

  test("TCN-PE-REP-GER-029 / TCN-PE-REP-GER-031 — exportar a Excel un archivo válido que respeta los filtros (CA6)", async ({ page }) => {
    await abrir(page, "Ingresos")
    await page.locator("select").filter({ has: page.locator("option", { hasText: "Todas" }) }).first().selectOption({ label: "Efectivo" })
    await page.waitForLoadState("networkidle")
    const [x] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Excel/ }).click()])
    expect(x.suggestedFilename()).toMatch(/\.xlsx?$/)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(fs.readFileSync((await x.path())!))
    const texto = wb.worksheets[0].getSheetValues().flat().join(" ")
    expect(texto).toContain("Efectivo")
    expect(texto, "el Excel incluye otras formas de pago pese al filtro").not.toMatch(/Yape|Tarjeta/)
  })

  test("TCN-PE-REP-GER-030 — exportar el reporte general en CSV (CA6)", async ({ page }) => {
    await abrir(page, "Ingresos")
    await expect(page.getByRole("button", { name: /CSV/ }), "no existe exportación CSV").toBeVisible({ timeout: 4000 })
  })
})

test.describe("HU-0010 — Acceso por rol", () => {
  test.use({ storageState: storageStateFor("admission") })

  test("TCN-PE-REP-GER-032 / TCN-PE-REP-GER-034 — Admisión no ve los reportes financieros sensibles y el menú es coherente con su permiso (CA7)", async ({ page }) => {
    // Plan HU-0010: "acceso limitado" implica como mínimo que Admisión no ve comisiones por psicólogo.
    await hideDevtools(page)
    await page.goto("/home")
    await page.waitForLoadState("networkidle")
    const enMenu = await page.getByRole("button", { name: "Reportes", exact: true }).count()
    await page.goto("/reports")
    const denegado = await page.getByRole("heading", { name: "Acceso denegado" }).isVisible({ timeout: 5000 }).catch(() => false)
    expect(enMenu > 0, `menú muestra Reportes: ${enMenu > 0}; ruta denegada: ${denegado}`).toBe(!denegado)
    if (!denegado) {
      const tipos = await page.locator("select").first().locator("option").allInnerTexts()
      expect(tipos, "Admisión puede ver comisiones por psicólogo").not.toContain("Comisiones por psicólogo")
    }
  })
})
