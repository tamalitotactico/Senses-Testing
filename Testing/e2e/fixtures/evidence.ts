import path from "node:path"
import type { Page, TestInfo } from "@playwright/test"
import { TESTING } from "../../paths"

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()

/**
 * Captura de evidencia: guarda una imagen de página completa en
 *   reports/screenshots/<carpeta del spec>/<nombre>.png
 * (p. ej. reports/screenshots/HU-0008/registrar-gasto.png) y la adjunta al
 * reporte HTML de Playwright.
 */
export async function evidence(page: Page, testInfo: TestInfo, name: string) {
  const specDir = path.relative(path.join(TESTING, "e2e", "specs"), path.dirname(testInfo.file))
  const file = path.join(TESTING, "reports", "screenshots", specDir || "general", `${slug(name)}.png`)
  await page.screenshot({ path: file, fullPage: true })
  await testInfo.attach(name, { path: file, contentType: "image/png" })
  return file
}
