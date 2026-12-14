import { randomInt } from "node:crypto"
import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { hideDevtools } from "../../support/hallazgos"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"

/**
 * Catálogo de Pruebas — HU-0013 · casos de interfaz (/inventory y /inventory/create) como Caja y Registro.
 * Ítems de prueba con prefijo QA-E2E-INVUI, borrados al terminar.
 */
const PREFIJO = "QA-E2E-INVUI"
const tok = Array.from({ length: 5 }, () => "bcdfghjklmnpqrstvwxz"[randomInt(20)]).join("")
test.use({ storageState: storageStateFor("cashier") })
test.afterAll(async () => {
  await sql(`DELETE FROM "InventoryItemHistory" WHERE "inventoryItemId" IN (SELECT id FROM "InventoryItem" WHERE name LIKE '${PREFIJO}%')`)
  await sql(`DELETE FROM "InventoryItem" WHERE name LIKE '${PREFIJO}%'`)
  await sql(`DELETE FROM "InventoryCategory" WHERE name LIKE '${PREFIJO}%'`).catch(() => undefined)
})

const filtros = (page: Page) => page.locator("main, [data-slot=sidebar-inset]").last().getByRole("combobox")
async function abrirLista(page: Page) {
  await hideDevtools(page)
  await page.goto("/inventory")
  await expect(page.getByRole("button", { name: /Registrar Nuevo Activo/ })).toBeVisible()
  await page.waitForLoadState("networkidle")
}
async function opcionesDe(page: Page, indice: number) {
  await filtros(page).nth(indice).click()
  const textos = (await page.getByRole("option").allInnerTexts()).map((t) => t.trim())
  await page.keyboard.press("Escape")
  return textos
}
async function elegirFiltro(page: Page, indice: number, opcion: string) {
  await filtros(page).nth(indice).click()
  await page.getByRole("option", { name: opcion, exact: true }).click()
  await page.waitForTimeout(400)
}
async function abrirAlta(page: Page) {
  await hideDevtools(page)
  await page.goto("/inventory/create")
  await expect(page.getByText("Denominación del Activo *")).toBeVisible()
}
const campoAlta = (page: Page, etiqueta: string) => page.getByText(etiqueta, { exact: true }).locator("xpath=..").locator("input").first()
async function llenarAltaMinima(page: Page, nombre: string) {
  await page.getByPlaceholder(/Escritorio de Melamina/).fill(nombre)
  await page.getByRole("combobox").filter({ hasText: "Seleccione categoría" }).click()
  await page.getByRole("option").first().click()
  const situacion = page.getByRole("combobox").filter({ hasText: "Seleccione estado" })
  if (await situacion.count()) {
    await situacion.click()
    await page.getByRole("option", { name: /Operativo/ }).click()
  }
  await campoAlta(page, "Cantidad *").fill("1")
  await campoAlta(page, "Precio Unitario (S/) *").fill("10")
}
async function guardarAlta(page: Page) {
  const respuesta = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/v1/inventory/items", { timeout: 6000 }).catch(() => null)
  await page.getByRole("button", { name: /Guardar|Registrar/ }).last().click()
  return respuesta
}

