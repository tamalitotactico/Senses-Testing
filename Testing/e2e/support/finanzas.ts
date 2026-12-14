import { randomInt } from "node:crypto"
import type { APIRequestContext, APIResponse } from "@playwright/test"
import { apiAs, bodyOf } from "./api"
import { sql } from "./db"
import { basePatientPayload, uniqueDni, userIdByEmail } from "./data"
import { purgar, purgarPacientes } from "./limpieza"
import type { RoleKey } from "../fixtures/users"

/**
 * Datos financieros REALES para HU-0007/0009/0011/0012/0015/0020/0021: cada cobro sigue el flujo de
 * la app (paciente → cita con servicio e importe → ingreso de Caja), y cada egreso se registra y
 * se aprueba por la API. Todo lleva el prefijo QA-E2E-FIN y se borra con `limpiarFinanzas()`.
 */
export const PREFIJO_FIN = "QA-E2E-FIN"
export type Pago = "CASH" | "YAPE" | "PLIN" | "CARD" | "BANK_TRANSFER"
export type TipoEgreso = "FIXED" | "VARIABLE" | "ASSET"

const creados = { pacientes: [] as string[], citas: [] as string[], ingresos: [] as string[], egresos: [] as string[], usuarios: [] as string[], cierres: [] as string[] }

async function llamar(role: RoleKey, method: "get" | "post" | "put" | "patch", path: string, options?: Record<string, unknown>) {
  const ctx: APIRequestContext = await apiAs(role)
  try {
    const response: APIResponse = await ctx[method](path, options as never)
    return { status: response.status(), body: await bodyOf(response), headers: response.headers() }
  } finally {
    await ctx.dispose()
  }
}

const exigir = (r: { status: number; body: unknown }, ok: number[], que: string) => {
  if (!ok.includes(r.status)) throw new Error(`${que}: ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`)
  return r
}

/** Día de Lima "YYYY-MM-DD" → instante ISO de una hora de Lima ("HH:MM"). */
export const enLima = (dia: string, hora = "10:00") => new Date(`${dia}T${hora}:00-05:00`).toISOString()

/** Inicio del día de Lima (00:00) en ISO con offset, como lo pide el backend. */
export const inicioLima = (dia: string) => `${dia}T00:00:00-05:00`
export const sumarDias = (dia: string, n: number) => {
  const d = new Date(`${dia}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * `n` días consecutivos del pasado SIN ningún ingreso ni egreso (de nadie), para que los totales
 * del período sean exactamente los que siembra la prueba. Evita meses cerrados.
 */
export async function diasLibres(n = 1, desdeDiasAtras = 200, hastaDiasAtras = 1400): Promise<string[]> {
  for (let intento = 0; intento < 80; intento++) {
    const atras = randomInt(desdeDiasAtras, hastaDiasAtras)
    const inicio = new Date(Date.now() - atras * 86400000).toISOString().slice(0, 10)
    const fin = sumarDias(inicio, n)
    const [ocupado] = await sql(
      `SELECT 1 FROM "AccountingIncome" WHERE "paidAt" >= $1 AND "paidAt" < $2
       UNION ALL SELECT 1 FROM "AccountingExpense" WHERE "expenseDate" >= $1 AND "expenseDate" < $2
       UNION ALL SELECT 1 FROM "AccountingMonthlyClose" WHERE (year * 100 + month) BETWEEN $3 AND $4
       LIMIT 1`,
      [new Date(`${inicio}T00:00:00-05:00`), new Date(`${fin}T00:00:00-05:00`), Number(inicio.slice(0, 7).replace("-", "")), Number(fin.slice(0, 7).replace("-", ""))]
    )
    if (!ocupado) return Array.from({ length: n }, (_, i) => sumarDias(inicio, i))
  }
  throw new Error("No se encontraron días libres de movimientos financieros")
}

/** Último día de un mes del pasado (2018-2023) sin movimientos ese día ni el siguiente, ni cierre en ambos meses. */
export async function finDeMesLibre(): Promise<string> {
  for (let intento = 0; intento < 120; intento++) {
    const y = 2018 + randomInt(0, 6)
    const m = randomInt(1, 13)
    const primero = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`
    const fin = sumarDias(primero, -1)
    const [ocupado] = await sql(
      `SELECT 1 FROM "AccountingIncome" WHERE "paidAt" >= $1 AND "paidAt" < $2
       UNION ALL SELECT 1 FROM "AccountingExpense" WHERE "expenseDate" >= $1 AND "expenseDate" < $2
       UNION ALL SELECT 1 FROM "AccountingMonthlyClose" WHERE (year * 100 + month) IN ($3, $4) LIMIT 1`,
      [new Date(`${fin}T00:00:00-05:00`), new Date(`${sumarDias(primero, 1)}T00:00:00-05:00`), Number(fin.slice(0, 7).replace("-", "")), Number(primero.slice(0, 7).replace("-", ""))]
    )
    if (!ocupado) return fin
  }
  throw new Error("No se encontró un fin de mes libre de movimientos financieros")
}

