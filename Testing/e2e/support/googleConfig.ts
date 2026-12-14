// Configuración de "Continuar con Google" (HU-0025) para el stack de pruebas.
// Sin dependencias de Playwright: la importa también playwright.config.ts.

/** Client ID ficticio: el backend de pruebas acepta tokens con esta audiencia. */
export const GOOGLE_QA_CLIENT_ID = "senses-qa-hu0025.apps.googleusercontent.com"

/** Dominio institucional autorizado en el backend de pruebas (GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS). */
export const GOOGLE_QA_WORKSPACE_DOMAIN = "unsa.edu.pe"

/**
 * Segundo frontend, CON Google configurado (VITE_GOOGLE_AUTH_CLIENT_ID). El de 5173 queda sin
 * configurar: así las demás suites no cargan el script de Google y se prueba también ese estado.
 */
export const FRONT_GOOGLE_PORT = 5174
export const FRONT_GOOGLE_URL = `http://localhost:${FRONT_GOOGLE_PORT}`

/** HU-0014: enlace de confirmación de citas en el backend de pruebas (secreto solo de QA). */
export const CONFIRMACION_QA = {
  baseUrl: "https://qa-confirmar.senses.test",
  secret: "5e9a0f3b7c2d4e6f8a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d9e1f3a5b7c9d1e3f",
}