test.describe("HU-0013 — Filtros de la lista", () => {
  test("CPF-HU13-INV-005 — el filtro de categoría lista todas las categorías dadas de alta (CA4)", async ({ page }) => {
    await abrirLista(page)
    const api = await apiAs("cashier")
    const categorias = ((await (await api.get("/api/v1/inventory/categories")).json()) as { name: string }[]).map((c) => c.name)
    await api.dispose()
    const opciones = await opcionesDe(page, 0)
    expect(opciones).toEqual(expect.arrayContaining(categorias))
  })

  test("CPF-HU13-INV-006 — el filtro de situación ofrece las 3 situaciones, incluida 'Dado de baja' (CA4)", async ({ page }, testInfo) => {
    await abrirLista(page)
    const opciones = await opcionesDe(page, 1)
    await evidence(page, testInfo, "HU-0013 filtros")
    expect(opciones.join(" | "), `opciones: ${opciones.join(", ")}`).toMatch(/baja/i)
  })

  test("CPF-HU13-INV-009 — filtros combinados categoría + situación + origen (CA4)", async ({ page }) => {
    await abrirLista(page)
    expect(await filtros(page).count(), "no existe el filtro 'Origen' (el campo se reemplazó por 'Factura / Comprobante')").toBeGreaterThanOrEqual(3)
  })

  test("CPF-HU13-INV-010 — solo con categoría filtra por categoría (CA4)", async ({ page }) => {
    await abrirLista(page)
    const opciones = (await opcionesDe(page, 0)).filter((o) => o !== "Todas")
    await elegirFiltro(page, 0, opciones[0])
    const filas = page.locator("tbody tr")
    const n = await filas.count()
    for (let i = 0; i < n; i++) {
      const texto = await filas.nth(i).innerText()
      if (/sin resultados|no hay/i.test(texto)) continue
      expect(texto, `fila ${i}`).toContain(opciones[0])
    }
  })

  test("CPF-HU13-INV-011 — sin filtros se listan los activos que no están dados de baja (CA3)", async ({ page }) => {
    await abrirLista(page)
    await expect(page.locator("tbody tr").first()).toBeVisible()
    await expect(page.locator("tbody")).not.toContainText("Dado de Baja")
  })

  test("CPF-HU13-INV-012 — un filtro sin coincidencias muestra 'sin resultados' sin errores (CA4)", async ({ page }) => {
    // La lista no tiene buscador: se filtra por una categoría nueva, sin ítems.
    const api = await apiAs("cashier")
    const nombre = `${PREFIJO} Vacía ${tok}`
    await api.post("/api/v1/inventory/categories", { data: { name: nombre } })
    await api.dispose()
    await abrirLista(page)
    await elegirFiltro(page, 0, nombre)
    await expect(page.getByText(/sin resultados|no hay|no se encontraron/i).first()).toBeVisible()
  })
})

test.describe("HU-0013 — Formulario de alta", () => {
  test("CPF-HU13-INV-013 / CPF-HU13-INV-017 — sin denominación (u otros obligatorios) no se envía (CA1)", async ({ page }) => {
    await abrirAlta(page)
    const r = await guardarAlta(page)
    expect(r, "se envió un activo sin denominación").toBeNull()
  })

  test("CPF-HU13-INV-014 / CPF-HU13-INV-015 / CPF-HU13-INV-016 — el alta registra el origen del activo (aporte de socio / compra con factura) y exige su detalle (CA1)", async ({ page }, testInfo) => {
    await abrirAlta(page)
    await evidence(page, testInfo, "HU-0013 formulario de alta")
    await expect(page.getByText(/Origen del activo|Aporte|Detalle de origen/i).first(), "el formulario ya no tiene 'Origen' ni 'Detalle de origen'").toBeVisible({ timeout: 4000 })
  })

  test("CPF-HU13-INV-018 — el número de serie es opcional: se guarda con y sin él (CA1)", async ({ page }) => {
    for (const serie of ["", "SN-00123"]) {
      await abrirAlta(page)
      await llenarAltaMinima(page, `${PREFIJO} Serie ${serie || "vacía"} ${tok}`)
      if (serie) await campoAlta(page, "Número de Serie").fill(serie)
      const r = await guardarAlta(page)
      expect(r?.status(), `serie "${serie}"`).toBe(201)
    }
  })

  test("CPF-HU13-INV-021 — cantidad 0 no se envía (CA1)", async ({ page }) => {
    await abrirAlta(page)
    await llenarAltaMinima(page, `${PREFIJO} Cero ${tok}`)
    await campoAlta(page, "Cantidad *").fill("0")
    expect(await guardarAlta(page), "se envió con cantidad 0").toBeNull()
  })

  test("CPF-HU13-INV-025 — precio unitario negativo no se envía (CA1)", async ({ page }) => {
    await abrirAlta(page)
    await llenarAltaMinima(page, `${PREFIJO} Negativo ${tok}`)
    await campoAlta(page, "Precio Unitario (S/) *").fill("-5")
    expect(await guardarAlta(page), "se envió con precio -5").toBeNull()
  })
})