/** Mes completo del pasado sin ingresos, egresos ni cierre: { year, month, dia(n) }. */
export async function mesLibre() {
  for (let intento = 0; intento < 80; intento++) {
    const year = 2019 + randomInt(0, 4)
    const month = randomInt(1, 13)
    const desde = new Date(`${year}-${String(month).padStart(2, "0")}-01T00:00:00-05:00`)
    const hasta = new Date(month === 12 ? `${year + 1}-01-01T00:00:00-05:00` : `${year}-${String(month + 1).padStart(2, "0")}-01T00:00:00-05:00`)
    const [ocupado] = await sql(
      `SELECT 1 FROM "AccountingIncome" WHERE "paidAt" >= $1 AND "paidAt" < $2
       UNION ALL SELECT 1 FROM "AccountingExpense" WHERE "expenseDate" >= $1 AND "expenseDate" < $2
       UNION ALL SELECT 1 FROM "AccountingMonthlyClose" WHERE year = $3 AND month = $4 LIMIT 1`,
      [desde, hasta, year, month]
    )
    if (!ocupado) {
      const mm = String(month).padStart(2, "0")
      return { year, month, desde: desde.toISOString(), hasta: hasta.toISOString(), dia: (d: number) => `${year}-${mm}-${String(d).padStart(2, "0")}` }
    }
  }
  throw new Error("No se encontró un mes libre")
}

/** Paciente de prueba creado por Admisión (API real). */
export async function pacienteFin(): Promise<{ id: string; dni: string; nombre: string }> {
  const dni = await uniqueDni("8")
  const r = await llamar("admission", "post", "/api/v1/patients", {
    data: { ...(await basePatientPayload(dni)), firstName: PREFIJO_FIN, lastName: `Paciente ${dni}` },
  })
  exigir(r, [200, 201], "Crear paciente")
  const [p] = await sql<{ id: string }>(`SELECT id FROM "Patient" WHERE dni = $1`, [dni])
  creados.pacientes.push(p.id)
  return { id: p.id, dni, nombre: `${PREFIJO_FIN} Paciente ${dni}` }
}

let servicioId: string | undefined
async function servicio(): Promise<string> {
  if (servicioId) return servicioId
  const r = exigir(await llamar("cashier", "get", "/api/v1/accounting/services"), [200], "Listar servicios")
  const list = (Array.isArray(r.body) ? r.body : (r.body as { data: { id: string }[] }).data) as { id: string; isActive?: boolean }[]
  servicioId = list.find((s) => s.isActive !== false)!.id
  return servicioId
}

/**
 * Cita del paciente (insertada en el pasado, sin choques) con el servicio y el importe que configura
 * Caja por la API: así queda lista para cobrarse como en la app.
 */
