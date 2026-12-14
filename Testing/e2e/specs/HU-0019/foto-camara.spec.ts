import { test, expect } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { FRONT_FEATURES } from "../../../support/frontSource"

/**
 * Catálogo de Pruebas — HU-0019 — TCN-PE-FOT-ADM-024 (captura con cámara web).
 * Chromium con una CÁMARA SIMULADA (patrón de prueba) y el permiso concedido.
 */
test.use({
  storageState: storageStateFor("admission"),
  permissions: ["camera"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
})

test.skip(!FRONT_FEATURES.camera, "NO CONSTRUIDO: el frontend no usa la cámara web (no hay getUserMedia)")

test("TCN-PE-FOT-ADM-024 — tomar la foto con la cámara web (CA1)", async ({ page }, testInfo) => {
  await page.goto("/patients/create")
  await page.getByRole("button", { name: /usar c[aá]mara/i }).click()
  const dialog = page.getByRole("dialog", { name: /tomar fotograf[ií]a/i })
  await expect(dialog).toBeVisible()
  await expect.poll(() => dialog.locator("video").evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 10_000 }).toBeGreaterThan(0)
  await evidence(page, testInfo, "camara-abierta")
  await dialog.getByRole("button", { name: /capturar/i }).click()
  await expect(dialog).toBeHidden()
  const preview = page.getByAltText("Vista previa de la fotografía del paciente")
  await expect(preview).toBeVisible()
  expect(await preview.getAttribute("src")).toMatch(/^blob:/)
  await evidence(page, testInfo, "foto-desde-camara")
})
