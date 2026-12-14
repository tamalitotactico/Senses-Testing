import fs from "node:fs"
import path from "node:path"
import { test, expect } from "@playwright/test"
import ExcelJS from "exceljs"
import { TESTING } from "../../../paths"
import { apiAs } from "../../support/api"
import { BUZON, buzon, enviar, fecharRecepcion, formulario, gestionar, token } from "../../support/buzon"

/**
 * Catálogo de Pruebas — HU-0024 · Módulos H (reporte mensual de RR. HH.) e I (robustez y
 * seguridad del endpoint). Backend real. El reporte se aísla con `q` = token de la prueba.
 * Los archivos generados quedan en reports/downloads/HU-0024/.
 */
const DOWNLOADS = path.join(TESTING, "reports", "downloads", "HU-0024")
const reporte = (params: Record<string, string>) => buzon("hr", "get", "/report", { params })
const accion = (id: string, expectedVersion: number, action: string) =>
  buzon("hr", "post", `/${id}/actions`, { data: { expectedVersion, action } })
const seguir = (id: string, actionId: string, expectedVersion: number, data: Record<string, unknown>) =>
  buzon("hr", "patch", `/${id}/actions/${actionId}`, { data: { expectedVersion, ...data } })

test.describe("HU-0024 — Reporte mensual (H)", () => {
  test("TCN-PE-BUZ-RRH-037 — métricas de una cohorte controlada: recibidos, atendidos, cerrados, alta/crítica y acciones (CA5)", async () => {
    const tag = token()
    const nuevo = await enviar("admission", { message: `R1 ${tag}` })
    const analisis = await enviar("admission", { message: `R2 ${tag}` })
    const cerrado = await enviar("cashier", { message: `R3 ${tag}` })
    const conAcciones = await enviar("psychologist", { message: `R4 ${tag}` })
    await gestionar(analisis.id, { status: "IN_ANALYSIS", priority: "HIGH" }, 1)
    await gestionar(cerrado.id, { priority: "CRITICAL" }, 1)
    await gestionar(cerrado.id, { status: "CLOSED", resultScore: 3, closureReason: "RESOLVED" }, 2)
    const a1 = (await accion(conAcciones.id, 1, "Acción 1")).body.actions[0].id
    await accion(conAcciones.id, 2, "Acción 2")
    const plan = await accion(conAcciones.id, 3, "Acción 3")
    const [, a2] = plan.body.actions.map((a: { id: string }) => a.id)
    await seguir(conAcciones.id, a1, 4, { implemented: true, implementationEvidence: "Acta", resultScore: 3 })
    await seguir(conAcciones.id, a2, 5, { implemented: true, implementationEvidence: "Acta", resultScore: 1 })
    expect(nuevo.id).toBeTruthy()

    const r = await reporte({ q: tag })
    expect(r.status).toBe(200)
    expect(r.body.appliedFilters.textSearchApplied).toBe(true)
    expect(r.body.metrics).toMatchObject({
      receivedCount: 4, attendedCount: 3, attendedPercentage: 75, closedCount: 1, closedPercentage: 25, openCount: 3,
      highOrCriticalCount: 2, registeredActionCount: 3, implementedActionCount: 2, evaluatedActionCount: 2,
      significantImprovementActionCount: 1, significantImprovementActionPercentage: 50,
      implementedUnevaluatedActionCount: 0, unrecordedImplementationActionCount: 1, unassignedResponsibleCount: 3,
    })
  })

  test("TCN-PE-BUZ-RRH-038 — tiempos promedio de respuesta y de cierre en días (CA5)", async () => {
    const tag = token()
    const receipt = await enviar("admission", { message: `Tiempos ${tag}` })
    await fecharRecepcion(receipt.id, new Date(Date.now() - 2 * 86_400_000).toISOString())
    await gestionar(receipt.id, { status: "IN_ANALYSIS" }, 1)
    await gestionar(receipt.id, { status: "CLOSED", resultScore: 2, closureReason: "PARTIALLY_RESOLVED" }, 2)
    const { metrics, dataQuality } = (await reporte({ q: tag })).body
    expect(metrics.averageResponseDays).toBeCloseTo(2, 1)
    expect(metrics.averageClosureDays).toBeCloseTo(2, 1)
    expect(dataQuality).toMatchObject({ responseTimeSampleCount: 1, closureTimeSampleCount: 1 })
  })

  test("TCN-PE-BUZ-RRH-039 — el mes se calcula en hora de Lima: lo recibido el 31/10 a las 23:30 es de octubre (valor límite)", async () => {
    const tag = token()
    const receipt = await enviar("admission", { message: `Borde ${tag}` })
    await fecharRecepcion(receipt.id, "2026-10-31T23:30:00-05:00")
    expect((await reporte({ q: tag, month: "2026-10" })).body.metrics.receivedCount, "octubre").toBe(1)
    expect((await reporte({ q: tag, month: "2026-11" })).body.metrics.receivedCount, "noviembre").toBe(0)
    const oct = (await reporte({ q: tag, month: "2026-10" })).body
    expect(oct.monthlyTrend.map((m: { month: string }) => m.month)).toEqual(["2026-10"])
  })

  test("TCN-PE-BUZ-RRH-040 — el reporte es agregado: sin mensajes, nombres, celulares ni responsables (JSON y Excel) (CA5)", async () => {
    const tag = token()
    const receipt = await enviar("cashier", { message: `Texto confidencial ${tag}`, contactConsent: true, contactName: `Persona ${tag}`, contactPhone: "987123456" })
    await gestionar(receipt.id, { responsible: `Responsable ${tag}` }, 1)
    const json = await reporte({ q: tag })
    expect(json.body.metrics.receivedCount).toBe(1)
    const api = await apiAs("hr")
    const xlsx = await api.get(`${BUZON}/report`, { params: { q: tag, format: "xlsx" } })
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await xlsx.body())
    const cells: string[] = []
    workbook.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => cells.push(String(cell.value)))))
    for (const [name, text] of [["json", json.text], ["xlsx", cells.join("|")]] as const) {
      expect(text, `${name}: token del mensaje`).not.toContain(tag)
      expect(text, `${name}: celular`).not.toContain("987123456")
    }
  })

  test("TCN-PE-BUZ-RRH-041 — exportación PDF y Excel con nombre buzon-sugerencias-<mes> (CA5)", async () => {
    fs.mkdirSync(DOWNLOADS, { recursive: true })
    const api = await apiAs("hr")
    for (const format of ["pdf", "xlsx"] as const) {
      const response = await api.get(`${BUZON}/report`, { params: { month: "2026-10", format } })
      expect(response.status(), format).toBe(200)
      expect(response.headers()["content-disposition"]).toBe(`attachment; filename="buzon-sugerencias-2026-10.${format}"`)
      expect(response.headers()["content-type"]).toContain(format === "pdf" ? "application/pdf" : "spreadsheetml")
      const body = await response.body()
      fs.writeFileSync(path.join(DOWNLOADS, `buzon-sugerencias-2026-10.${format}`), body)
      if (format === "pdf") expect(body.subarray(0, 5).toString()).toBe("%PDF-")
      else await new ExcelJS.Workbook().xlsx.load(body)
    }
  })

  test("TCN-PE-BUZ-RRH-042 — parámetros inválidos del reporte: mes, mes + rango, paginación y formato", async () => {
    for (const params of [{ month: "2026-13" }, { month: "2026-1" }, { month: "2026-10", dateFrom: "2026-10-01T00:00:00-05:00" }, { page: "1" }, { take: "10" }, { format: "csv" }]) {
      expect((await reporte(params)).status, JSON.stringify(params)).toBe(400)
    }
  })

  test("TCN-PE-BUZ-RRH-043 — las distribuciones suman lo recibido y sus porcentajes cuadran", async () => {
    const tag = token()
    await enviar("admission", { message: `D1 ${tag}`, recordType: "OBSERVATION", area: "ADMISSION" })
    await enviar("admission", { message: `D2 ${tag}`, recordType: "OBSERVATION", area: "INFRASTRUCTURE" })
    await enviar("hr", { message: `D3 ${tag}`, recordType: "RECOGNITION", area: "ADMISSION", perceivedImportance: null })
    const { metrics, distributions } = (await reporte({ q: tag })).body
    for (const key of ["byRecordType", "byArea", "byPriority", "byStatus", "byChannel"]) {
      const groups = distributions[key] as { count: number; percentage: number | null }[]
      expect(groups.reduce((s, g) => s + g.count, 0), key).toBe(metrics.receivedCount)
      expect(groups.reduce((s, g) => s + (g.percentage ?? 0), 0), key).toBeCloseTo(100, 0)
    }
    expect(distributions.byRecordType.find((g: { value: string }) => g.value === "OBSERVATION")).toMatchObject({ count: 2, percentage: 66.67 })
    expect(distributions.byChannel.find((g: { value: string }) => g.value === "PHYSICAL_FORM").count).toBe(1)
    expect(metrics.recurrenceUnassessedCount, "observaciones sin evaluar recurrencia").toBe(2)
  })
})