export async function citaFacturable(pacienteId: string, monto: number, opciones: { psicologo?: string; inicio?: string; tipo?: "PARTICULAR" | "SOCIAL" } = {}) {
  const psicologo = opciones.psicologo ?? (await userIdByEmail("psychologist@gmail.com"))
  const [oficina] = await sql<{ id: string }>(`SELECT id FROM "Office" ORDER BY "createdAt" LIMIT 1`)
  const inicio = opciones.inicio ? new Date(opciones.inicio) : new Date(Date.now() - randomInt(400, 1400) * 86400000)
  const [cita] = await sql<{ id: string }>(
    `INSERT INTO "Appointment" (id, "startDate", "endDate", reason, status, "officeId", "userId", "patientId", type, "createdAt", "updatedAt")
     VALUES (gen_random_uuid()::text, $1, $2, $3, 'DONE', $4, $5, $6, $7, now(), now()) RETURNING id`,
    [inicio, new Date(inicio.getTime() + 3600000), `${PREFIJO_FIN} consulta`, oficina.id, psicologo, pacienteId, opciones.tipo ?? "PARTICULAR"]
  )
  creados.citas.push(cita.id)
  exigir(
    await llamar("cashier", "put", `/api/v1/accounting/appointments/${cita.id}/billing`, { data: { serviceId: await servicio(), agreedAmount: monto } }),
    [200, 201],
    "Configurar facturación de la cita"
  )
  return cita.id
}

export interface Cobro {
  id: string
  pacienteId: string
  citaId: string
  asignacionId: string
  monto: number
  respuesta: unknown
}

/** Cobro completo (Caja). `paidAt` en ISO; por defecto, ahora. */
export async function cobro(monto: number, opciones: { pago?: Pago; paidAt?: string; paciente?: { id: string; dni: string }; psicologo?: string; como?: RoleKey } = {}): Promise<Cobro> {
  const paciente = opciones.paciente ?? (await pacienteFin())
  const citaId = await citaFacturable(paciente.id, monto, { psicologo: opciones.psicologo })
  const r = exigir(
    await llamar(opciones.como ?? "cashier", "post", "/api/v1/accounting/incomes", {
      data: {
        patientId: paciente.id,
        totalAmount: monto,
        paymentMethod: opciones.pago ?? "CASH",
        ...(opciones.paidAt ? { paidAt: opciones.paidAt } : {}),
        clientName: `${PREFIJO_FIN} Cliente`,
        clientDocument: paciente.dni,
        clientPhone: "987654321",
        allocations: [{ appointmentId: citaId, amount: monto }],
      },
    }),
    [200, 201],
    "Registrar el cobro"
  )
  const body = r.body as { id?: string; data?: { id: string }; income?: { id: string } }
  const id = body.id ?? body.data?.id ?? body.income?.id
  if (!id) throw new Error(`El cobro no devolvió id: ${JSON.stringify(r.body).slice(0, 300)}`)
  creados.ingresos.push(id)
  const [asignacion] = await sql<{ id: string }>(`SELECT id FROM "AccountingIncomeAllocation" WHERE "incomeId" = $1`, [id])
  return { id, pacienteId: paciente.id, citaId, asignacionId: asignacion.id, monto, respuesta: r.body }
}

/** Solicitud de cambio (Caja) y revisión aprobada (Gerencia): anulación o devolución. */
export async function cambioAprobado(
  ingresoId: string,
  tipo: "CANCELLATION" | "REFUND" | "CORRECTION",
  extra: { allocationId?: string; requestedAmount?: number } = {},
  reemplazo?: Record<string, unknown>,
  aprobar = true
) {
  const solicitud = exigir(
    await llamar("cashier", "post", `/api/v1/accounting/incomes/${ingresoId}/change-requests`, {
      data: { type: tipo, reason: `${PREFIJO_FIN} ${tipo.toLowerCase()} de prueba`, ...extra },
    }),
    [200, 201],
    `Solicitar ${tipo}`
  )
  const body = solicitud.body as { id?: string; data?: { id: string } }
  const solicitudId = body.id ?? body.data?.id
  if (!aprobar) return solicitud
  return exigir(
    await llamar("admin", "put", `/api/v1/accounting/income-change-requests/${solicitudId}/review`, {
      data: { status: "APPROVED", ...(reemplazo ? { replacement: reemplazo } : {}) },
    }),
    [200, 201],
    `Aprobar ${tipo}`
  )
}

