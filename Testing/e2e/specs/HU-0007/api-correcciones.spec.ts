import { test, expect } from "@playwright/test"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { cobro, limpiarFinanzas, PREFIJO_FIN } from "../../support/finanzas"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0007 · Módulo A (revisión de correcciones) por API: Caja solicita, Gerencia
 * aprueba o rechaza. Cobros QA-E2E-FIN de S/ 100.00, borrados al terminar.
 */
test.afterAll(limpiarFinanzas)

async function pedir(role: RoleKey, method: "get" | "post" | "put", path: string, data?: unknown) {
  const api = await apiAs(role)
  const r = await api[method](path, data === undefined ? undefined : { data })
  const body = await r.json().catch(() => null)
  await api.dispose()
  return { status: r.status(), body }
}
const solicitar = (incomeId: string, reason = `${PREFIJO_FIN} corrección de datos`) =>
  pedir("cashier", "post", `/api/v1/accounting/incomes/${incomeId}/change-requests`, { type: "CORRECTION", reason })
const revisar = (solicitudId: string, data: Record<string, unknown>) => pedir("admin", "put", `/api/v1/accounting/income-change-requests/${solicitudId}/review`, data)
const estado = async (incomeId: string) => (await sql<{ status: string; clientName: string; totalAmount: string }>(`SELECT status, "clientName", "totalAmount" FROM "AccountingIncome" WHERE id = $1`, [incomeId]))[0]
const reemplazo = (citaId: string, monto: number, extra: Record<string, unknown> = {}) => ({
  totalAmount: monto,
  paymentMethod: "CASH",
  allocations: [{ appointmentId: citaId, amount: monto }],
  ...extra,
})

test.describe("HU-0007 — Revisión de correcciones (A)", () => {
  test("CPF-HU07-COR-016 — solicitud solo con comentario: queda pendiente de revisión", async () => {
    const ingreso = await cobro(100)
    const r = await solicitar(ingreso.id, `${PREFIJO_FIN} revisar datos del recibo`)
    expect(r.status).toBe(201)
    const [s] = await sql<{ status: string }>(`SELECT status FROM "ReceiptChangeRequest" WHERE "incomeId" = $1`, [ingreso.id])
    expect(s.status).toBe("PENDING")
  })

  test("CPF-HU07-COR-017 / CPF-HU07-COR-023 — Gerencia aprueba: el recibo queda 'Corregido' con los datos nuevos", async () => {
    const ingreso = await cobro(100)
    const sol = await solicitar(ingreso.id)
    const r = await revisar(sol.body.id ?? sol.body.data.id, { status: "APPROVED", replacement: reemplazo(ingreso.citaId, 100, { clientName: `${PREFIJO_FIN} Cliente corregido` }) })
    expect(r.status, JSON.stringify(r.body).slice(0, 200)).toBe(200)
    expect((await estado(ingreso.id)).status).toBe("CORRECTED")
    const [nuevo] = await sql<{ clientName: string }>(`SELECT "clientName" FROM "AccountingIncome" WHERE "clientName" = $1`, [`${PREFIJO_FIN} Cliente corregido`])
    expect(nuevo, "el comprobante de reemplazo lleva los datos nuevos").toBeTruthy()
  })

  test("CPF-HU07-COR-018 / CPF-HU07-COR-025 — Gerencia rechaza: el recibo no cambia y sigue vigente", async () => {
    const ingreso = await cobro(100)
    const antes = await estado(ingreso.id)
    const sol = await solicitar(ingreso.id)
    expect((await revisar(sol.body.id ?? sol.body.data.id, { status: "REJECTED", reviewComment: "Sin sustento" })).status).toBe(200)
    expect(await estado(ingreso.id)).toEqual(antes)
    expect(antes.status).toBe("ISSUED")
  })

  for (const [id, monto, esperado] of [
    ["019", 100, 200],
    ["020", 50, 200],
    ["021", 150, 400],
    ["022", 100.555, 400],
  ] as const) {
    // Casos CPF-HU07-COR-019, CPF-HU07-COR-020, CPF-HU07-COR-021 y CPF-HU07-COR-022
    test(`CPF-HU07-COR-${id} — corrección con monto ${monto} sobre S/ 100.00 → ${esperado}`, async () => {
      const ingreso = await cobro(100)
      const sol = await solicitar(ingreso.id)
      const r = await revisar(sol.body.id ?? sol.body.data.id, { status: "APPROVED", replacement: reemplazo(ingreso.citaId, monto) })
      expect(r.status, JSON.stringify(r.body).slice(0, 200)).toBe(esperado)
      if (esperado === 400) expect((await estado(ingreso.id)).status, "el recibo no cambia").not.toBe("CORRECTED")
    })
  }

  test("CPF-HU07-COR-024 — un recibo ya corregido no admite nuevas solicitudes", async () => {
    const ingreso = await cobro(100)
    const sol = await solicitar(ingreso.id)
    await revisar(sol.body.id ?? sol.body.data.id, { status: "APPROVED", replacement: reemplazo(ingreso.citaId, 100) })
    const otra = await solicitar(ingreso.id)
    expect(otra.status).toBeGreaterThanOrEqual(400)
  })

  test("CPF-HU07-COR-028 — con una solicitud pendiente no se puede pedir otra", async () => {
    const ingreso = await cobro(100)
    expect((await solicitar(ingreso.id)).status).toBe(201)
    const segunda = await solicitar(ingreso.id)
    expect(segunda.status).toBe(409)
    expect(String(segunda.body?.message)).toMatch(/pendiente/i)
  })
})
