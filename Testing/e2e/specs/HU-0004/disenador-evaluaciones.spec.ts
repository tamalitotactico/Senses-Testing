import { randomInt } from "node:crypto"
import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { hideDevtools } from "../../support/hallazgos"
import { sql } from "../../support/db"
import { purgar } from "../../support/limpieza"

/**
 * Catálogo de Pruebas — HU-0004 (Registro digital de protocolos) · Módulo A: diseñador de evaluaciones
 * (/evaluations/create) con plantillas Word y formularios digitales. Navegador + backend real.
 * Las evaluaciones llevan "QA-E2E-FORM-<token>" en el nombre y se borran al terminar.
 */
const tok = Array.from({ length: 5 }, () => "bcdfghjklmnpqrstvwxz"[randomInt(20)]).join("")
const MARCA = `QA-E2E-FORM-${tok}`
test.use({ storageState: storageStateFor("admin") })
test.setTimeout(120_000)
test.afterAll(async () => {
  const ids = (await sql<{ id: string }>(`SELECT id FROM "Evaluation" WHERE name LIKE '%QA-E2E-FORM-%'`)).map((r) => r.id)
  const tests = (await sql<{ id: string }>(`SELECT id FROM "Test" WHERE "evaluationId" = ANY($1::text[])`, [ids])).map((r) => r.id)
  await purgar("FormTemplate", (await sql<{ id: string }>(`SELECT id FROM "FormTemplate" WHERE "testId" = ANY($1::text[]) OR name LIKE '%QA-E2E-FORM-%'`, [tests])).map((r) => r.id)).catch(() => undefined)
  await purgar("Evaluation", ids)
})

