import path from "node:path"
import { defineConfig, devices } from "@playwright/test"
import { TESTING, FRONT_APP, BACK_APP, FRONT_URL, BACK_URL } from "../paths"
import { CONFIRMACION_QA, FRONT_GOOGLE_PORT, FRONT_GOOGLE_URL, GOOGLE_QA_CLIENT_ID, GOOGLE_QA_WORKSPACE_DOMAIN } from "./support/googleConfig"

// Pruebas E2E, de API y de despliegue contra el stack local (Front/ + Back/).
//
// Requisito previo: base de datos arriba y sembrada ->  npm run stack
// Playwright levanta (o reutiliza) el backend y el frontend. El backend arranca con
// e2e/support/backend-preload.cjs: Google Drive y Google Identity simulados + endpoints /__test__/.
const REPORTS = path.join(TESTING, "reports", "e2e")
const BACKEND_PRELOAD = path.join(TESTING, "e2e", "support", "backend-preload.cjs").replace(/\\/g, "/")

export default defineConfig({
  testDir: ".",
  outputDir: path.join(REPORTS, "artifacts"),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [
    ["list"],
    ["html", { outputFolder: path.join(REPORTS, "html"), open: "never" }],
    ["json", { outputFile: path.join(REPORTS, "results.json") }],
  ],
  use: {
    baseURL: FRONT_URL,
    locale: "es-PE",
    timezoneId: "America/Lima",
    viewport: { width: 1440, height: 900 },
    screenshot: "on",
    trace: "retain-on-failure",
    video: "retain-on-failure",
    acceptDownloads: true,
  },
  projects: [
    // Preparación (no es un caso de prueba): 1 reintento por el arranque en frío de Vite tras un pull.
    { name: "setup", testMatch: "auth.setup.ts", retries: 1 },
    {
      // Pruebas HTTP directas al backend (autorización, contratos, datos).
      name: "api",
      testMatch: "specs/**/api*.spec.ts",
      testIgnore: "specs/hallazgos/**",
    },
    {
      // Búsqueda de errores (Admin y Admisión): cada prueba REPRODUCE un defecto del
      // catálogo docs/defectos/ y está marcada con test.fail(). Guarda video, trace y
      // captura SIEMPRE, porque el defecto reproducido cuenta como resultado esperado.
      name: "hallazgos",
      testMatch: "specs/hallazgos/**/*.spec.ts",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, video: "on", trace: "on" },
      dependencies: ["setup"],
    },
    {
      // Controles previos al deploy: migraciones, typecheck y build.
      name: "deploy",
      testMatch: "specs/deploy/**/*.spec.ts",
    },
    {
      name: "chromium",
      testMatch: "specs/**/*.spec.ts",
      testIgnore: ["specs/**/api*.spec.ts", "specs/deploy/**", "specs/hallazgos/**"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
      dependencies: ["setup"],
    },
  ],
  webServer: [
    {
      name: "backend",
      command: "npx tsx server.ts",
      cwd: BACK_APP,
      url: `${BACK_URL}/health`,
      reuseExistingServer: true,
      timeout: 120_000,
      stdout: "ignore",
      stderr: "ignore",
      env: {
        NODE_OPTIONS: `--require=${BACKEND_PRELOAD}`,
        GOOGLE_DRIVE_PATIENTS_FOLDER_ID: "carpeta-pacientes-qa",
        // HU-0025: login con Google contra el Google Identity simulado del preload.
        GOOGLE_AUTH_CLIENT_ID: GOOGLE_QA_CLIENT_ID,
        GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS: GOOGLE_QA_WORKSPACE_DOMAIN,
        CORS_ORIGINS: [FRONT_URL, FRONT_GOOGLE_URL].join(","),
        // Correo simulado por el preload (nodemailer en memoria): credenciales ficticias.
        EMAIL_TRANSPORT: "smtp",
        GMAIL_USER: "qa-mail@senses.test",
        GMAIL_PASS: "qa-sin-envio",
        EMAIL_FROM_ADDRESS: "qa-mail@senses.test",
        // HU-0014: enlace de confirmación de citas (HTTPS simulado detrás de un proxy local de confianza).
        APPOINTMENT_CONFIRMATION_BASE_URL: CONFIRMACION_QA.baseUrl,
        APPOINTMENT_CONFIRMATION_SECRET: CONFIRMACION_QA.secret,
        APPOINTMENT_CONFIRMATION_TRUST_PROXY: "127.0.0.1,::1,::ffff:127.0.0.1",
      },
    },
    {
      name: "frontend",
      command: "npx vite --port 5173 --strictPort",
      cwd: FRONT_APP,
      url: FRONT_URL,
      reuseExistingServer: true,
      timeout: 120_000,
      stdout: "ignore",
      stderr: "pipe",
      // Desde Front 4830b64, sin VITE_API_URL el frontend apunta al backend de PRODUCCIÓN.
      // Las pruebas SIEMPRE usan el backend local.
      env: { VITE_API_URL: BACK_URL },
    },
    {
      // HU-0025: el mismo frontend CON "Continuar con Google" configurado. Las pruebas
      // reemplazan el script de Google (accounts.google.com/gsi/client) por uno simulado.
      name: "frontend-google",
      command: `npx vite --port ${FRONT_GOOGLE_PORT} --strictPort`,
      cwd: FRONT_APP,
      url: FRONT_GOOGLE_URL,
      reuseExistingServer: true,
      timeout: 120_000,
      stdout: "ignore",
      stderr: "pipe",
      env: { VITE_API_URL: BACK_URL, VITE_GOOGLE_AUTH_CLIENT_ID: GOOGLE_QA_CLIENT_ID },
    },
  ],
})
