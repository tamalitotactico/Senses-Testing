import { test, expect } from "@playwright/test"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { userIdByEmail } from "../../support/data"
import { cambioAprobado, cierreMensual, cobro, egreso, enLima, limpiarFinanzas, mesLibre, pacienteFin, psicologoQA } from "../../support/finanzas"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0012 (Auditoría contable) · Módulos A, B y C por API.
 * Cada operación se hace por la API real y se busca su rastro en GET /accounting-audit.
 * Datos QA-E2E-FIN, borrados al terminar (incluidos sus registros de auditoría).
 */
test.afterAll(limpiarFinanzas)

const AUD = "/api/v1/accounting-audit"
type Log = { id: string; action: string; entityType: string; entityId: string; performedById: string; createdAt: string; previousData: unknown; newData: unknown; reason: string | null }

async function get(role: RoleKey, path: string, params?: Record<string, string>) {
  const api = await apiAs(role)
  const r = await api.get(path, { params })
  const body = await r.json().catch(() => null)
  await api.dispose()
  return { status: r.status(), body }
}
const historial = async (entityType: string, entityId: string) => {
  const r = await get("admin", `${AUD}/entity/${entityType}/${entityId}`)
  expect(r.status).toBe(200)
  return ((r.body?.data ?? r.body) as Log[]) ?? []
}
const ultimaSolicitud = async (incomeId: string) =>
  (await sql<{ id: string }>(`SELECT id FROM "ReceiptChangeRequest" WHERE "incomeId" = $1 ORDER BY "createdAt" DESC LIMIT 1`, [incomeId]))[0].id

