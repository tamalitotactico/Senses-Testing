import { randomUUID } from "node:crypto"
import { test, expect, type Page, type Route } from "@playwright/test"
import { FRONT_URL } from "../../../paths"
import { evidence } from "../../fixtures/evidence"
import { USERS } from "../../fixtures/users"
import { FRONT_GOOGLE_URL } from "../../support/googleConfig"
import { limpiarUsuariosQA,
  ClienteGoogle,
  GOOGLE_QA_CLIENT_ID,
  MENSAJES,
  claims,
  correoQA,
  expectGoogleBackend,
  filaUsuario,
  firmar,
  nuevoSub,
  usuarioQA,
  type Claims,
} from "../../support/googleIdentity"

test.afterAll(limpiarUsuariosQA)

/**
 * Catálogo de Pruebas — HU-0025 · Módulo F: interfaz de inicio de sesión con Google.
 *
 * Frontend REAL en :5174 (con VITE_GOOGLE_AUTH_CLIENT_ID) contra el backend REAL de pruebas.
 * Lo único simulado es el script de Google Identity Services (accounts.google.com/gsi/client):
 * su botón entrega al frontend un ID token firmado con la llave de QA que acepta el backend, con
 * el MISMO nonce que el frontend le pasó a google.accounts.id.initialize().
 */
const GIS_URL = "https://accounts.google.com/gsi/client"
const GIS_FAKE = `(() => {
  const state = (window.__gis = { inits: [], renders: [], double: false });
  window.google = { accounts: { id: {
    initialize(options) {
      state.options = options;
      state.inits.push({ client_id: options.client_id, nonce: options.nonce, auto_select: options.auto_select });
    },
    renderButton(parent, options) {
      state.renders.push(options);
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.qa = "google-gis";
      button.textContent = "Continuar con Google";
      button.onclick = async () => {
        const credential = await window.__qaGoogleCredential(state.options.nonce);
        const response = credential ? { credential } : {};
        state.options.callback(response);
        if (state.double) state.options.callback(response);
      };
      parent.appendChild(button);
    },
  } } };
})();`

type Identidad = { email: string; overrides?: Claims } | null
interface Gis {
  inits: { client_id: string; nonce: string; auto_select: boolean }[]
  renders: Record<string, unknown>[]
  double: boolean
}

/** Prepara la página: Google simulado, identidad que "elige" el usuario y ventana propia del límite de intentos. */
async function prepararGoogle(page: Page, inicial: Identidad, options: { rateKey?: string; gis?: "ok" | "falla" } = {}) {
  let identidad = inicial
  let gis = options.gis ?? "ok"
  const rateKey = options.rateKey ?? `hu25-ui-${randomUUID()}`
  await page.exposeFunction("__qaGoogleCredential", async (nonce: string) =>
    identidad ? firmar(claims(identidad.email, nonce, identidad.overrides)) : null
  )
  await page.route(GIS_URL, (route) =>
    gis === "ok" ? route.fulfill({ contentType: "application/javascript", body: GIS_FAKE }) : route.abort("failed")
  )
  await page.route(/\/auth\/google(\/nonce)?$/, (route: Route) =>
    route.continue({ headers: { ...route.request().headers(), "x-qa-rate-key": rateKey } })
  )
  return {
    elegir: (nueva: Identidad) => void (identidad = nueva),
    scriptDeGoogle: (estado: "ok" | "falla") => void (gis = estado),
  }
}

const botonGoogle = (page: Page) => page.locator('[data-qa="google-gis"]')
const gisState = (page: Page) => page.evaluate(() => (window as unknown as { __gis: Gis }).__gis)
const alerta = (page: Page) => page.getByRole("alert")
const postsGoogle = (page: Page) => {
  const posts: string[] = []
  page.on("request", (r) => r.method() === "POST" && new URL(r.url()).pathname === "/auth/google" && posts.push(r.url()))
  return posts
}

test.beforeAll(expectGoogleBackend)

