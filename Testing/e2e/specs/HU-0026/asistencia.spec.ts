import { test, expect } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { sql } from "../../support/db"
import { crearColaborador, crearDia, fechaLima, limpiar, marcajes } from "../../support/asistencia"

/**
 * Catálogo de Pruebas — HU-0026 (Asistencia del personal — Marcaje) · Módulo F (pantallas).
 * Frontend real contra backend real. Los colaboradores se crean en la base con prefijo QA-E2E-ASI.
 */
test.afterAll(limpiar)

test.describe("HU-0026 — Estación de recepción (F)", () => {
  test.use({ storageState: storageStateFor("admission") })

  test("TCN-PE-ASI-RRH-046 — recepción marca con el DNI y ve «Entrada registrada» (CA1)", async ({ page }, testInfo) => {
    const c = await crearColaborador()
    await page.goto("/attendance/station")
    await page.getByLabel("DNI").fill(c.dni)
    await page.getByRole("button", { name: "Marcar asistencia" }).click()
    await expect(page.getByText(/Entrada registrada/)).toBeVisible()
    await expect(page.getByText(c.firstName).first()).toBeVisible()
    expect((await marcajes(c.id)).length).toBe(1)
    await evidence(page, testInfo, "estacion-entrada")
  })

  test("TCN-PE-ASI-RRH-047 — «Deshacer último marcaje» anula el marcaje (CA2)", async ({ page }, testInfo) => {
    const c = await crearColaborador()
    await page.goto("/attendance/station")
    await page.getByLabel("DNI").fill(c.dni)
    await page.getByRole("button", { name: "Marcar asistencia" }).click()
    await expect(page.getByText(/Entrada registrada/)).toBeVisible()
    await page.getByRole("button", { name: "Deshacer último marcaje" }).click()
    await expect(page.getByText("Marcaje deshecho.")).toBeVisible()
    expect((await marcajes(c.id))[0].voidedAt).not.toBeNull()
    await evidence(page, testInfo, "estacion-deshacer")
  })

  test("TCN-PE-ASI-RRH-050 — una salida a las 23:50 de Lima cuenta en el mismo día (CA1, CA4)", async ({ page }) => {
    // Se registra la entrada a las 23:40 de ayer y se verifica que el día de Lima no se parte.
    const c = await crearColaborador()
    const ayer = fechaLima(-1)
    await sql(`INSERT INTO "AttendanceRecord" (id, "userId", type, "punchedAt", source, "createdAt", "updatedAt")
               VALUES (gen_random_uuid(), $1, 'IN', ($2 || 'T23:40:00-05:00')::timestamptz, 'DNI_MANUAL', now(), now()),
                      (gen_random_uuid(), $1, 'OUT', ($2 || 'T23:50:00-05:00')::timestamptz, 'DNI_MANUAL', now(), now())`, [c.id, ayer])
    await page.goto("/attendance/station")
    const r = await page.request.get(`http://localhost:5000/api/v1/attendance/records?from=${ayer}&to=${ayer}&userId=${c.id}`, {
      headers: { Authorization: `Bearer ${await (await import("../../support/api")).tokenFor("hr")}` },
    })
    const body = await r.json()
    const lista = body?.data ?? body?.records ?? body
    expect(Array.isArray(lista) ? lista.length : -1, JSON.stringify(body).slice(0, 300)).toBe(2)
  })
})

test.describe("HU-0026 — Panel de RR. HH. (F)", () => {
  test.use({ storageState: storageStateFor("hr") })

  test("TCN-PE-ASI-RRH-048 — el resumen mensual muestra el día con tardanza del colaborador (CA3)", async ({ page }, testInfo) => {
    const c = await crearColaborador()
    await crearDia(c.id, fechaLima(-1), "TARDANZA", { lateMinutes: 12 })
    await page.goto("/attendance")
    await page.getByRole("button", { name: "Resumen mensual" }).click()
    const fila = page.locator("tr").filter({ hasText: c.firstName }).filter({ hasText: "Tardanza" })
    await expect(fila.first()).toBeVisible()
    await evidence(page, testInfo, "rrhh-resumen-tardanza")
  })
})

test.describe("HU-0026 — Mi asistencia (F)", () => {
  test.use({ storageState: storageStateFor("psychologist") })

  test("TCN-PE-ASI-RRH-049 — el Psicólogo ve su asistencia del mes (CA4)", async ({ page }, testInfo) => {
    await page.goto("/attendance/me")
    await expect(page.getByLabel("Mes")).toBeVisible()
    await expect(page.getByText("Cargando asistencia…")).toBeHidden()
    await expect(page.getByRole("columnheader", { name: "Estado" }).or(page.getByText("No hay datos para esta consulta."))).toBeVisible()
    await evidence(page, testInfo, "mi-asistencia")
  })
})