test.describe("HU-0012 — Eventos que se registran (A)", () => {
  test("TCN-PE-AUD-GER-001 — emitir un recibo deja un registro de creación con el usuario de Caja y el monto (CA1, CA5)", async () => {
    const ingreso = await cobro(180)
    const logs = await historial("AccountingIncome", ingreso.id)
    const alta = logs.find((l) => /^CREATE/.test(l.action))
    expect(alta, JSON.stringify(logs)).toBeTruthy()
    expect(alta!.performedById).toBe(await userIdByEmail("cashier@gmail.com"))
    expect(JSON.stringify(alta!.newData)).toContain("180.00")
  })

  test("TCN-PE-AUD-GER-002 — solicitar un cambio de recibo queda registrado con lo propuesto (CA2)", async () => {
    const ingreso = await cobro(200)
    await cambioAprobado(ingreso.id, "REFUND", { allocationId: ingreso.asignacionId, requestedAmount: 30 }, undefined, false)
    const logs = await historial("ReceiptChangeRequest", await ultimaSolicitud(ingreso.id))
    const solicitud = logs.find((l) => /^CREATE/.test(l.action))
    expect(solicitud, JSON.stringify(logs)).toBeTruthy()
    expect(JSON.stringify(solicitud!.newData)).toContain("30.00")
    expect(solicitud!.performedById).toBe(await userIdByEmail("cashier@gmail.com"))
  })

  test("TCN-PE-AUD-GER-003 — aprobar el cambio registra la aprobación con el revisor (CA2)", async () => {
    const ingreso = await cobro(200)
    await cambioAprobado(ingreso.id, "CANCELLATION")
    const logs = await historial("ReceiptChangeRequest", await ultimaSolicitud(ingreso.id))
    const aprobacion = logs.find((l) => /^APPROVE/.test(l.action))
    expect(aprobacion, JSON.stringify(logs)).toBeTruthy()
    expect(aprobacion!.performedById).toBe(await userIdByEmail("admin@gmail.com"))
  })

  test("TCN-PE-AUD-GER-004 — rechazar el cambio registra el rechazo con su motivo (CA2)", async () => {
    const ingreso = await cobro(200)
    await cambioAprobado(ingreso.id, "CANCELLATION", {}, undefined, false)
    const solicitudId = await ultimaSolicitud(ingreso.id)
    const api = await apiAs("admin")
    const r = await api.put(`/api/v1/accounting/income-change-requests/${solicitudId}/review`, { data: { status: "REJECTED", reviewComment: "QA-E2E-FIN motivo del rechazo" } })
    expect(r.status()).toBe(200)
    await api.dispose()
    const rechazo = (await historial("ReceiptChangeRequest", solicitudId)).find((l) => /^REJECT/.test(l.action))
    expect(rechazo?.reason).toBe("QA-E2E-FIN motivo del rechazo")
  })

  test("TCN-PE-AUD-GER-005 — registrar un egreso deja un registro de creación (CA3)", async () => {
    const gasto = await egreso(45, { registra: "admission", aprobar: false })
    const logs = await historial("AccountingExpense", gasto.id)
    expect(logs.map((l) => l.action), "el registro del egreso no se audita (BUG-GER-004)").toEqual(expect.arrayContaining([expect.stringMatching(/^CREATE/)]))
  })

  test("TCN-PE-AUD-GER-006 — aprobar un egreso deja un registro de aprobación (CA3)", async () => {
    const gasto = await egreso(45, { registra: "admission" })
    const logs = await historial("AccountingExpense", gasto.id)
    expect(logs.map((l) => l.action), "la aprobación del egreso no se audita (BUG-GER-004)").toEqual(
      expect.arrayContaining([expect.stringMatching(/^APPROVE|STATUS/)])
    )
  })

  test("TCN-PE-AUD-GER-007 — generar, aprobar y cerrar el mes deja CREATE, APPROVE y CLOSE (CA4)", async () => {
    const mes = await mesLibre()
    const cierre = await cierreMensual(mes.year, mes.month, true)
    const api = await apiAs("admin")
    expect((await api.post(`/api/v1/accounting/monthly-closes/${cierre}/close`)).status()).toBe(200)
    await api.dispose()
    const acciones = (await historial("AccountingMonthlyClose", cierre)).map((l) => l.action).sort()
    expect(acciones).toEqual(["APPROVE", "CLOSE", "CREATE"])
  })

  test("TCN-PE-AUD-GER-008 — pagar una comisión deja un registro PAY con el psicólogo y el monto (CA4)", async () => {
    const psico = await psicologoQA(40)
    const mes = await mesLibre()
    await cobro(250, { psicologo: psico.id, paidAt: enLima(mes.dia(8), "10:00") })
    await cierreMensual(mes.year, mes.month, true)
    const [comision] = await sql<{ id: string }>(`SELECT id FROM "PsychologistCommission" WHERE "psychologistId" = $1`, [psico.id])
    const api = await apiAs("admin")
    expect((await api.patch(`/api/v1/accounting/commissions/${comision.id}/pay`)).status()).toBe(200)
    await api.dispose()
    const pago = (await historial("PsychologistCommission", comision.id)).find((l) => l.action === "PAY")
    expect(pago).toBeTruthy()
    const datos = JSON.stringify([pago!.previousData, pago!.newData])
    expect(datos, `el registro solo guarda ${datos}`).toContain(psico.id)
    expect(datos, `el registro solo guarda ${datos}`).toMatch(/100(\.00)?/)
  })

  test("TCN-PE-AUD-GER-009 — cada registro trae usuario, fecha ISO, acción, entidad y datos (CA5)", async () => {
    const ingreso = await cobro(90)
    const [log] = await historial("AccountingIncome", ingreso.id)
    const r = await get("admin", `${AUD}/${log.id}`)
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ id: log.id, entityType: "AccountingIncome", entityId: ingreso.id, action: expect.any(String), performedById: expect.any(String) })
    expect(new Date(r.body.createdAt).toISOString()).toBe(r.body.createdAt)
    expect(r.body).toHaveProperty("previousData")
    expect(r.body).toHaveProperty("newData")
  })

  test("TCN-PE-AUD-GER-011 — una operación rechazada (400) no deja registro (CA5)", async () => {
    const paciente = await pacienteFin()
    const antes = Number((await sql<{ n: string }>(`SELECT count(*) AS n FROM "AccountingAuditLog"`))[0].n)
    const api = await apiAs("cashier")
    const r = await api.post("/api/v1/accounting/incomes", {
      data: { patientId: paciente.id, totalAmount: 50, paymentMethod: "CASH", clientName: "QA-E2E-FIN", clientDocument: paciente.dni, clientPhone: "987654321", allocations: [] },
    })
    await api.dispose()
    expect(r.status()).toBe(400)
    const despues = Number((await sql<{ n: string }>(`SELECT count(*) AS n FROM "AccountingAuditLog"`))[0].n)
    expect(despues).toBe(antes)
  })
})