test.describe("HU-0025 — Inicio de sesión con Google en la interfaz (F)", () => {
  test.use({ baseURL: FRONT_GOOGLE_URL, storageState: { cookies: [], origins: [] } })

  test("TCN-PE-SSO-USR-043 — la pantalla de login incluye 'Continuar con Google' ligado al desafío del backend (CA1)", async ({ page }, testInfo) => {
    await prepararGoogle(page, null)
    const desafio = page.waitForResponse((r) => r.url().endsWith("/auth/google/nonce"))
    await page.goto("/auth")
    const { nonce } = await (await desafio).json()

    await expect(page.getByRole("heading", { name: "Iniciar Sesión" })).toBeVisible()
    await expect(page.locator("#email"), "el login con contraseña sigue disponible").toBeVisible()
    await expect(page.getByText("o continúa con")).toBeVisible()
    await expect(botonGoogle(page)).toHaveText("Continuar con Google")
    await evidence(page, testInfo, "HU-0025 boton Continuar con Google")

    const gis = await gisState(page)
    expect(gis.inits.at(-1), "Google se inicializa con el client ID y el nonce emitido por el backend").toEqual({
      client_id: GOOGLE_QA_CLIENT_ID,
      nonce,
      auto_select: false,
    })
    expect(gis.renders.at(-1)).toMatchObject({ text: "continue_with", locale: "es" })
  })

  test("TCN-PE-SSO-USR-044 — flujo completo: Google → elegir rol → inicio con el menú del rol (CA2, CA3)", async ({ page, context }, testInfo) => {
    const usuario = await usuarioQA({ roles: ["ADMISSION"] })
    await prepararGoogle(page, { email: usuario.email })
    await page.goto("/auth")
    await botonGoogle(page).click()

    await expect(page).toHaveURL(/\/auth\/select/)
    await page.getByRole("combobox").click()
    await page.getByRole("option", { name: USERS.admission.roleLabel!, exact: true }).click()
    await page.getByRole("button", { name: "Ingresar" }).click()
    await expect(page).not.toHaveURL(/\/auth/)

    const menu = page.locator('[data-sidebar="menu-button"]')
    await expect(menu.first()).toBeVisible()
    expect((await menu.allInnerTexts()).map((t) => t.trim()), "menú de Admisión").toContain("Buzón de sugerencias")
    await evidence(page, testInfo, "HU-0025 ingreso con Google como Admision")

    const cookies = await context.cookies()
    expect(cookies.find((c) => c.name === "refreshToken")?.httpOnly).toBe(true)
    expect(cookies.find((c) => c.name === "googleLoginNonce"), "el desafío se consumió").toBeUndefined()
    expect((await filaUsuario(usuario.id)).googleSub).not.toBeNull()
  })

  // Casos generados en este bucle: TCN-PE-SSO-USR-045, TCN-PE-SSO-USR-046, TCN-PE-SSO-USR-047 y TCN-PE-SSO-USR-055.
  for (const [id, caso, preparar, esperado] of [
    ["045", "cuenta Google sin usuario en Senses", async () => ({ email: correoQA() }), MENSAJES.sinUsuario],
    ["046", "usuario inactivo", async () => ({ email: (await usuarioQA({ active: false })).email }), MENSAJES.inactiva],
    ["047", "proveedor de correo no permitido", async () => ({ email: (await usuarioQA({ email: correoQA("outlook.com") })).email }), MENSAJES.dominio],
    [
      "055",
      "usuario vinculado a otra cuenta Google",
      async () => ({ email: (await usuarioQA({ googleSub: nuevoSub() })).email }),
      MENSAJES.vinculadoOtra,
    ],
  ] as const) {
    test(`TCN-PE-SSO-USR-${id} — ${caso}: se deniega con una alerta y no se crea sesión (CA3)`, async ({ page, context }, testInfo) => {
      await prepararGoogle(page, await preparar())
      await page.goto("/auth")
      await botonGoogle(page).click()
      await expect(alerta(page)).toHaveText(esperado)
      await evidence(page, testInfo, `HU-0025 ${caso}`)
      await expect(page).toHaveURL(/\/auth\/?$/)
      expect((await context.cookies()).find((c) => c.name === "refreshToken"), "sin sesión").toBeUndefined()
    })
  }

  test("TCN-PE-SSO-USR-048 — desafío vencido: avisa, pide un desafío nuevo solo y el segundo intento entra", async ({ page, context }, testInfo) => {
    const usuario = await usuarioQA()
    await prepararGoogle(page, { email: usuario.email })
    await page.goto("/auth")
    await expect(botonGoogle(page)).toBeVisible()
    const primero = (await gisState(page)).inits.at(-1)!.nonce

    await context.clearCookies({ name: "googleLoginNonce" }) // pasaron los 10 minutos
    const nuevoDesafio = page.waitForResponse((r) => r.url().endsWith("/auth/google/nonce"))
    await botonGoogle(page).click()
    await expect(alerta(page)).toHaveText(MENSAJES.reiniciar)
    await nuevoDesafio
    await expect.poll(async () => (await gisState(page)).inits.at(-1)!.nonce, "Google se reinicia con otro nonce").not.toBe(primero)
    await evidence(page, testInfo, "HU-0025 desafio vencido")

    await botonGoogle(page).click()
    await expect(page).toHaveURL(/\/auth\/select/)
  })

  test("TCN-PE-SSO-USR-049 — Google no entrega credencial (ventana cerrada): avisa y no llama al backend", async ({ page }) => {
    await prepararGoogle(page, null)
    const posts = postsGoogle(page)
    await page.goto("/auth")
    await botonGoogle(page).click()
    await expect(alerta(page)).toHaveText("Google no devolvió una credencial válida. Vuelve a intentarlo.")
    expect(posts).toEqual([])
  })

  test("TCN-PE-SSO-USR-050 — el servicio de Google no carga: avisa y 'Reintentar' lo recupera", async ({ page }, testInfo) => {
    const usuario = await usuarioQA()
    const google = await prepararGoogle(page, { email: usuario.email }, { gis: "falla" })
    await page.goto("/auth")
    await expect(alerta(page)).toHaveText("No se pudo conectar con el servicio de Google.")
    const reintentar = page.getByRole("button", { name: "Reintentar conexión con Google" })
    await expect(reintentar).toBeVisible()
    await evidence(page, testInfo, "HU-0025 Google no carga")

    google.scriptDeGoogle("ok")
    await reintentar.click()
    await botonGoogle(page).click()
    await expect(page).toHaveURL(/\/auth\/select/)
  })

  test("TCN-PE-SSO-USR-051 — Senses no responde al pedir el desafío: avisa y 'Reintentar' lo recupera", async ({ page }) => {
    await prepararGoogle(page, null)
    let caido = true
    await page.route(/\/auth\/google\/nonce$/, (route) => (caido ? route.abort("connectionrefused") : route.fallback()))
    await page.goto("/auth")
    await expect(alerta(page)).toHaveText("No se pudo conectar con Senses. Revisa tu conexión e inténtalo nuevamente.")
    caido = false
    await page.getByRole("button", { name: "Reintentar conexión con Google" }).click()
    await expect(botonGoogle(page)).toBeVisible()
  })

  test("TCN-PE-SSO-USR-052 — límite de intentos alcanzado: indica cuántos segundos esperar", async ({ page }, testInfo) => {
    const rateKey = `hu25-ui-${randomUUID()}`
    const mismoEquipo = await ClienteGoogle.abrir({ rateKey })
    try {
      for (let i = 0; i < 60; i++) await mismoEquipo.desafio()
    } finally {
      await mismoEquipo.close()
    }
    await prepararGoogle(page, null, { rateKey })
    await page.goto("/auth")
    await expect(alerta(page)).toContainText("Se alcanzó el límite de intentos")
    await evidence(page, testInfo, "HU-0025 limite de intentos")
    const texto = await alerta(page).innerText()
    expect(
      texto,
      `la pantalla dice "${texto}": el backend envía Retry-After, pero no lo expone por CORS (Access-Control-Expose-Headers) y el navegador no puede leerlo`
    ).toMatch(/Inténtalo de nuevo en \d+ segundos/)
  })

  test("TCN-PE-SSO-USR-054 — una respuesta repetida de Google no envía dos ingresos", async ({ page }) => {
    const usuario = await usuarioQA()
    await prepararGoogle(page, { email: usuario.email })
    const posts = postsGoogle(page)
    await page.goto("/auth")
    await expect(botonGoogle(page)).toBeVisible()
    await page.evaluate(() => void ((window as unknown as { __gis: Gis }).__gis.double = true))
    await botonGoogle(page).click()
    await expect(page).toHaveURL(/\/auth\/select/)
    expect(posts.length, "POST /auth/google").toBe(1)
  })
})

