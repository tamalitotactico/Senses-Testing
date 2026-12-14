import { test, expect, type Page } from "@playwright/test"
import { sql } from "./db"
import { userIdByEmail } from "./data"

/**
 * Utilidades de la búsqueda de errores (catálogo docs/defectos/Catalogo_Defectos_Admin_Admision.md).
 *
 * Convención: cada prueba REPRODUCE un defecto. Afirma el comportamiento ESPERADO y se marca con
 * test.fail(): mientras el defecto exista, la afirmación falla y la prueba queda "esperada".
 * Cuando el equipo lo corrige, Playwright avisa "expected to fail, but passed" -> se verifica el
 * arreglo y se quita reproduce() para que quede como prueba de regresión.
 *
 * La afirmación que demuestra el defecto lleva el ID en su mensaje (defecto(id, ...)): así
 * scripts/hallazgos.mjs distingue "defecto reproducido" de "falló una precondición".
 */
export function reproduce(id: string, resumen: string) {
  test.info().annotations.push({ type: "defecto", description: id })
  test.fail(true, `${id}: ${resumen}`)
}

/** Mensaje de la afirmación que demuestra el defecto (debe contener el ID). */
export const defecto = (id: string, observado: string) => `${id} — ${observado}`

/**
 * Defecto del tipo "la API ACEPTA datos inválidos": lo esperado es 400.
 * Solo un 2xx demuestra el defecto. Cualquier otro rechazo (409 por conflicto con datos previos,
 * 403, 404…) es una precondición rota y se informa SIN el ID, para que no cuente como reproducido.
 */
export function expectRejected(id: string, status: number, observado: string) {
  if (status !== 400 && (status < 200 || status >= 300)) {
    throw new Error(`Precondición: respondió ${status}, ni el rechazo esperado (400) ni la aceptación del defecto. Revisar datos de prueba.`)
  }
  expect(status, defecto(id, observado)).toBe(400)
}

/** Oculta el botón flotante de React Query Devtools (en dev tapa botones como "Editar" y ensucia la evidencia). */
export const hideDevtools = (page: Page) =>
  page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style")
      style.textContent = ".tsqd-parent-container, .tsqd-open-btn-container { display: none !important; }"
      document.head.appendChild(style)
    })
  })

/** Fecha ISO a `days` días de hoy, a la hora UTC indicada. */
export function isoDays(days: number, hourUtc: number, minute = 0) {
  const date = new Date()
  date.setUTCDate(date.getUTCDate() + days)
  date.setUTCHours(hourUtc, minute, 0, 0)
  return date.toISOString()
}

export const psychologistId = () => userIdByEmail("psychologist@gmail.com")
export const cashierId = () => userIdByEmail("cashier@gmail.com")

export async function activeOfficeId(): Promise<string> {
  const [row] = await sql<{ id: string }>(`SELECT id FROM "Office" WHERE "isActive" = true AND trim(name) <> '' ORDER BY name LIMIT 1`)
  return row.id
}

/**
 * Egreso VARIABLE registrado por Admisión y APROBADO por Caja (el flujo real).
 * `at` fija la fecha del egreso (expenseDate y createdAt) para pruebas de zona horaria.
 */
export async function approvedExpense(amount: number, at?: string): Promise<{ id: string; amount: number }> {
  const { apiAs } = await import("./api")
  const admission = await apiAs("admission")
  const created = await admission.post("/api/v1/accounting-expenses", {
    data: { type: "VARIABLE", concept: `QA hallazgo ${Date.now()}`, amount, purpose: "OTHER", receiptType: "TICKET", paymentMethod: "CASH" },
  })
  if (created.status() !== 201) throw new Error(`No se pudo registrar el egreso: ${created.status()} ${await created.text()}`)
  const { id } = await created.json()
  if (at) await sql(`UPDATE "AccountingExpense" SET "expenseDate" = $2, "createdAt" = $2 WHERE id = $1`, [id, at])
  const cashier = await apiAs("cashier")
  const approved = await cashier.patch(`/api/v1/accounting-expenses/${id}/status`, { data: { status: "APPROVED" } })
  if (!approved.ok()) throw new Error(`No se pudo aprobar el egreso: ${approved.status()} ${await approved.text()}`)
  return { id, amount }
}

/** "S/ 1,234.56" o "S/ -10.00" -> número. */
export const money = (text: string | null) => Number((text ?? "").replace(/[^\d.-]/g, ""))

/**
 * Bloque de 1 hora a partir de `minDays` días de hoy, en un día en que el psicólogo Y el consultorio
 * no tienen NINGUNA cita (±1 día). Evita que una cita de una corrida anterior, incluso una con fechas
 * invertidas creada por los propios defectos, convierta la prueba en un 409 de conflicto.
 */
export async function freeSlot(psychologist: string, office: string, minDays = 120, spanDays = 900) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const days = minDays + Math.floor(Math.random() * spanDays)
    const hour = 13 + Math.floor(Math.random() * 8) // 08:00-15:00 hora de Lima
    const start = isoDays(days, hour)
    const end = isoDays(days, hour + 1)
    const [busy] = await sql(
      `SELECT 1 FROM "Appointment" WHERE ("userId" = $1 OR "officeId" = $2)
         AND (LEAST("startDate", "endDate") < $4::timestamp + interval '1 day')
         AND (GREATEST("startDate", "endDate") > $3::timestamp - interval '1 day') LIMIT 1`,
      [psychologist, office, start, end]
    )
    const [onLeave] = await sql(
      `SELECT 1 FROM "EmployeeLeave" WHERE "userId" = $1 AND "isActive" = true
         AND LEAST("startDate", "endDate") < $3::timestamp + interval '1 day'
         AND GREATEST("startDate", "endDate") > $2::timestamp - interval '1 day' LIMIT 1`,
      [psychologist, start, end]
    )
    if (!busy && !onLeave) return { start, end, days, hour }
  }
  throw new Error("No se encontró un bloque libre para la cita")
}
