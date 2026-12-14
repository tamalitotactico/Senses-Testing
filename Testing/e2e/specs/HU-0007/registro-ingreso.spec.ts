import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { hideDevtools } from "../../support/hallazgos"
import { sql } from "../../support/db"
import { userIdByEmail } from "../../support/data"
import { PREFIJO_FIN, limpiarFinanzas, pacienteFin } from "../../support/finanzas"

/**
 * Catálogo de Pruebas — HU-0007 · Módulo B: registro del cobro y emisión de la boleta en "Nuevo ingreso"
 * (Caja y Registro). Cada caso crea su paciente QA-E2E-FIN con citas aún sin facturar.
 */
test.use({ storageState: storageStateFor("cashier") })
test.setTimeout(120_000)
test.afterAll(limpiarFinanzas)

async function citasSinFacturar(pacienteId: string, n = 1) {
  const psico = await userIdByEmail("psychologist@gmail.com")
  const [oficina] = await sql<{ id: string }>(`SELECT id FROM "Office" ORDER BY "createdAt" LIMIT 1`)
  for (let i = 0; i < n; i++) {
    const inicio = new Date(Date.now() - (500 + i) * 86400000)
    await sql(
      `INSERT INTO "Appointment" (id, "startDate", "endDate", reason, status, "officeId", "userId", "patientId", type, "createdAt", "updatedAt")
       VALUES (gen_random_uuid()::text, $1, $2, $3, 'DONE', $4, $5, $6, 'PARTICULAR', now(), now())`,
      [inicio, new Date(inicio.getTime() + 3600000), `${PREFIJO_FIN} consulta`, oficina.id, psico, pacienteId]
    )
  }
}

async function abrir(page: Page, opciones: { citas?: number; apoderado?: boolean } = {}) {
  const p = await pacienteFin()
  if (opciones.apoderado) {
    await sql(`UPDATE "Patient" SET "parentFullName" = $2, "parentDni" = '41234567', "parentPhoneNumber" = '911111111' WHERE id = $1`, [p.id, `${PREFIJO_FIN} Apoderada`])
  }
  await citasSinFacturar(p.id, opciones.citas ?? 1)
  await hideDevtools(page)
  await page.goto("/ingresos/create")
  await page.getByPlaceholder("Buscar por DNI...").first().fill(p.dni)
  await page.getByText(p.dni).first().click()
  await expect(page.getByRole("button", { name: "Cambiar paciente" })).toBeVisible()
  return p
}
/** Para escribir los datos del cliente hay que elegir el pagador "Otro" (los demás son de solo lectura). */
const pagadorOtro = (page: Page) => page.getByRole("button", { name: "Otro", exact: true }).click()
/** Input que está junto a su etiqueta (mismo contenedor inmediato). */
const campo = (page: Page, etiqueta: string) => page.getByText(etiqueta, { exact: true }).locator("xpath=..").locator("input").first()
const precio = (page: Page, i = 0) => page.getByPlaceholder("0.00").nth(i)
const botonOK = (page: Page, i = 0) => page.getByRole("button", { name: "OK" }).nth(i)

async function configurar(page: Page, valor: string, i = 0) {
  await page.getByRole("combobox").filter({ hasText: "Seleccionar" }).first().click()
  await page.getByRole("option", { name: "Sesión psicológica" }).click()
  await precio(page, i).fill(valor)
}
async function configurarYTrasladar(page: Page, valor: string) {
  await configurar(page, valor)
  await botonOK(page).click()
  await expect(page.getByRole("button", { name: "Seleccionar todas" })).toBeVisible()
}
async function seleccionarTodas(page: Page) {
  await page.getByRole("button", { name: "Seleccionar todas" }).click()
}
async function registrar(page: Page) {
  const respuesta = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/v1/accounting/incomes", { timeout: 8000 }).catch(() => null)
  await page.getByRole("button", { name: "Registrar pago" }).click()
  return respuesta
}