test.describe("HU-0012 — Inalterabilidad (B)", () => {
  let logId: string
  test.beforeAll(async () => {
    const ingreso = await cobro(70)
    ;[{ id: logId }] = await sql<{ id: string }>(`SELECT id FROM "AccountingAuditLog" WHERE "entityId" = $1`, [ingreso.id])
  })

  test("TCN-PE-AUD-GER-012 — no existe edición de un registro (CA6)", async () => {
    const api = await apiAs("admin")
    const r = await api.put(`${AUD}/${logId}`, { data: { action: "EDITADO" } })
    await api.dispose()
    expect([404, 405]).toContain(r.status())
    const [fila] = await sql<{ action: string }>(`SELECT action FROM "AccountingAuditLog" WHERE id = $1`, [logId])
    expect(fila.action).not.toBe("EDITADO")
  })

  test("TCN-PE-AUD-GER-013 — no existe borrado de un registro (CA6)", async () => {
    const api = await apiAs("admin")
    const r = await api.delete(`${AUD}/${logId}`)
    await api.dispose()
    expect([404, 405]).toContain(r.status())
    expect(await sql(`SELECT 1 FROM "AccountingAuditLog" WHERE id = $1`, [logId])).toHaveLength(1)
  })

  test("TCN-PE-AUD-GER-014 — anular el recibo no borra su auditoría previa (CA6)", async () => {
    const ingreso = await cobro(120)
    const antes = (await historial("AccountingIncome", ingreso.id)).map((l) => l.id)
    await cambioAprobado(ingreso.id, "CANCELLATION")
    const despues = (await historial("AccountingIncome", ingreso.id)).map((l) => l.id)
    expect(despues).toEqual(expect.arrayContaining(antes))
  })
})

test.describe("HU-0012 — Consulta (C)", () => {
  test("TCN-PE-AUD-GER-015 — filtro por acción devuelve solo esa acción (CA7)", async () => {
    const mes = await mesLibre()
    const cierre = await cierreMensual(mes.year, mes.month, true)
    const r = await get("admin", AUD, { action: "APPROVE", take: "100" })
    expect(r.status).toBe(200)
    const logs = r.body.data as Log[]
    expect(logs.map((l) => l.entityId), "incluye la aprobación del cierre recién hecha").toContain(cierre)
    expect(new Set(logs.map((l) => l.action))).toEqual(new Set(["APPROVE"]))
  })

  test("TCN-PE-AUD-GER-016 — una sola convención de acciones (CREATE/CREATED) (CA7)", async () => {
    const acciones = (await sql<{ action: string }>(`SELECT DISTINCT action FROM "AccountingAuditLog"`)).map((r) => r.action)
    const mezcla = ["CREATE", "APPROVE"].filter((base) => acciones.includes(base) && acciones.includes(`${base}D`))
    expect(mezcla, `conviven ${mezcla.map((b) => `${b} y ${b}D`).join(", ")}: filtrar por una oculta la otra`).toEqual([])
  })

  test("TCN-PE-AUD-GER-017 — el filtro por fechas incluye los dos bordes (CA7)", async () => {
    const ingreso = await cobro(60)
    // La fecha se toma de la API (pg lee el timestamp sin zona como hora local y la desplazaría).
    const [log] = await historial("AccountingIncome", ingreso.id)
    const borde = new Date(log.createdAt).toISOString()
    const r = await get("admin", AUD, { from: borde, to: borde, take: "50" })
    expect(r.status).toBe(200)
    expect((r.body.data as Log[]).map((l) => l.entityId)).toContain(ingreso.id)
  })

  test("TCN-PE-AUD-GER-018 — el historial de un recibo muestra todo lo que le pasó, en orden (CA7)", async () => {
    const ingreso = await cobro(200)
    await cambioAprobado(ingreso.id, "CANCELLATION")
    const logs = await historial("AccountingIncome", ingreso.id)
    const fechas = logs.map((l) => new Date(l.createdAt).getTime())
    expect([...fechas].sort((a, b) => b - a), "orden").toEqual(fechas)
    expect(
      logs.length,
      `el historial del recibo solo tiene ${logs.map((l) => l.action).join(", ")}: la solicitud y la aprobación de la anulación quedan bajo otra entidad (ReceiptChangeRequest)`
    ).toBeGreaterThanOrEqual(3)
  })

  test("TCN-PE-AUD-GER-019 — take muy alto se limita o se rechaza (CA7)", async () => {
    const r = await get("admin", AUD, { take: "100000" })
    expect(r.status === 400 || Number(r.body?.meta?.take) <= 100, `respondió ${r.status} con meta.take = ${r.body?.meta?.take}`).toBe(true)
  })

  test("TCN-PE-AUD-GER-020 — un ID inválido responde 400 'ID de log inválido' (CA7)", async () => {
    const r = await get("admin", `${AUD}/abc`)
    expect(r.status).toBe(400)
    expect(JSON.stringify(r.body)).toContain("ID de log inválido")
  })

  test("TCN-PE-AUD-GER-021 — Caja no consulta la auditoría (CA7)", async () => {
    expect((await get("cashier", AUD)).status).toBe(403)
  })

  test("TCN-PE-AUD-GER-022 — RR. HH. no consulta la auditoría (CA7)", async () => {
    expect((await get("hr", AUD)).status).toBe(403)
  })
})
