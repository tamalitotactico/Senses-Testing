import { randomInt } from "node:crypto"
import { test, expect, request, type Page } from "@playwright/test"
import { BACK_URL } from "../../../paths"
import { storageStateFor } from "../../fixtures/users"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { hideDevtools } from "../../support/hallazgos"
import { purgar } from "../../support/limpieza"

/**
 * Catálogo de Pruebas — HU-0016 · pantallas de RR. HH.: búsqueda y filtro por rol en /system-users,
 * y activación de cuenta. El libro usaba un rol "Paciente" que ya no existe: los casos de filtro se
 * ejecutan con los roles reales (Admisión, Psicólogo, Interno) conservando la misma lógica.
 */
test.use({ storageState: storageStateFor("hr") })
test.afterAll(async () => {
  await purgar("User", (await sql<{ id: string }>(`SELECT id FROM "User" WHERE email LIKE 'qa-e2e-rhui.%'`)).map((r) => r.id))
})

async function abrir(page: Page) {
  await hideDevtools(page)
  await page.goto("/system-users")
  await expect(page.getByPlaceholder("Buscar por DNI")).toBeVisible()
  await page.waitForLoadState("networkidle")
}
async function filtrarRoles(page: Page, roles: string[]) {
  // El menú se cierra al marcar cada opción: se reabre por rol.
  for (const r of roles) {
    await page.getByRole("button", { name: /Filtrar por rol|^Rol$/ }).click()
    await page.getByRole("menuitemcheckbox", { name: r }).click()
    await page.keyboard.press("Escape").catch(() => undefined)
  }
}
const filas = (page: Page) => page.locator("tbody tr").filter({ hasNot: page.getByText(/sin resultados|no hay/i) })
async function buscarDni(page: Page, dni: string) {
  await page.getByPlaceholder("Buscar por DNI").fill(dni)
  await page.getByRole("button", { name: "Buscar" }).click()
  await page.waitForTimeout(600)
}

test.describe("HU-0016 — Búsqueda y filtros de usuarios (BUS)", () => {
  test("CPF-HU16-BUS-004 / CPF-HU16-BUS-005 — el campo DNI rechaza letras y símbolos (CA2)", async ({ page }) => {
    await abrir(page)
    const campo = page.getByPlaceholder("Buscar por DNI")
    for (const valor of ["a", "@%"]) {
      await campo.fill("")
      await campo.pressSequentially(valor)
      expect(await campo.inputValue(), valor).toBe("")
    }
  })

  for (const [id, rol] of [["007", "Admisión"], ["008", "Psicólogo"]] as const) {
    // Casos CPF-HU16-BUS-007 y CPF-HU16-BUS-008
    test(`CPF-HU16-BUS-${id} — filtrar por un rol (${rol}) muestra solo usuarios con ese rol (CA2)`, async ({ page }) => {
      await abrir(page)
      await filtrarRoles(page, [rol])
      const textos = await filas(page).allInnerTexts()
      expect(textos.length).toBeGreaterThan(0)
      for (const t of textos) expect(t).toContain(rol)
    })
  }

  test("CPF-HU16-BUS-009 / CPF-HU16-BUS-014 — sin rol se ven todos; un rol sin DNI muestra todos los de ese rol (CA2)", async ({ page }) => {
    await abrir(page)
    const todos = await filas(page).count()
    await filtrarRoles(page, ["Psicólogo"])
    const conRol = await filas(page).count()
    expect(todos).toBeGreaterThanOrEqual(conRol)
    expect(conRol).toBeGreaterThan(0)
  })

  test("CPF-HU16-BUS-010 / CPF-HU16-BUS-011 — varios roles que nadie tiene juntos: no muestra usuarios (CA2)", async ({ page }) => {
    await abrir(page)
    await filtrarRoles(page, ["Admisión", "Recursos Humanos"])
    await expect(filas(page)).toHaveCount(0)
    await filtrarRoles(page, ["Gerente"])
    await expect(filas(page)).toHaveCount(0)
  })

  test("CPF-HU16-BUS-012 / CPF-HU16-BUS-013 — DNI + roles: muestra al usuario solo si tiene todos esos roles (CA2)", async ({ page }) => {
    const [interno] = await sql<{ dni: string }>(`SELECT dni FROM "User" WHERE email = 'internal@gmail.com'`)
    await abrir(page)
    await buscarDni(page, interno.dni)
    await filtrarRoles(page, ["Interno"])
    await expect(filas(page)).toHaveCount(1)
    await filtrarRoles(page, ["Gerente"])
    await expect(filas(page)).toHaveCount(0)
  })
})

test.describe("HU-0016 — Activación de cuenta (USR)", () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test("CPF-HU16-USR-011 — contraseñas que no coinciden: no se envía (CA2)", async ({ page }) => {
    const dni = "2" + String(randomInt(0, 10_000_000)).padStart(7, "0")
    const email = `qa-e2e-rhui.${dni}@qa.test`
    const api = await apiAs("hr")
    const [psy] = await sql<{ id: string }>(`SELECT id FROM "Role" WHERE name = 'PSYCHOLOGIST'`)
    await api.post("/api/v1/users", { data: { firstName: "Ana", lastName: "Activa QA", email, dni, roles: [{ roleId: psy.id }] } })
    await api.dispose()
    const ctx = await request.newContext({ baseURL: BACK_URL })
    const bandeja = (await (await ctx.get("/__test__/mail/outbox")).json()) as { to: string; html: string | null }[]
    await ctx.dispose()
    const enlace = (bandeja.filter((m) => m.to === email).at(-1)?.html ?? "").match(/https?:\/\/[^"'\s]+activate[^"'\s]+/)?.[0]
    expect(enlace, "el correo no trae el enlace de activación").toBeTruthy()
    await page.goto(new URL(enlace!).pathname + new URL(enlace!).search)
    const claves = page.locator('input[type="password"]')
    await claves.nth(0).fill("abc123")
    await claves.nth(1).fill("abc124")
    const enviado = page.waitForRequest((r) => r.url().includes("/auth/activate-account") && r.method() === "POST", { timeout: 3000 }).catch(() => null)
    await page.getByRole("button").filter({ hasText: /activar|guardar|confirmar/i }).first().click()
    expect(await enviado, "se envió con contraseñas distintas").toBeNull()
    await expect(page.getByText(/no coinciden/i)).toBeVisible()
  })
})