test.describe("HU-0007 — Datos del cliente (B)", () => {
  test("CPF-HU07-RCB-001 — un nombre de cliente con caracteres especiales se rechaza (CA1)", async ({ page }) => {
    await abrir(page)
    await configurarYTrasladar(page, "100")
    await seleccionarTodas(page)
    await pagadorOtro(page)
    await campo(page, "Cliente").fill("María@2024!!!")
    await campo(page, "DNI del cliente").fill("40404040")
    await campo(page, "Celular").fill("912345678")
    const r = await registrar(page)
    expect(r?.status(), "se registró el cobro con 'María@2024!!!' como cliente").not.toBe(201)
  })

  test("CPF-HU07-RCB-002 — un nombre de cliente de 1000 caracteres se rechaza o se recorta a 40 (CA1)", async ({ page }) => {
    await abrir(page)
    await pagadorOtro(page)
    const cliente = campo(page, "Cliente")
    await cliente.fill("A".repeat(1000))
    expect((await cliente.inputValue()).length, "el campo admite 1000 caracteres").toBeLessThanOrEqual(40)
  })

  for (const [id, etiqueta, entrada, queda] of [
    ["003", "DNI del cliente", "ABC@1234", "1234"],
    ["004", "DNI del cliente", "123456789012", "12345678"],
    ["006", "Celular", "ABC+123!!", "123"],
    ["007", "Celular", "123456789012", "123456789"],
  ] as const) {
    // Casos CPF-HU07-RCB-003, CPF-HU07-RCB-004, CPF-HU07-RCB-006 y CPF-HU07-RCB-007
    test(`CPF-HU07-RCB-${id} — ${etiqueta}: el campo filtra "${entrada}" (CA1)`, async ({ page }) => {
      await abrir(page)
      await pagadorOtro(page)
      const input = campo(page, etiqueta)
      await input.fill("")
      await input.pressSequentially(entrada)
      expect(await input.inputValue()).toBe(queda)
    })
  }

  test("CPF-HU07-RCB-005 — sin DNI del cliente no se puede registrar (CA1)", async ({ page }) => {
    await abrir(page)
    await configurarYTrasladar(page, "100")
    await seleccionarTodas(page)
    await pagadorOtro(page)
    await campo(page, "DNI del cliente").fill("")
    const r = await registrar(page)
    expect(r?.status() ?? 0, "se registró sin DNI").not.toBe(201)
  })

  test("CPF-HU07-RCB-008 — forma de atención: Particular, Social o Convenio, una a la vez (CA1)", async ({ page }) => {
    await abrir(page)
    const forma = page.getByRole("combobox").filter({ hasText: "Particular" }).first()
    await forma.click()
    const opciones = (await page.getByRole("option").allInnerTexts()).map((t) => t.trim())
    expect(opciones).toEqual(expect.arrayContaining(["Particular", "Social", "Convenio"]))
    await page.getByRole("option", { name: "Social" }).click()
    await expect(page.getByRole("combobox").filter({ hasText: "Social" })).toHaveCount(1)
  })

  test("CPF-HU07-RCB-009 — Pagador Paciente ↔ Apoderado recarga los datos del cliente (CA1)", async ({ page }) => {
    const p = await abrir(page, { apoderado: true })
    await expect(campo(page, "Cliente")).toHaveValue(`${PREFIJO_FIN} Apoderada`)
    await page.getByRole("button", { name: "Paciente", exact: true }).click()
    await expect(campo(page, "Cliente")).toHaveValue(p.nombre)
    await page.getByRole("button", { name: "Apoderado", exact: true }).click()
    await expect(campo(page, "DNI del cliente")).toHaveValue("41234567")
  })

  test("CPF-HU07-RCB-010 — al elegir el pagador 'Otro' los datos del cliente se escriben a mano y se conservan (CA1)", async ({ page }) => {
    // Desde el rediseño del formulario, los datos de Paciente/Apoderado son de solo lectura: para escribirlos se elige "Otro".
    await abrir(page, { apoderado: true })
    await expect(campo(page, "Cliente")).toHaveAttribute("readonly", "")
    await pagadorOtro(page)
    await campo(page, "Cliente").fill("Tía Rosa")
    await campo(page, "DNI del cliente").fill("40404040")
    await expect(campo(page, "Cliente")).toHaveValue("Tía Rosa")
    await expect(campo(page, "DNI del cliente")).toHaveValue("40404040")
  })
})

test.describe("HU-0007 — Precio de la cita (B)", () => {
  test("CPF-HU07-RCB-011 — precio mínimo 0.01 traslada la cita a 'Citas por pagar' (CA1)", async ({ page }) => {
    await abrir(page)
    await configurarYTrasladar(page, "0.01")
  })

  test("CPF-HU07-RCB-012 — precio 0.00 no permite trasladar (CA1)", async ({ page }) => {
    await abrir(page)
    await configurar(page, "0")
    if (await botonOK(page).isEnabled()) await botonOK(page).click()
    await page.waitForTimeout(800)
    await expect(page.getByRole("button", { name: "Seleccionar todas" }), "la cita con precio 0.00 pasó a 'Citas por pagar'").toHaveCount(0)
  })

  test("CPF-HU07-RCB-013 — precio negativo se rechaza (CA1)", async ({ page }) => {
    await abrir(page)
    await configurar(page, "-5")
    if (await botonOK(page).isEnabled()) await botonOK(page).click()
    await expect(page.getByRole("button", { name: "Seleccionar todas" })).toHaveCount(0)
  })

  test("CPF-HU07-RCB-014 — más de 2 decimales muestra un aviso y no traslada (CA1)", async ({ page }, testInfo) => {
    await abrir(page)
    await configurar(page, "100.555")
    if (await botonOK(page).isEnabled()) await botonOK(page).click()
    await evidence(page, testInfo, "HU-0007 precio 3 decimales")
    await expect(page.getByText(/decimal/i).first()).toBeVisible()
    await expect(page.getByRole("button", { name: "Seleccionar todas" })).toHaveCount(0)
  })

  test("CPF-HU07-RCB-015 — precio de 10 000 000.00 se rechaza (desborde) (CA1)", async ({ page }) => {
    await abrir(page)
    await configurar(page, "10000000.00")
    if (await botonOK(page).isEnabled()) await botonOK(page).click()
    await page.waitForTimeout(1000)
    await expect(page.getByRole("button", { name: "Seleccionar todas" })).toHaveCount(0)
  })

  test("CPF-HU07-RCB-016 — el precio no acepta letras (CA1)", async ({ page }) => {
    await abrir(page)
    await precio(page).pressSequentially("abc")
    expect(await precio(page).inputValue()).toBe("")
  })
})

