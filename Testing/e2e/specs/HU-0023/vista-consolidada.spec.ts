import path from "node:path"
import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { FRONT_FEATURES } from "../../../support/frontSource"
import { TESTING } from "../../../paths"
import {
  lunes,
  nuevaSede,
  nuevoConsultorio,
  nuevoHorario,
  nuevoPermiso,
  nuevoUsuario,
  type Consultorio,
  type Sede,
  type Usuario,
} from "../../support/horarios"

/**
 * Catálogo de Pruebas — HU-0023 · Módulo K: interfaz de Admisión (navegador).
 *
 * Se activan solas cuando el frontend consume /work-schedules/consolidated-matrix
 * (FRONT_FEATURES.consolidatedSchedule). Mientras tanto quedan "🔴 No construido".
 * Los localizadores siguen las etiquetas del prototipo de la rama HU-023 (Fecha, Sede, Psicólogo);
 * al integrarse la vista real pueden requerir ajuste.
 */
const NOT_BUILT = FRONT_FEATURES.consolidatedScheduleDemo
  ? "NO CONSTRUIDO: main no consume /work-schedules/consolidated-matrix; solo existe un prototipo con datos ficticios (GeneralScheduleDemo)"
  : "NO CONSTRUIDO: el frontend main no tiene la vista general por sede ni consume /work-schedules/consolidated-matrix"

const L = lunes(9)

const hideDevtools = (page: Page) =>
  page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style")
      style.textContent = ".tsqd-parent-container, .tsqd-open-btn-container { display: none !important; }"
      document.head.appendChild(style)
    })
  })

test.describe("HU-0023 — Vista general por sede en la interfaz de Admisión (K)", () => {
  test.use({ storageState: storageStateFor("admission") })
  test.beforeEach(({ page }) => hideDevtools(page))

  let sede: Sede
  let c1: Consultorio, c2: Consultorio
  let ana: Usuario, luis: Usuario

  test.beforeAll(async () => {
    if (!FRONT_FEATURES.consolidatedSchedule) return
    sede = await nuevaSede()
    c1 = await nuevoConsultorio(sede.id, "K-101")
    c2 = await nuevoConsultorio(sede.id, "K-102")
    ana = await nuevoUsuario("Ana")
    luis = await nuevoUsuario("Luis")
    await nuevoHorario(ana.id, c1.id, "MONDAY", "08:00", "12:00")
    await nuevoHorario(luis.id, c1.id, "MONDAY", "10:00", "13:00")
    await nuevoHorario(luis.id, c2.id, "MONDAY", "15:00", "19:00")
    await nuevoPermiso(ana.id, `${L}T09:00`, `${L}T10:00`)
  })

  /** Abre Gestión de horarios, elige la vista general y aplica sede y fecha. */
  const abrirVistaGeneral = async (page: Page) => {
    await page.goto("/schedules")
    const general = page.getByRole("button", { name: /vista general|por sede/i })
    if (await general.count()) await general.first().click()
    await page.getByLabel(/^fecha$/i).fill(L)
    await page.getByLabel(/^sede$/i).selectOption({ label: sede.name })
  }

  test("Evidencia — pantalla actual de 'Gestión de horarios' para Admisión", async ({ page }, testInfo) => {
    await page.goto("/schedules")
    await expect(page.getByRole("heading", { name: /horarios/i }).first()).toBeVisible()
    await evidence(page, testInfo, "HU-0023 gestion de horarios actual")
    const general = await page.getByText(/vista general|por sede|programación general/i).count()
    testInfo.annotations.push({ type: "vista-general-visible", description: String(general > 0) })
  })

  test("TCN-PE-HOR-ADM-058 — Admisión entra a la vista general por sede desde 'Gestión de horarios' (CA8)", async ({ page }, testInfo) => {
    test.skip(!FRONT_FEATURES.consolidatedSchedule, NOT_BUILT)
    await abrirVistaGeneral(page)
    // El nombre también está en el <select> de sedes: se verifica el encabezado de resultados.
    await expect(page.getByRole("heading", { name: "Programación general por sede" })).toBeVisible()
    await expect(page.getByRole("heading", { name: sede.name })).toBeVisible()
    await evidence(page, testInfo, "HU-0023 vista general")
  })

  test("TCN-PE-HOR-ADM-059 — la vista muestra los bloques reales del backend: psicólogo, horario y consultorio (CA1, CA8)", async ({ page }) => {
    test.skip(!FRONT_FEATURES.consolidatedSchedule, NOT_BUILT)
    await abrirVistaGeneral(page)
    for (const [user, office, range] of [[ana, c1, /08:00/], [luis, c1, /10:00/], [luis, c2, /15:00/]] as const) {
      const row = page.getByRole("row").filter({ hasText: user.fullName }).filter({ hasText: office.name })
      await expect(row.first()).toBeVisible()
      await expect(row.first()).toContainText(range)
    }
  })

  test("TCN-PE-HOR-ADM-060 — en pantalla se ven el permiso parcial y la advertencia de conflicto, y funcionan los filtros (CA2–CA4)", async ({ page }) => {
    test.skip(!FRONT_FEATURES.consolidatedSchedule, NOT_BUILT)
    await abrirVistaGeneral(page)
    const anaRow = page.getByRole("row").filter({ hasText: ana.fullName }).first()
    await expect(anaRow).toContainText(/permiso parcial/i)
    await expect(anaRow).toContainText(/conflicto/i)
    await page.getByLabel(/^psic[oó]logo$/i).selectOption({ label: luis.fullName })
    await expect(page.getByRole("row").filter({ hasText: ana.fullName })).toHaveCount(0)
  })

  test("TCN-PE-HOR-ADM-061 — exportar desde la pantalla descarga el Excel de la sede y fecha elegidas (CA6)", async ({ page }) => {
    test.skip(!FRONT_FEATURES.consolidatedSchedule, NOT_BUILT)
    await abrirVistaGeneral(page)
    const exportar = page.getByRole("button", { name: /exportar|excel|descargar/i }).first()
    await expect(exportar, "la vista general no tiene botón para exportar (la exportación solo existe por API)").toBeVisible({ timeout: 5000 })
    const [download] = await Promise.all([page.waitForEvent("download"), exportar.click()])
    expect(download.suggestedFilename()).toMatch(new RegExp(`${L}\\.(xlsx|csv)$`))
    await download.saveAs(path.join(TESTING, "reports", "downloads", "HU-0023", download.suggestedFilename()))
  })
})