export interface Egreso {
  id: string
  monto: number
  tipo: TipoEgreso
}

/** Egreso registrado (por defecto, Admisión) y, si `aprobar`, aprobado por Caja (único rol que aprueba). `fecha` (ISO) fija expenseDate y createdAt. */
export async function egreso(monto: number, opciones: { tipo?: TipoEgreso; pago?: Pago; fecha?: string; aprobar?: boolean; registra?: RoleKey; aprueba?: RoleKey } = {}): Promise<Egreso> {
  const tipo = opciones.tipo ?? "VARIABLE"
  const r = exigir(
    await llamar(opciones.registra ?? "admission", "post", "/api/v1/accounting-expenses", {
      data: { type: tipo, concept: `${PREFIJO_FIN} egreso ${tipo}`, amount: monto, purpose: "OTHER", receiptType: "TICKET", paymentMethod: opciones.pago ?? "CASH" },
    }),
    [200, 201],
    "Registrar egreso"
  )
  const body = r.body as { id?: string; data?: { id: string } }
  const id = (body.id ?? body.data?.id)!
  creados.egresos.push(id)
  if (opciones.fecha) await sql(`UPDATE "AccountingExpense" SET "expenseDate" = $2, "createdAt" = $2 WHERE id = $1`, [id, new Date(opciones.fecha)])
  if (opciones.aprobar !== false) {
    exigir(
      await llamar(opciones.aprueba ?? "cashier", "patch", `/api/v1/accounting-expenses/${id}/status`, { data: { status: "APPROVED" } }),
      [200, 201],
      "Aprobar egreso"
    )
  }
  return { id, monto, tipo }
}

/** Psicólogo de prueba (activo, rol PSYCHOLOGIST). Con `tasa`, Gerencia le configura esa comisión desde `desde`. */
export async function psicologoQA(tasa?: number, desde = "2015-01-01T05:00:00.000Z") {
  const dni = "5" + String(randomInt(0, 10_000_000)).padStart(7, "0")
  const [u] = await sql<{ id: string }>(
    `INSERT INTO "User" (id, "firstName", "lastName", dni, email, password, "isActive", "isEmailVerified", "createdAt", "updatedAt")
     SELECT gen_random_uuid()::text, $1, $2, $3, $4, password, true, true, now(), now() FROM "User" WHERE email = 'admin@gmail.com' RETURNING id`,
    [PREFIJO_FIN, `Psicologo ${dni}`, dni, `qa.e2e.fin.${dni}@qa.test`]
  )
  await sql(`INSERT INTO "UserRole" ("userId", "roleId") SELECT $1, id FROM "Role" WHERE name = 'PSYCHOLOGIST'`, [u.id])
  creados.usuarios.push(u.id)
  if (tasa !== undefined) {
    exigir(await llamar("admin", "post", "/api/v1/accounting/commissions/rates", { data: { psychologistId: u.id, percentage: tasa, validFrom: desde } }), [200, 201], "Configurar tasa")
  }
  return { id: u.id, nombre: `${PREFIJO_FIN} Psicologo ${dni}` }
}

/** Cierre mensual generado y (si `aprobar`) aprobado por Gerencia: deja las comisiones listas para pago. */
export async function cierreMensual(year: number, month: number, aprobar = true) {
  const r = await llamar("admin", "post", "/api/v1/accounting/monthly-closes", { data: { year, month } })
  exigir(r, [200, 201], "Generar cierre mensual")
  const body = r.body as { id?: string; data?: { id: string } }
  const id = (body.id ?? body.data?.id)!
  creados.cierres.push(id)
  if (aprobar) exigir(await llamar("admin", "post", `/api/v1/accounting/monthly-closes/${id}/approve`), [200, 201], "Aprobar cierre")
  return id
}

