import { test, expect } from "@playwright/test"
import { apiAs, bodyOf } from "../../../support/api"
import { basePatientPayload, uniqueDni } from "../../../support/data"
import { defecto, reproduce, expectRejected } from "../../../support/hallazgos"

/**
 * Catálogo de Defectos — Admin y Admisión · Módulo: Pacientes (Admisión) · API
 * La pantalla bloquea la fecha de nacimiento futura, pero el backend (fuente de verdad) no.
 */
test.describe("Admisión — Pacientes (API)", () => {
  test("BUG-ADS-007 — la API rechaza fechas de nacimiento futuras o imposibles", async () => {
    reproduce("BUG-ADS-007", "POST /patients acepta nacimiento en 2030 y en 1800")
    const api = await apiAs("admission")

    for (const birthdate of ["2030-01-01T00:00:00.000Z", "1800-01-01T00:00:00.000Z"]) {
      await test.step(`Registrar un paciente con fecha de nacimiento ${birthdate.slice(0, 10)}`, async () => {
        const payload = { ...(await basePatientPayload(await uniqueDni())), birthdate }
        const response = await api.post("/api/v1/patients", { data: payload })
        expectRejected("BUG-ADS-007", response.status(), `nacimiento ${birthdate.slice(0, 10)} respondió ${response.status()}`)
      })
    }
  })

  test("BUG-ADS-008 — registrar un DNI repetido explica que el DNI ya existe", async () => {
    reproduce("BUG-ADS-008", "DNI duplicado responde el mensaje genérico 'Error creando el paciente'")
    const api = await apiAs("admission")
    const payload = await basePatientPayload(await uniqueDni())

    await test.step("1. Registrar un paciente nuevo", async () => {
      expect((await api.post("/api/v1/patients", { data: payload })).status()).toBe(201)
    })
    await test.step("2. Registrar otro paciente con el MISMO DNI", async () => {
      const response = await api.post("/api/v1/patients", { data: { ...payload, firstName: "Otro" } })
      const body = await bodyOf(response)
      expect(response.status()).toBeGreaterThanOrEqual(400)
      expect(String(body.message), defecto("BUG-ADS-008", `mensaje recibido: "${body.message}"`)).toMatch(/dni/i)
    })
  })
})