test.describe("HU-0007 — Monto, IGV y boleta (B)", () => {
  test("CPF-HU07-RCB-017 — pago completo: subtotal, IGV 18 % y total correctos y se registra (CA3)", async ({ page }) => {
    await abrir(page)
    await configurarYTrasladar(page, "100")
    await seleccionarTodas(page)
    await expect(page.getByText("S/ 84.75").first()).toBeVisible()
    await expect(page.getByText("S/ 15.25").first()).toBeVisible()
    const r = await registrar(page)
    expect(r?.status()).toBe(201)
  })

  test("CPF-HU07-RCB-018 — pago parcial de 50 sobre 100: se registra con 50 (CA3)", async ({ page }) => {
    await abrir(page)
    await configurarYTrasladar(page, "100")
    await seleccionarTodas(page)
    const monto = page.locator('input[type="number"]').last()
    await monto.fill("50")
    const r = await registrar(page)
    expect(r?.status()).toBe(201)
    expect(Number((await r!.json()).totalAmount ?? (await r!.json()).data?.totalAmount)).toBe(50)
  })

  test("CPF-HU07-RCB-019 — un monto mayor al precio se bloquea al escribirlo (CA3)", async ({ page }) => {
    await abrir(page)
    await configurarYTrasladar(page, "100")
    await seleccionarTodas(page)
    const monto = page.locator('input[type="number"]').last()
    await monto.fill("150")
    await monto.blur()
    expect(Number(await monto.inputValue()), "el campo acepta 150 y el error aparece recién al registrar").toBeLessThanOrEqual(100)
  })

  // La configuración rápida ("Aplicar a todas") aparece con más de 3 citas sin facturar.
  async function aplicarATodas(page: Page, valor: string) {
    const panel = page.getByRole("button", { name: "Aplicar a todas" }).locator("xpath=..")
    await panel.getByRole("combobox").click()
    await page.getByRole("option", { name: "Sesión psicológica" }).click()
    await panel.getByPlaceholder("0.00").fill(valor)
    await page.getByRole("button", { name: "Aplicar a todas" }).click()
  }

  test("CPF-HU07-RCB-020 / CPF-HU07-RCB-021 — la configuración rápida aplica el precio a todas las citas, incluso las ya configuradas (CA1)", async ({ page }) => {
    await abrir(page, { citas: 4 })
    await precio(page, 1).fill("30")
    await precio(page, 2).fill("40")
    await aplicarATodas(page, "75")
    const filas = page.getByRole("button", { name: "OK" })
    await expect(filas).toHaveCount(4)
    for (let i = 0; i < 4; i++) await expect(filas.nth(i).locator("xpath=..").getByPlaceholder("0.00")).toHaveValue("75")
    await page.getByRole("button", { name: "Configurar todas" }).click()
    await expect(page.getByRole("button", { name: "Seleccionar todas" })).toBeVisible()
  })

  test("CPF-HU07-RCB-022 — la configuración rápida con desborde no cambia ninguna cita (CA1)", async ({ page }) => {
    await abrir(page, { citas: 4 })
    await aplicarATodas(page, "10000000.00")
    await page.getByRole("button", { name: "Configurar todas" }).click()
    await page.waitForTimeout(1500)
    await expect(page.getByRole("button", { name: "Seleccionar todas" }), "se configuraron las citas con 10 000 000.00").toHaveCount(0)
  })

  test("CPF-HU07-RCB-023 — flujo completo con dos citas: se emite la boleta y el ingreso queda 'Vigente' (CA1–CA6)", async ({ page }, testInfo) => {
    await abrir(page, { citas: 2 })
    for (const _ of [0, 1]) {
      await page.getByRole("combobox").filter({ hasText: "Seleccionar" }).first().click()
      await page.getByRole("option", { name: "Sesión psicológica" }).click()
      await precio(page, 0).fill("60")
      await botonOK(page, 0).click()
      await page.waitForTimeout(800)
    }
    await seleccionarTodas(page)
    const r = await registrar(page)
    expect(r?.status()).toBe(201)
    const body = await r!.json()
    const id = body.id ?? body.data?.id
    await evidence(page, testInfo, "HU-0007 boleta emitida")
    const [fila] = await sql<{ status: string; totalAmount: string }>(`SELECT status, "totalAmount" FROM "AccountingIncome" WHERE id = $1`, [id])
    expect(fila).toEqual({ status: "ISSUED", totalAmount: "120.00" })
  })
})
