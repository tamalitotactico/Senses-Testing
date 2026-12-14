import { test, expect } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { hideDevtools } from "../../support/hallazgos"

/**
 * Catálogo de Pruebas — HU-0001 · el Psicólogo busca a sus pacientes en "Mis pacientes".
 * Los casos del libro ejecutados con el rol Psicólogo usan el desplegable "Nombre y Apellido".
 */
test.use({ storageState: storageStateFor("psychologist") })

test("CPF-HU01-BUS-008 / CPF-HU01-BUS-010 / CPF-HU01-BUS-019 / CPF-HU01-BUS-020 — el Psicólogo puede buscar por nombre y apellido en 'Mis pacientes' (CA1, CA2)", async ({ page }, testInfo) => {
  await hideDevtools(page)
  await page.goto("/my-patients")
  await expect(page.getByPlaceholder(/Buscar por DNI/)).toBeVisible()
  await evidence(page, testInfo, "HU-0001 mis pacientes psicologo")
  await expect(
    page.getByText("Nombre y Apellido").or(page.getByPlaceholder("Nombre")).first(),
    "'Mis pacientes' solo permite buscar por DNI"
  ).toBeVisible({ timeout: 5000 })
})
