import { test, expect } from "@playwright/test"
import { userIdByEmail } from "../../support/data"
import { buzon, detalle, enviar, filaSugerencia, gestionar, historial, token } from "../../support/buzon"

/**
 * Catálogo de Pruebas — HU-0024 · Módulos E (bandeja de RR. HH.), F (gestión: clasificación,
 * estados, concurrencia, cierre y reapertura) y G (plan de acción y seguimiento). Backend real.
 * Cada prueba aísla sus casos con un token en el mensaje y filtra la bandeja por `q`.
 */
const lista = (params: Record<string, string>) => buzon("hr", "get", "", { params })
const codigos = async (params: Record<string, string>) => (await lista(params)).body.data.map((s: { code: string }) => s.code)

test.describe("HU-0024 — Bandeja de RR. HH. (E)", () => {
  test("TCN-PE-BUZ-RRH-021 — orden del más reciente al más antiguo y paginación con totales (CA4)", async () => {
    const tag = token()
    const sent: string[] = []
    for (let i = 0; i < 3; i++) sent.push((await enviar("admission", { message: `Orden ${i} ${tag}` })).code)
    expect(await codigos({ q: tag })).toEqual([...sent].reverse())
    const page2 = await lista({ q: tag, take: "2", page: "2" })
    expect(page2.body.meta).toEqual({ page: 2, take: 2, total: 3, totalPages: 2 })
    expect(page2.body.data.map((s: { code: string }) => s.code)).toEqual([sent[0]])
    expect((await lista({ take: "101" })).status, "take máximo 100").toBe(400)
    expect((await lista({ page: "0" })).status, "página 0").toBe(400)
  })

  test("TCN-PE-BUZ-RRH-022 — búsqueda por código o texto, sin distinguir mayúsculas; % y _ son literales", async () => {
    const tag = token()
    const a = await enviar("admission", { message: `Ventilación del ${tag}% piso` })
    const b = await enviar("admission", { message: `Ventilación del ${tag}x piso` })
    expect(await codigos({ q: a.code })).toEqual([a.code])
    expect(await codigos({ q: `VENTILACIÓN DEL ${tag}`.toLowerCase() })).toEqual([b.code, a.code])
    expect(await codigos({ q: `${tag}%` }), "% literal").toEqual([a.code])
    expect(await codigos({ q: `${tag.slice(0, -1)}_` }), "_ literal: no hay mensajes con '_' tras el token").toEqual([])
  })

  test("TCN-PE-BUZ-RRH-023 — filtros por tipo, área, prioridad (incluida 'sin asignar'), canal, procedencia, importancia y anonimato (CA4)", async () => {
    const tag = token()
    const obs = await enviar("psychologist", { message: `F1 ${tag}`, recordType: "OBSERVATION", area: "INFRASTRUCTURE", respondentType: "PSYCHOLOGIST", perceivedImportance: "HIGH" })
    const sug = await enviar("cashier", { message: `F2 ${tag}`, contactConsent: true, contactName: "Ide", perceivedImportance: "LOW" })
    const fis = await enviar("hr", { message: `F3 ${tag}`, perceivedImportance: null })
    await gestionar(sug.id, { priority: "CRITICAL" })
    expect(await codigos({ q: tag, recordType: "OBSERVATION" })).toEqual([obs.code])
    expect(await codigos({ q: tag, area: "INFRASTRUCTURE" })).toEqual([obs.code])
    expect(await codigos({ q: tag, priority: "CRITICAL" })).toEqual([sug.code])
    expect((await codigos({ q: tag, priority: "UNASSIGNED" })).sort()).toEqual([obs.code, fis.code].sort())
    expect(await codigos({ q: tag, channel: "PHYSICAL_FORM" })).toEqual([fis.code])
    expect(await codigos({ q: tag, respondentType: "PSYCHOLOGIST" })).toEqual([obs.code])
    expect(await codigos({ q: tag, perceivedImportance: "LOW" })).toEqual([sug.code])
    expect(await codigos({ q: tag, isAnonymous: "false" })).toEqual([sug.code])
    expect((await lista({ status: "ARCHIVED" })).status, "estado histórico no filtrable").toBe(400)
  })

  test("TCN-PE-BUZ-RRH-024 — rango de fechas inclusivo con zona horaria; sin zona o invertido se rechaza", async () => {
    const tag = token()
    const receipt = await enviar("admission", { message: `Fecha ${tag}` })
    const at = new Date(receipt.createdAt).getTime()
    const iso = (ms: number) => new Date(ms).toISOString()
    expect(await codigos({ q: tag, dateFrom: iso(at), dateTo: iso(at) }), "límites inclusivos").toEqual([receipt.code])
    expect(await codigos({ q: tag, dateFrom: iso(at + 1) })).toEqual([])
    expect((await lista({ dateFrom: "2026-10-01T00:00:00" })).status, "sin zona horaria").toBe(400)
    expect((await lista({ dateFrom: "2026-10-02T00:00:00-05:00", dateTo: "2026-10-01T00:00:00-05:00" })).status, "invertido").toBe(400)
  })
})

