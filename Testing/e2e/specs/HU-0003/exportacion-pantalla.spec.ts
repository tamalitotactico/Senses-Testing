import fs from "node:fs"
import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { hideDevtools } from "../../support/hallazgos"
import { sql } from "../../support/db"

/** Catálogo de Pruebas — HU-0003 · Módulos B (020) y C: exportación desde la pantalla de pacientes. */
test.setTimeout(180_000)

async function exportar(page: Page) {
  const [descarga] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByRole("button", { name: "Exportar pacientes" }).click()])
  const texto = fs.readFileSync((await descarga.path())!, "utf8").replace(/^﻿/, "")
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim())
  return { nombre: descarga.suggestedFilename(), filas: lineas.length - 1, texto }
}
const pacientesActivos = async () => Number((await sql<{ n: string }>(`SELECT count(*) AS n FROM "Patient" WHERE "isActive" = true`))[0].n)

test.describe("Admisión", () => {
  test.use({ storageState: storageStateFor("admission") })
  test("TCN-PE-EXP-GER-020 — Admisión ve 'Exportar pacientes' y descarga el archivo (CA9)", async ({ page }, testInfo) => {
    await hideDevtools(page)
    await page.goto("/patients")
    await expect(page.getByRole("button", { name: "Exportar pacientes" })).toBeVisible()
    await evidence(page, testInfo, "HU-0003 exportar admision")
    const r = await exportar(page)
    expect(r.filas).toBeGreaterThan(0)
  })
})

test.describe("Gerencia", () => {
  test.use({ storageState: storageStateFor("admin") })
  test.beforeEach(async ({ page }) => {
    await hideDevtools(page)
    await page.goto("/patients")
    await expect(page.getByRole("button", { name: "Exportar pacientes" })).toBeVisible()
  })

  test("TCN-PE-EXP-GER-022 — Gerencia filtra por distrito y exporta lo filtrado (CA3, CA6)", async ({ page }, testInfo) => {
    await evidence(page, testInfo, "HU-0003 filtros pacientes")
    const distrito = page.getByLabel(/distrito/i).or(page.getByRole("combobox", { name: /distrito/i }))
    await expect(distrito.first(), "la pantalla de pacientes no tiene filtro por distrito (solo DNI y nombre)").toBeVisible({ timeout: 5000 })
  })

  test("TCN-PE-EXP-GER-023 — el archivo tiene tantas filas como pacientes lista la tabla (CA1)", async ({ page }) => {
    const r = await exportar(page)
    expect(r.filas).toBe(await pacientesActivos())
  })

  test("TCN-PE-EXP-GER-024 — tras filtrar y limpiar, la exportación trae todos los pacientes (CA3)", async ({ page }) => {
    const campo = page.getByPlaceholder(/^Buscar/).first()
    await campo.fill("12345678")
    await page.getByRole("button", { name: "Buscar" }).first().click()
    await campo.fill("")
    await page.getByRole("button", { name: "Buscar" }).first().click()
    const r = await exportar(page)
    expect(r.filas).toBe(await pacientesActivos())
  })
})