test.describe("HU-0024 — Robustez y seguridad del endpoint (I)", () => {
  test("TCN-PE-BUZ-RRH-044 — Content-Type no JSON 415, JSON malformado 400 legible, cuerpo mayor a 64 KB 413", async () => {
    const api = await apiAs("admission")
    const plain = await api.post(BUZON, { data: "hola", headers: { "content-type": "text/plain" } })
    expect(plain.status(), "text/plain").toBe(415)
    const broken = await api.post(BUZON, { data: '{"message": ', headers: { "content-type": "application/json" } })
    expect(broken.status(), "JSON roto").toBe(400)
    expect((await broken.json()).message).toMatch(/JSON inválido/)
    const big = await api.post(BUZON, { data: JSON.stringify({ ...formulario(), message: "x".repeat(70_000) }), headers: { "content-type": "application/json" } })
    expect(big.status(), "70 KB").toBe(413)
  })

  test("TCN-PE-BUZ-RRH-045 — los errores del buzón no exponen stack, Prisma ni el contenido enviado", async () => {
    const tag = token()
    for (const r of [
      await buzon("admission", "post", "", { data: formulario({ message: `Sensible ${tag}`, contactPhone: "999" }) }),
      await buzon("hr", "get", "/no-es-uuid"),
      await buzon("hr", "patch", "/00000000-0000-4000-8000-000000000000", { data: { expectedVersion: 1, priority: "LOW" } }),
    ]) {
      expect(r.status).toBeGreaterThanOrEqual(400)
      expect(r.text).not.toMatch(/"stack"|prisma|\.ts:\d+/i)
      expect(r.text).not.toContain(tag)
    }
  })

  test("TCN-PE-BUZ-RRH-046 — las respuestas del buzón no se guardan en caché (Cache-Control: no-store)", async () => {
    const receipt = await enviar("admission")
    for (const r of [await buzon("hr", "get", `/${receipt.id}`), await buzon("hr", "get", ""), await buzon("admission", "get", "/catalogs")]) {
      expect(r.headers["cache-control"]).toBe("no-store")
    }
  })
})
