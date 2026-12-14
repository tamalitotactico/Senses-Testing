import { test, expect } from "@playwright/test"
import { apiAs, bodyOf } from "../../../support/api"
import { defecto, reproduce, expectRejected } from "../../../support/hallazgos"

/**
 * Catálogo de Defectos — Admin y Admisión · Módulo: Mis Gastos (Admisión) · API
 */
const expense = (extra: Record<string, unknown> = {}) => ({
  type: "VARIABLE",
  concept: "QA búsqueda de errores",
  amount: 10,
  purpose: "OTHER",
  receiptType: "TICKET",
  paymentMethod: "CASH",
  ...extra,
})

test.describe("Admisión — Mis Gastos (API)", () => {
  test("BUG-ADS-009 — un gasto no puede registrarse con concepto en blanco", async () => {
    reproduce("BUG-ADS-009", "POST /accounting-expenses acepta concept = '   '")
    const api = await apiAs("admission")

    await test.step("1. Registrar un gasto con Concepto = tres espacios", async () => {
      const response = await api.post("/api/v1/accounting-expenses", { data: expense({ concept: "   " }) })
      expectRejected("BUG-ADS-009", response.status(), `respondió ${response.status()}: el egreso quedó sin concepto`)
    })
  })

  test("BUG-ADS-010 — un monto fuera de rango se rechaza con 400 sin exponer detalles internos", async () => {
    reproduce("BUG-ADS-010", "monto 1e12 provoca 500 con la consulta Prisma y la ruta del servidor")
    const api = await apiAs("admission")

    await test.step("1. Registrar un gasto de S/ 1 000 000 000 000", async () => {
      const response = await api.post("/api/v1/accounting-expenses", { data: expense({ amount: 1e12 }) })
      const body = JSON.stringify(await bodyOf(response))
      expect(response.status(), defecto("BUG-ADS-010", `respondió ${response.status()}`)).toBe(400)
      expect(body, defecto("BUG-ADS-010", "la respuesta expone código interno")).not.toMatch(/prisma|invocation|\.ts:\d+/i)
    })
  })
})