test.describe("HU-0024 — Gestión del caso (F)", () => {
  test("TCN-PE-BUZ-RRH-025 — clasificar prioridad y responsable sube la versión y audita antes/después con el usuario de RR. HH. (CA3)", async () => {
    const receipt = await enviar("admission")
    const r = await gestionar(receipt.id, { priority: "HIGH", responsible: "Jefatura de Admisión" }, 1)
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ priority: "HIGH", responsible: "Jefatura de Admisión", version: 2, status: "NEW" })
    const last = (await historial(receipt.id)).at(-1)!
    expect(last).toMatchObject({ event: "CLASSIFIED", version: 2, changedById: await userIdByEmail("hr@gmail.com") })
    expect(last.details).toMatchObject({ priority: { before: null, after: "HIGH" }, responsible: { before: null, after: "Jefatura de Admisión" } })
  })

  test("TCN-PE-BUZ-RRH-026 — cambio de estado se audita; un PATCH sin cambios reales no sube la versión", async () => {
    const receipt = await enviar("admission")
    expect((await gestionar(receipt.id, { status: "IN_ANALYSIS" }, 1)).body.version).toBe(2)
    expect((await historial(receipt.id)).at(-1)).toMatchObject({ event: "STATUS_CHANGED", fromStatus: "NEW", toStatus: "IN_ANALYSIS" })
    const same = await gestionar(receipt.id, { status: "IN_ANALYSIS" }, 2)
    expect(same.status).toBe(200)
    expect(same.body.version, "sin cambios").toBe(2)
    expect((await gestionar(receipt.id, {}, 2)).status, "cuerpo sin cambios").toBe(400)
  })

  test("TCN-PE-BUZ-RRH-027 — control de concurrencia: versión vieja 409; dos ediciones simultáneas, solo una gana", async () => {
    const receipt = await enviar("admission")
    await gestionar(receipt.id, { priority: "LOW" }, 1)
    const stale = await gestionar(receipt.id, { priority: "HIGH" }, 1)
    expect(stale.status).toBe(409)
    expect(stale.body.message).toMatch(/fue modificada/i)
    const [a, b] = await Promise.all([gestionar(receipt.id, { responsible: "A" }, 2), gestionar(receipt.id, { responsible: "B" }, 2)])
    expect([a.status, b.status].sort()).toEqual([200, 409])
    expect((await filaSugerencia(receipt.id)).version).toBe(3)
  })

  test("TCN-PE-BUZ-RRH-028 — la recurrencia solo se evalúa en observaciones y situaciones que requieren mejora", async () => {
    const obs = await enviar("psychologist", { recordType: "OBSERVATION" })
    expect((await gestionar(obs.id, { isRecurrent: true }, 1)).body.isRecurrent).toBe(true)
    const sit = await enviar("psychologist", { recordType: "IMPROVEMENT_NEEDED" })
    expect((await gestionar(sit.id, { isRecurrent: false }, 1)).status).toBe(200)
    for (const recordType of ["SUGGESTION", "RECOGNITION"]) {
      const other = await enviar("psychologist", { recordType })
      expect((await gestionar(other.id, { isRecurrent: true }, 1)).status, recordType).toBe(400)
    }
  })

  test("TCN-PE-BUZ-RRH-029 — el cierre exige resultado y criterio; el administrativo exige justificación (CA3)", async () => {
    const receipt = await enviar("admission")
    expect((await gestionar(receipt.id, { status: "CLOSED" }, 1)).status, "sin resultado ni criterio").toBe(400)
    expect((await gestionar(receipt.id, { status: "CLOSED", resultScore: 2 }, 1)).status, "sin criterio").toBe(400)
    expect((await gestionar(receipt.id, { status: "CLOSED", resultScore: 4, closureReason: "RESOLVED" }, 1)).status, "resultado 4").toBe(400)
    expect((await gestionar(receipt.id, { status: "CLOSED", resultScore: 1, closureReason: "ADMINISTRATIVE" }, 1)).status, "administrativo sin justificación").toBe(400)
    expect((await gestionar(receipt.id, { status: "IN_ANALYSIS", resultScore: 2 }, 1)).status, "datos de cierre sin cerrar").toBe(400)
    const closed = await gestionar(receipt.id, { status: "CLOSED", resultScore: 1, closureReason: "ADMINISTRATIVE", closureJustification: "Duplicado de SUG previo" }, 1)
    expect(closed.status).toBe(200)
    expect(closed.body).toMatchObject({ status: "CLOSED", resultScore: 1, closureReason: "ADMINISTRATIVE", closureJustification: "Duplicado de SUG previo" })
    expect(closed.body.closedAt).not.toBeNull()
  })

  test("TCN-PE-BUZ-RRH-030 — un caso cerrado no se modifica; solo se reabre a 'En análisis' y la reapertura conserva el cierre anterior", async () => {
    const receipt = await enviar("admission")
    await gestionar(receipt.id, { status: "CLOSED", resultScore: 3, closureReason: "RESOLVED" }, 1)
    expect((await gestionar(receipt.id, { priority: "HIGH" }, 2)).status, "cambiar prioridad").toBe(409)
    expect((await gestionar(receipt.id, { status: "FOLLOW_UP" }, 2)).status, "reabrir a otro estado").toBe(409)
    expect((await buzon("hr", "post", `/${receipt.id}/actions`, { data: { expectedVersion: 2, action: "Tarde" } })).status, "agregar acción").toBe(409)
    const reopened = await gestionar(receipt.id, { status: "IN_ANALYSIS" }, 2)
    expect(reopened.status).toBe(200)
    expect(reopened.body).toMatchObject({ status: "IN_ANALYSIS", resultScore: null, closureReason: null, closedAt: null })
    const last = (await historial(receipt.id)).at(-1)!
    expect(last.event).toBe("REOPENED")
    expect(last.details.previousClosure).toMatchObject({ resultScore: 3, closureReason: "RESOLVED" })
  })

  test("TCN-PE-BUZ-RRH-031 — el historial es completo y ordenado: recibido, clasificado, acción, cerrado, reabierto", async () => {
    const receipt = await enviar("admission")
    await gestionar(receipt.id, { priority: "MEDIUM" }, 1)
    await buzon("hr", "post", `/${receipt.id}/actions`, { data: { expectedVersion: 2, action: "Revisar turnos" } })
    await gestionar(receipt.id, { status: "CLOSED", resultScore: 2, closureReason: "PARTIALLY_RESOLVED" }, 3)
    await gestionar(receipt.id, { status: "IN_ANALYSIS" }, 4)
    const view = await detalle(receipt.id)
    expect(view.history.map((h: { event: string; version: number }) => `${h.version} ${h.event}`)).toEqual([
      "1 RECEIVED", "2 CLASSIFIED", "3 ACTION_ADDED", "4 CLOSED", "5 REOPENED",
    ])
    expect(view.version).toBe(5)
  })

  test("TCN-PE-BUZ-RRH-032 — sugerencia inexistente 404 e identificador inválido 400", async () => {
    expect((await buzon("hr", "get", "/00000000-0000-4000-8000-000000000000")).status).toBe(404)
    expect((await buzon("hr", "get", "/no-es-uuid")).status).toBe(400)
    expect((await gestionar("00000000-0000-4000-8000-000000000000", { priority: "LOW" }, 1)).status).toBe(404)
  })
})

