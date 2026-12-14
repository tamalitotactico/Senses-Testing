import { test, expect } from "@playwright/test"
import { evidence } from "../../../fixtures/evidence"
import { storageStateFor } from "../../../fixtures/users"
import { apiAs } from "../../../support/api"
import { createPatient } from "../../../support/data"
import { defecto, reproduce, hideDevtools } from "../../../support/hallazgos"

/**
 * Catálogo de Defectos — Admin y Admisión · Módulo: Pacientes (Admisión) · Navegador
 */
test.describe("Admisión — Pacientes (UI)", () => {
  test.use({ storageState: storageStateFor("admission") })
  test.beforeEach(({ page }) => hideDevtools(page))

  test("BUG-ADS-006 — el formulario de paciente no acepta un nombre en blanco (solo espacios)", async ({ page }, testInfo) => {
    reproduce("BUG-ADS-006", "nombre con solo espacios pasa la validación y se guarda")
    // Registrado con religión para que la ficha sea editable (ver TCN-PE-FOT-ADM-045).
    const patient = await createPatient({ body: { religion: "Católica" } })

    await test.step("1. Ir a Gestión de pacientes y abrir la ficha del paciente", async () => {
      await page.goto(`/patient/${patient.id}`)
      await expect(page.getByRole("button", { name: /editar/i })).toBeVisible()
    })
    await test.step("2. Pulsar 'Editar' y reemplazar el Nombre por tres espacios", async () => {
      await page.getByRole("button", { name: /editar/i }).click()
      const firstName = page.locator("#firstName").or(page.getByLabel("Nombres", { exact: true })).first()
      await expect(firstName).toHaveValue("QA")
      await firstName.fill("   ")
    })
    const put = page
      .waitForResponse((r) => r.request().method() === "PUT" && r.url().includes(`/patients/${patient.id}`), { timeout: 8000 })
      .catch(() => null)
    await test.step("3. Pulsar 'Guardar' (marcando el consentimiento si lo pide)", async () => {
      const save = page.getByRole("button", { name: /^guardar$/i })
      await save.click()
      const consent = page.getByRole("checkbox", { name: /tratamiento de mis datos/i })
      if (await consent.waitFor({ state: "visible", timeout: 2000 }).then(() => true, () => false)) {
        await consent.check()
        await save.click()
      }
    })
    await test.step("Esperado: mensaje 'El nombre es obligatorio' y el paciente conserva su nombre", async () => {
      const response = await put
      await evidence(page, testInfo, "BUG-ADS-006 resultado")
      const api = await apiAs("admission")
      const stored = await (await api.get(`/api/v1/patients/${patient.id}`)).json()
      expect(
        stored.firstName.trim(),
        defecto("BUG-ADS-006", `se guardó (PUT ${response?.status() ?? "—"}) con firstName = ${JSON.stringify(stored.firstName)}`)
      ).not.toBe("")
    })
  })
})