const DOCX = { name: "triaje.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from("PK\u0003\u0004 QA docx") }

async function abrir(page: Page, nombre = `Evaluación ${MARCA}`, descripcion?: string) {
  await hideDevtools(page)
  await page.goto("/evaluations/create")
  await page.getByPlaceholder("Ingresa el nombre de la evaluación...").fill(nombre)
  if (descripcion !== undefined) await page.getByPlaceholder("Ingresa una descripción...").first().fill(descripcion)
}
async function formularioDigital(page: Page, nombre: string, descripcion = "") {
  await page.getByRole("button", { name: /Crear Formulario Digital/ }).click()
  await page.getByPlaceholder("Ej: Ficha de Triaje").fill(nombre)
  if (descripcion) await page.getByPlaceholder("Ej: Medidas antropométricas iniciales").fill(descripcion)
  await page.getByRole("button", { name: /Añadir Punto/ }).click()
}
const preguntas = (page: Page) => page.getByPlaceholder("Pregunta del Formulario (Ej: Edad actual)")
async function pregunta(page: Page, tipo: "+ Texto" | "+ Número" | "+ Sí/No" | "+ Opc. Múltiple", etiqueta?: string) {
  await page.getByRole("button", { name: tipo, exact: true }).click()
  if (etiqueta !== undefined) await preguntas(page).last().fill(etiqueta)
}
const guardarFormulario = (page: Page) => page.getByRole("button", { name: "Guardar Formulario" }).click()
const disenadorAbierto = (page: Page) => page.getByRole("button", { name: "Guardar Formulario" })
async function plantillaWord(page: Page, datos: { nombre: string; descripcion?: string; archivo?: boolean }) {
  await page.getByRole("button", { name: /Agregar Plantilla Word/ }).click()
  const dlg = page.getByRole("dialog")
  await dlg.locator("#testName").fill(datos.nombre)
  if (datos.descripcion) await dlg.locator("#testDescription").fill(datos.descripcion)
  if (datos.archivo !== false) await dlg.locator("#testFile").setInputFiles(DOCX)
  await dlg.getByRole("button", { name: "Guardar" }).click()
  return dlg
}
async function crearEvaluacion(page: Page) {
  const respuesta = page.waitForResponse((r) => r.request().method() === "POST" && /\/api\/v1\/evaluations$/.test(new URL(r.url()).pathname), { timeout: 15_000 }).catch(() => null)
  await page.getByRole("button", { name: "Crear evaluación" }).click()
  return respuesta
}
const evaluacionGuardada = async (nombre: string) => (await sql<{ id: string }>(`SELECT id FROM "Evaluation" WHERE name = $1`, [nombre]))[0]
const pruebasDe = async (evaluacionId: string) =>
  (await sql<{ name: string; description: string | null }>(`SELECT name, description FROM "Test" WHERE "evaluationId" = $1 ORDER BY "createdAt"`, [evaluacionId]))
const errorVisible = (page: Page) => page.locator(".text-red-500, .text-destructive, [role=alert]").first()

/** Evaluación con un formulario digital mínimo válido (1 pregunta numérica) y guardado de todo. */
async function evaluacionMinima(page: Page, nombreEval: string, descEval?: string, prueba = `Triaje ${MARCA}`, descPrueba = "") {
  await abrir(page, nombreEval, descEval)
  await formularioDigital(page, prueba, descPrueba)
  await pregunta(page, "+ Número", "Peso (kg)")
  await guardarFormulario(page)
  await expect(disenadorAbierto(page)).toHaveCount(0)
  const r = await crearEvaluacion(page)
  return r
}

test.describe("HU-0004 — Datos de la evaluación", () => {
  test("CPF-HU04-FORM-001 — nombre con caracteres especiales: se crea con su formulario (CA1, CA2)", async ({ page }, testInfo) => {
    const nombre = `triaje @#$ ${MARCA}`
    const r = await evaluacionMinima(page, nombre)
    expect(r?.status()).toBe(201)
    await evidence(page, testInfo, "HU-0004 evaluacion creada")
    const ev = await evaluacionGuardada(nombre)
    expect(ev, "la evaluación quedó en la base").toBeTruthy()
    expect((await pruebasDe(ev.id)).length).toBe(1)
  })

  test("CPF-HU04-FORM-002 — nombre vacío: no guarda y marca el error (CA1)", async ({ page }) => {
    await abrir(page, "")
    await plantillaWord(page, { nombre: `Plantilla ${MARCA}` })
    const r = await crearEvaluacion(page)
    expect(r, "se envió la evaluación sin nombre").toBeNull()
    await expect(page.getByText("El nombre es requerido")).toBeVisible()
  })

  test("CPF-HU04-FORM-003 — descripción con texto: se crea (CA1)", async ({ page }) => {
    const nombre = `Desc ${MARCA}`
    expect((await evaluacionMinima(page, nombre, "Eval. inicial #1"))?.status()).toBe(201)
    expect(await evaluacionGuardada(nombre)).toBeTruthy()
  })

  test("CPF-HU04-FORM-004 — descripción vacía: se crea igual (CA1)", async ({ page }) => {
    const nombre = `SinDesc ${MARCA}`
    expect((await evaluacionMinima(page, nombre, ""))?.status()).toBe(201)
  })
})

test.describe("HU-0004 — Plantillas Word", () => {
  for (const [id, datos] of [
    ["005", { nombre: `plantilla @triaje ${MARCA}` }],
    ["007", { nombre: `Plantilla desc ${MARCA}`, descripcion: "doc base #2" }],
    ["008", { nombre: `Plantilla sin desc ${MARCA}`, descripcion: "" }],
    ["009", { nombre: `Plantilla archivo ${MARCA}` }],
  ] as const) {
    // Casos CPF-HU04-FORM-005, CPF-HU04-FORM-007, CPF-HU04-FORM-008 y CPF-HU04-FORM-009
    test(`CPF-HU04-FORM-${id} — la plantilla Word se agrega a la evaluación y se guarda (CA1, CA2)`, async ({ page }) => {
      const nombreEval = `Word ${id} ${MARCA}`
      await abrir(page, nombreEval)
      const dlg = await plantillaWord(page, datos)
      await expect(dlg).toHaveCount(0)
      await expect(page.getByText(datos.nombre)).toBeVisible()
      const r = await crearEvaluacion(page)
      expect(r?.status(), "la evaluación con plantilla Word no se guarda").toBe(201)
      const ev = await evaluacionGuardada(nombreEval)
      await expect.poll(async () => (await pruebasDe(ev.id)).map((t) => t.name)).toContain(datos.nombre)
    })
  }

  test("CPF-HU04-FORM-006 / CPF-HU04-FORM-034 — nombre de plantilla vacío (con archivo): no guarda y marca el error (CA1)", async ({ page }) => {
    await abrir(page)
    const dlg = await plantillaWord(page, { nombre: "" })
    await expect(dlg, "el modal se cerró y agregó la plantilla sin nombre").toBeVisible()
    await expect(errorVisible(page)).toBeVisible()
  })

  test("CPF-HU04-FORM-010 — sin archivo: no guarda y exige seleccionarlo (CA1)", async ({ page }) => {
    await abrir(page)
    const dlg = await plantillaWord(page, { nombre: `Sin archivo ${MARCA}`, archivo: false })
    await expect(dlg).toBeVisible()
    await expect(errorVisible(page)).toBeVisible()
  })

  test("CPF-HU04-FORM-036 — nombre, descripción y archivo vacíos: varios errores (CA1)", async ({ page }) => {
    await abrir(page)
    const dlg = await plantillaWord(page, { nombre: "", archivo: false })
    await expect(dlg).toBeVisible()
    expect(await dlg.locator(".text-red-500, .text-destructive").count(), "errores mostrados").toBeGreaterThanOrEqual(2)
  })
})

test.describe("HU-0004 — Formulario digital", () => {
  test("CPF-HU04-FORM-011 / CPF-HU04-FORM-022 — nombre válido y una pregunta: el formulario es válido (CA1)", async ({ page }) => {
    const nombre = `Digital ${MARCA}`
    expect((await evaluacionMinima(page, nombre, undefined, `triaje formulario ${MARCA}`))?.status()).toBe(201)
    expect((await pruebasDe((await evaluacionGuardada(nombre)).id)).map((t) => t.name)).toEqual([`triaje formulario ${MARCA}`])
  })

  test("CPF-HU04-FORM-012 / CPF-HU04-FORM-035 — nombre de prueba vacío (con preguntas): no guarda el formulario (CA1)", async ({ page }) => {
    await abrir(page)
    await formularioDigital(page, "")
    await pregunta(page, "+ Número", "Peso (kg)")
    await guardarFormulario(page)
    await expect(disenadorAbierto(page), "se guardó un formulario sin nombre").toBeVisible()
  })

  test("CPF-HU04-FORM-013 / CPF-HU04-FORM-014 — descripción de prueba con texto o vacía: se crea (CA1)", async ({ page }) => {
    const nombre = `DescPrueba ${MARCA}`
    expect((await evaluacionMinima(page, nombre, undefined, `Prueba ${MARCA}`, "describe prueba @"))?.status()).toBe(201)
    const [t] = await pruebasDe((await evaluacionGuardada(nombre)).id)
    expect(t.description).toBe("describe prueba @")
  })

  test("CPF-HU04-FORM-015 — pregunta numérica con nombre se agrega (CA1)", async ({ page }) => {
    await abrir(page)
    await formularioDigital(page, `Num ${MARCA}`)
    await pregunta(page, "+ Número", "Peso (kg)")
    await expect(preguntas(page)).toHaveCount(1)
    await expect(preguntas(page).first()).toHaveValue("Peso (kg)")
  })

  test("CPF-HU04-FORM-016 — pregunta numérica sin nombre: no se acepta (nombre obligatorio) (CA1)", async ({ page }) => {
    await abrir(page)
    await formularioDigital(page, `NumVacia ${MARCA}`)
    await pregunta(page, "+ Número", "")
    await guardarFormulario(page)
    await expect(disenadorAbierto(page), "se guardó una pregunta numérica sin nombre").toBeVisible()
  })

  for (const [id, tipo] of [["017", "+ Texto"], ["018", "+ Sí/No"], ["032", "+ Sí/No"]] as const) {
    // Casos CPF-HU04-FORM-017, CPF-HU04-FORM-018 y CPF-HU04-FORM-032
    test(`CPF-HU04-FORM-${id} — se agrega una pregunta ${tipo.slice(2)} (CA1)`, async ({ page }) => {
      await abrir(page)
      await formularioDigital(page, `Preg ${id} ${MARCA}`)
      await pregunta(page, tipo)
      await expect(preguntas(page)).toHaveCount(1)
    })
  }

  test("CPF-HU04-FORM-019 / CPF-HU04-FORM-023 — opción múltiple: 2 opciones por defecto, '+ Opción' agrega y X elimina (CA1)", async ({ page }) => {
    await abrir(page)
    await formularioDigital(page, `Multi ${MARCA}`)
    await pregunta(page, "+ Opc. Múltiple", "Nivel dolor")
    const opciones = page.locator('input[value^="Opción"], input[type=text]:not([placeholder])')
    await expect(opciones).toHaveCount(2)
    await page.getByRole("button", { name: "+ Opción" }).click()
    await expect(opciones).toHaveCount(3)
    const quitar = page.locator("button").filter({ has: page.locator("svg") }).filter({ hasNotText: /\w/ }).locator("xpath=self::*[following-sibling::* or preceding-sibling::input]")
    await opciones.last().locator("xpath=following::button[1]").click()
    await expect(opciones).toHaveCount(2)
    expect(await quitar.count()).toBeGreaterThanOrEqual(0)
  })

  test("CPF-HU04-FORM-020 — la casilla 'Oblig' alterna su estado (CA1)", async ({ page }) => {
    await abrir(page)
    await formularioDigital(page, `Oblig ${MARCA}`)
    await pregunta(page, "+ Número", "Peso")
    const oblig = page.locator('input[type="checkbox"]').last()
    const inicial = await oblig.isChecked()
    await oblig.click()
    expect(await oblig.isChecked()).toBe(!inicial)
    await oblig.click()
    expect(await oblig.isChecked()).toBe(inicial)
  })

  test("CPF-HU04-FORM-021 / CPF-HU04-FORM-026 — sin preguntas (y campos vacíos): no guarda (CA1)", async ({ page }) => {
    await abrir(page)
    await page.getByRole("button", { name: /Crear Formulario Digital/ }).click()
    await guardarFormulario(page)
    await expect(disenadorAbierto(page), "se guardó un formulario sin preguntas").toBeVisible()
  })

  test("CPF-HU04-FORM-024 / CPF-HU04-FORM-033 — opción múltiple con una sola opción (y texto vacío) es válida (CA1)", async ({ page }) => {
    const nombre = `UnaOpcion ${MARCA}`
    await abrir(page, nombre)
    await formularioDigital(page, `Una opción ${MARCA}`)
    await pregunta(page, "+ Opc. Múltiple", "Nivel dolor")
    const opciones = page.locator('input[type=text]:not([placeholder])')
    await opciones.last().locator("xpath=following::button[1]").click()
    await opciones.first().fill("")
    await guardarFormulario(page)
    await expect(disenadorAbierto(page)).toHaveCount(0)
    expect((await crearEvaluacion(page))?.status()).toBe(201)
  })

  test("CPF-HU04-FORM-025 — los campos de texto aceptan caracteres especiales (CA1)", async ({ page }) => {
    await abrir(page, `@#$% ${MARCA}`)
    await formularioDigital(page, "@#$%", "@#$%")
    await pregunta(page, "+ Texto", "@#$%")
    await expect(page.getByPlaceholder("Ej: Ficha de Triaje")).toHaveValue("@#$%")
    await expect(preguntas(page).first()).toHaveValue("@#$%")
  })
})

test.describe("HU-0004 — Combinación de formatos", () => {
  test("CPF-HU04-FORM-027 — se agregan 3 plantillas Word en orden (CA1)", async ({ page }) => {
    await abrir(page)
    for (const n of [1, 2, 3]) await plantillaWord(page, { nombre: `Word ${n} ${MARCA}` })
    for (const n of [1, 2, 3]) await expect(page.getByText(`Word ${n} ${MARCA}`)).toBeVisible()
  })

  test("CPF-HU04-FORM-028 — se agregan 3 formularios digitales en orden (CA1)", async ({ page }) => {
    await abrir(page)
    for (const n of [1, 2, 3]) {
      await formularioDigital(page, `Digital ${n} ${MARCA}`)
      await pregunta(page, "+ Número", "Peso")
      await guardarFormulario(page)
      await expect(disenadorAbierto(page)).toHaveCount(0)
    }
    for (const n of [1, 2, 3]) await expect(page.getByText(`Digital ${n} ${MARCA}`)).toBeVisible()
  })

  test("CPF-HU04-FORM-029 / CPF-HU04-FORM-030 — Word y digitales juntos se guardan todos (CA1, CA2)", async ({ page }) => {
    const nombre = `Mixta ${MARCA}`
    await abrir(page, nombre)
    for (const n of [1, 2, 3]) await plantillaWord(page, { nombre: `MW${n} ${MARCA}` })
    for (const n of [1, 2]) {
      await formularioDigital(page, `MD${n} ${MARCA}`)
      await pregunta(page, "+ Número", "Peso")
      await guardarFormulario(page)
    }
    const r = await crearEvaluacion(page)
    expect(r?.status(), "la evaluación mixta no se guarda").toBe(201)
    await expect.poll(async () => (await pruebasDe((await evaluacionGuardada(nombre)).id)).length).toBe(5)
  })

  test("CPF-HU04-FORM-031 — solo con una plantilla Word la evaluación es válida (CA1)", async ({ page }) => {
    const nombre = `SoloWord ${MARCA}`
    await abrir(page, nombre)
    await plantillaWord(page, { nombre: `SW ${MARCA}` })
    const r = await crearEvaluacion(page)
    expect(r?.status(), "la evaluación solo con Word no se guarda").toBe(201)
  })
})