/** Fija la fecha de pago de un ingreso ya creado (para sembrar días del pasado exactos). */
export const fecharIngreso = (id: string, iso: string) => sql(`UPDATE "AccountingIncome" SET "paidAt" = $2 WHERE id = $1`, [id, new Date(iso)])

/** Balance de Gerencia en [desde, hasta) (días de Lima). */
export async function balance(desde: string | undefined, hastaExclusivo: string, role: RoleKey = "admin") {
  const params: Record<string, string> = { to: inicioLima(hastaExclusivo) }
  if (desde) params.from = inicioLima(desde)
  return llamar(role, "get", "/api/v1/accounting/balance", { params })
}

export const num = (v: unknown) => Number(v)

/** Borra todo lo creado en este archivo de pruebas (y cualquier resto con el prefijo). */
export async function limpiarFinanzas() {
  const ingresos = [
    ...creados.ingresos,
    ...(await sql<{ id: string }>(`SELECT id FROM "AccountingIncome" WHERE "clientName" LIKE '${PREFIJO_FIN}%'`)).map((r) => r.id),
  ]
  const egresos = [
    ...creados.egresos,
    ...(await sql<{ id: string }>(`SELECT id FROM "AccountingExpense" WHERE concept LIKE '${PREFIJO_FIN}%'`)).map((r) => r.id),
  ]
  const citas = [...creados.citas, ...(await sql<{ id: string }>(`SELECT id FROM "Appointment" WHERE reason LIKE '${PREFIJO_FIN}%'`)).map((r) => r.id)]
  const pacientes = [...creados.pacientes, ...(await sql<{ id: string }>(`SELECT id FROM "Patient" WHERE "firstName" = '${PREFIJO_FIN}'`)).map((r) => r.id)]
  const entidades = [...ingresos, ...egresos, ...citas]
  if (entidades.length) await sql(`DELETE FROM "AccountingAuditLog" WHERE "entityId" = ANY($1::text[])`, [entidades])
  // Las solicitudes de cambio (ReceiptChangeRequest) se auditan con su propio entityId: se reconocen por el motivo QA.
  await sql(`DELETE FROM "AccountingAuditLog" WHERE reason LIKE '${PREFIJO_FIN}%'`)
  const cierres = [...creados.cierres]
  if (cierres.length) {
    await sql(`DELETE FROM "AccountingAuditLog" WHERE "entityId" = ANY($1::text[]) OR "entityId" IN (SELECT id FROM "PsychologistCommission" WHERE "monthlyCloseId" = ANY($1::text[]))`, [cierres])
    await sql(`UPDATE "AccountingIncome" SET "monthlyCloseId" = NULL WHERE "monthlyCloseId" = ANY($1::text[])`, [cierres])
    await sql(`UPDATE "AccountingExpense" SET "monthlyCloseId" = NULL WHERE "monthlyCloseId" = ANY($1::text[])`, [cierres])
    await purgar("AccountingMonthlyClose", cierres)
  }
  await purgar("AccountingIncome", ingresos)
  await purgar("AccountingExpense", egresos)
  await purgar("Appointment", citas)
  await purgarPacientes(pacientes)
  const usuarios = [...creados.usuarios, ...(await sql<{ id: string }>(`SELECT id FROM "User" WHERE "firstName" = '${PREFIJO_FIN}'`)).map((r) => r.id)]
  if (usuarios.length) {
    await sql(`DELETE FROM "AccountingAuditLog" WHERE "entityId" IN (SELECT id FROM "PsychologistCommissionRate" WHERE "psychologistId" = ANY($1::text[]))`, [usuarios])
    await purgar("User", usuarios)
  }
  for (const k of Object.keys(creados) as (keyof typeof creados)[]) creados[k].length = 0
}