test.describe("HU-0024 — Plan de acción y seguimiento (G)", () => {
  const accion = (id: string, expectedVersion: number, data: Record<string, unknown>) =>
    buzon("hr", "post", `/${id}/actions`, { data: { expectedVersion, ...data } })
  const seguir = (id: string, actionId: string, expectedVersion: number, data: Record<string, unknown>) =>
    buzon("hr", "patch", `/${id}/actions/${actionId}`, { data: { expectedVersion, ...data } })

  test("TCN-PE-BUZ-RRH-033 — agregar una acción pasa a 'Con plan de acción'; en seguimiento se mantiene (CA3)", async () => {
    const nuevo = await enviar("admission")
    const r = await accion(nuevo.id, 1, { action: "Instalar señalética", responsible: "Logística", dueDate: "2026-12-15", expectedEvidence: "Foto" })
    expect(r.status).toBe(201)
    expect(r.body.status).toBe("ACTION_PLANNED")
    expect(r.body.actions[0]).toMatchObject({ action: "Instalar señalética", responsible: "Logística", expectedEvidence: "Foto", implementedAt: null })
    expect(r.body.actions[0].dueDate).toMatch(/^2026-12-15/)
    const seguimiento = await enviar("admission")
    await gestionar(seguimiento.id, { status: "FOLLOW_UP" }, 1)
    expect((await accion(seguimiento.id, 2, { action: "Otra" })).body.status).toBe("FOLLOW_UP")
  })

  test("TCN-PE-BUZ-RRH-034 — la acción exige texto; el plazo debe ser una fecha real", async () => {
    const receipt = await enviar("admission")
    expect((await accion(receipt.id, 1, { action: "   " })).status, "acción en blanco").toBe(400)
    expect((await accion(receipt.id, 1, { action: "x", dueDate: "2026-02-30" })).status, "30 de febrero").toBe(400)
    expect((await accion(receipt.id, 1, { action: "x", dueDate: "15/12/2026" })).status, "formato").toBe(400)
  })

  test("TCN-PE-BUZ-RRH-035 — implementar exige evidencia; resultado sin implementar se rechaza; retirar limpia evidencia y resultado (CA3)", async () => {
    const receipt = await enviar("admission")
    const actionId = (await accion(receipt.id, 1, { action: "Capacitar" })).body.actions[0].id
    expect((await seguir(receipt.id, actionId, 2, { implemented: true })).status, "sin evidencia").toBe(400)
    expect((await seguir(receipt.id, actionId, 2, { resultScore: 3 })).status, "resultado sin implementar").toBe(400)
    const done = await seguir(receipt.id, actionId, 2, { implemented: true, implementationEvidence: "Acta 12", resultScore: 3 })
    expect(done.status).toBe(200)
    expect(done.body.actions[0]).toMatchObject({ implementationEvidence: "Acta 12", resultScore: 3 })
    expect(done.body.actions[0].implementedAt).not.toBeNull()
    const undone = await seguir(receipt.id, actionId, 3, { implemented: false })
    expect(undone.body.actions[0]).toMatchObject({ implementedAt: null, implementationEvidence: null, resultScore: null })
  })

  test("TCN-PE-BUZ-RRH-036 — no se puede seguir una acción desde otra sugerencia", async () => {
    const a = await enviar("admission")
    const b = await enviar("admission")
    const actionId = (await accion(a.id, 1, { action: "Propia de A" })).body.actions[0].id
    expect((await seguir(b.id, actionId, 1, { implemented: true, implementationEvidence: "x" })).status).toBe(404)
  })
})