test.describe("HU-0025 — Entorno sin Google configurado (F)", () => {
  test.use({ baseURL: FRONT_URL, storageState: { cookies: [], origins: [] } })

  test("TCN-PE-SSO-USR-053 — sin client ID: botón deshabilitado con aviso y el login con contraseña sigue funcionando", async ({ page }, testInfo) => {
    const desafios: string[] = []
    page.on("request", (r) => r.url().includes("/auth/google") && desafios.push(r.url()))
    let scriptGoogle = false
    page.on("request", (r) => r.url().startsWith("https://accounts.google.com/") && (scriptGoogle = true))

    await page.goto("/auth")
    await expect(page.getByRole("button", { name: "Continuar con Google" })).toBeDisabled()
    await expect(page.getByRole("status")).toHaveText("El acceso con Google no está configurado en este entorno.")
    await evidence(page, testInfo, "HU-0025 sin configurar")
    expect(desafios, "no pide desafíos").toEqual([])
    expect(scriptGoogle, "no carga el script de Google").toBe(false)

    await page.locator("#email").fill(USERS.admission.email)
    await page.locator("#password").fill(USERS.admission.password)
    await page.getByRole("button", { name: "Ingresar" }).click()
    await expect(page).toHaveURL(/\/auth\/select/)
  })
})
