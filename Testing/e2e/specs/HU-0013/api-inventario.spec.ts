import { randomInt } from "node:crypto"
import { test, expect } from "@playwright/test"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { jpeg } from "../../support/images"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0013 (Gestión de inventario de activos) · casos de API.
 * Desde la HU-0015 el operador de inventario es Caja y Registro (CASHIER); Gerencia solo consulta.
 * Ítems y categorías con prefijo QA-E2E-INV, borrados al terminar.
 */
const PREFIJO = "QA-E2E-INV"
const tok = Array.from({ length: 5 }, () => "bcdfghjklmnpqrstvwxz"[randomInt(20)]).join("")
const BASE = "/api/v1/inventory"
let categoriaId: string
let categoriaVaciaId: string

async function pedir(role: RoleKey | null, method: "get" | "post" | "put" | "delete", path: string, opciones: Record<string, unknown> = {}) {
  const api = await apiAs(role)
  const r = await api[method](path, opciones as never)
  const body = await r.json().catch(() => null)
  await api.dispose()
  return { status: r.status(), body }
}
const crear = (datos: Record<string, unknown>) => pedir("cashier", "post", `${BASE}/items`, { data: { categoryId: categoriaId, quantity: 1, ...datos, name: `${PREFIJO} ${datos.name ?? "Ítem"} ${tok}` } })
const idDe = (r: { body: { id?: string; data?: { id: string } } }) => (r.body?.id ?? r.body?.data?.id) as string
const listar = async (params: Record<string, string>, role: RoleKey = "admin") => {
  const r = await pedir(role, "get", `${BASE}/items`, { params })
  return { ...r, items: (r.body?.items ?? r.body?.data ?? []) as { id: string; name: string; categoryId: string }[] }
}

test.beforeAll(async () => {
  const cat = await pedir("cashier", "post", `${BASE}/categories`, { data: { name: `${PREFIJO} Muebles ${tok}` } })
  categoriaId = idDe(cat)
  const vacia = await pedir("cashier", "post", `${BASE}/categories`, { data: { name: `${PREFIJO} Vacía ${tok}` } })
  categoriaVaciaId = idDe(vacia)
  for (const n of ["Silla ergonómica", "Silla plegable", "Mesa"]) await crear({ name: n, brand: "QA" })
})
test.afterAll(async () => {
  await sql(`DELETE FROM "InventoryItemHistory" WHERE "inventoryItemId" IN (SELECT id FROM "InventoryItem" WHERE name LIKE '${PREFIJO}%')`)
  await sql(`DELETE FROM "InventoryItem" WHERE name LIKE '${PREFIJO}%'`)
  await sql(`DELETE FROM "InventoryCategory" WHERE name LIKE '${PREFIJO}%'`).catch(() => undefined)
})

test.describe("HU-0013 — Búsqueda, filtros y paginación", () => {
  test("CPF-HU13-INV-001 — búsqueda parcial encuentra por denominación (CA4)", async () => {
    const r = await listar({ search: `Sill` , categoryId: categoriaId })
    expect(r.items.map((i) => i.name).sort()).toEqual([`${PREFIJO} Silla ergonómica ${tok}`, `${PREFIJO} Silla plegable ${tok}`].sort())
  })

  test("CPF-HU13-INV-002 — búsqueda vacía devuelve los ítems activos paginados (CA3)", async () => {
    const r = await listar({ search: "" })
    expect(r.status).toBe(200)
    expect(r.items.length).toBeGreaterThan(0)
  })

  test("CPF-HU13-INV-003 — un intento de inyección SQL se trata como texto (CA4)", async () => {
    const r = await listar({ search: "'; DROP TABLE items;--" })
    expect(r.status).toBe(200)
    expect(r.items).toEqual([])
    expect((await listar({ categoryId: categoriaId })).items.length).toBe(3)
  })

  test("CPF-HU13-INV-004 — filtro por categoría devuelve solo esa categoría (CA4)", async () => {
    const r = await listar({ categoryId: categoriaId })
    expect(r.items).toHaveLength(3)
    expect(new Set(r.items.map((i) => i.categoryId))).toEqual(new Set([categoriaId]))
  })

  test("CPF-HU13-INV-007 — paginación: page=2 y limit=10 devuelve como máximo 10 con totales (CA3)", async () => {
    const r = await listar({ page: "2", limit: "10" })
    expect(r.status).toBe(200)
    expect(r.items.length).toBeLessThanOrEqual(10)
    expect(JSON.stringify(r.body)).toMatch(/total/i)
  })

  test("CPF-HU13-INV-008 — paginación inválida se rechaza o se normaliza sin error 500 (CA3)", async () => {
    const r = await listar({ page: "-1", limit: "abc" })
    expect([200, 400]).toContain(r.status)
  })
})

test.describe("HU-0013 — Alta del activo", () => {
  test("CPF-HU13-INV-019 — categoría inexistente: error controlado 400/404 (CA1)", async () => {
    const r = await pedir("cashier", "post", `${BASE}/items`, { data: { name: `${PREFIJO} X ${tok}`, categoryId: "00000000-0000-4000-8000-000000000000", quantity: 1 } })
    expect([400, 404], `respondió ${r.status}`).toContain(r.status)
  })

  test("CPF-HU13-INV-020 — datos completos: crea el ítem, calcula el total y registra el historial de alta (CA1, CA5)", async () => {
    const r = await crear({ name: "Escritorio", quantity: 3, unitPrice: 100 })
    expect(r.status).toBe(201)
    const id = idDe(r)
    const [fila] = await sql<{ totalPrice: string }>(`SELECT "totalPrice" FROM "InventoryItem" WHERE id = $1`, [id])
    expect(Number(fila.totalPrice)).toBe(300)
    const [h] = await sql<{ action: string }>(`SELECT action FROM "InventoryItemHistory" WHERE "inventoryItemId" = $1`, [id])
    expect(h?.action).toMatch(/CREAT/)
  })

  test("CPF-HU13-INV-022 / CPF-HU13-INV-023 — cantidad 0: el backend la acepta y el total es 0 (CA1)", async () => {
    const r = await crear({ name: "Cero", quantity: 0, unitPrice: 100 })
    expect(r.status).toBe(201)
    const [fila] = await sql<{ totalPrice: string }>(`SELECT "totalPrice" FROM "InventoryItem" WHERE id = $1`, [idDe(r)])
    expect(Number(fila.totalPrice)).toBe(0)
  })

  test("CPF-HU13-INV-024 — cantidad negativa se rechaza (CA1)", async () => {
    const r = await crear({ name: "Negativa", quantity: -1 })
    expect([400, 422]).toContain(r.status)
    expect(JSON.stringify(r.body)).toContain("La cantidad no puede ser negativa")
  })

  test("CPF-HU13-INV-026 — precio unitario con 3 decimales se guarda con 2 (CA1)", async () => {
    const r = await crear({ name: "Decimales", quantity: 1, unitPrice: 42.999 })
    expect([201, 400]).toContain(r.status)
    if (r.status === 201) {
      const [fila] = await sql<{ unitPrice: string }>(`SELECT "unitPrice" FROM "InventoryItem" WHERE id = $1`, [idDe(r)])
      expect(fila.unitPrice).toMatch(/^\d+\.\d{2}$/)
    }
  })

  test("CPF-HU13-INV-027 — la API acepta crear un activo directamente 'Dado de baja' (CA1)", async () => {
    const r = await crear({ name: "Baja directa", situation: "DECOMMISSIONED" })
    expect(r.status).toBe(201)
  })

  test("CPF-HU13-INV-028 — imagen válida: se procesa y devuelve una URL (CA1)", async () => {
    const r = await pedir("cashier", "post", `${BASE}/upload-image`, { multipart: { image: { name: "foto.jpg", mimeType: "image/jpeg", buffer: await jpeg({ width: 1600, height: 1200 }) } } })
    expect(r.status, JSON.stringify(r.body).slice(0, 200)).toBe(200)
    expect(r.body.url).toMatch(/^https?:\/\//)
  })

  test("CPF-HU13-INV-029 — imagen de más de 5 MB se rechaza (CA1)", async () => {
    const r = await pedir("cashier", "post", `${BASE}/upload-image`, { multipart: { image: { name: "grande.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 1) } } })
    expect([400, 413]).toContain(r.status)
  })

  test("CPF-HU13-INV-030 — un archivo que no es imagen se rechaza (CA1)", async () => {
    const r = await pedir("cashier", "post", `${BASE}/upload-image`, { multipart: { image: { name: "documento.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") } } })
    expect(r.status).toBe(400)
    expect(JSON.stringify(r.body)).toContain("El archivo debe ser una imagen")
  })

  test("CPF-HU13-INV-031 — sin sesión o sin rol de operador no se crean activos (CA1)", async () => {
    const datos = { data: { name: `${PREFIJO} Sin permiso ${tok}`, categoryId: categoriaId, quantity: 1 } }
    expect((await pedir(null, "post", `${BASE}/items`, datos)).status).toBe(401)
    expect((await pedir("psychologist", "post", `${BASE}/items`, datos)).status).toBe(403)
    expect((await pedir("admin", "post", `${BASE}/items`, datos)).status, "Gerencia solo consulta el inventario").toBe(403)
  })
})

test.describe("HU-0013 — Estado, baja e historial", () => {
  test("CPF-HU13-INV-032 — Operativo → Mantenimiento actualiza y registra el cambio en el historial (CA5)", async () => {
    const id = idDe(await crear({ name: "Estado", situation: "OPERATIVE" }))
    expect((await pedir("cashier", "put", `${BASE}/items/${id}`, { data: { situation: "MAINTENANCE" } })).status).toBe(200)
    const [h] = await sql<{ field: string; oldValue: string; newValue: string }>(`SELECT field, "oldValue", "newValue" FROM "InventoryItemHistory" WHERE "inventoryItemId" = $1 AND field = 'situation'`, [id])
    expect(h).toEqual({ field: "situation", oldValue: "OPERATIVE", newValue: "MAINTENANCE" })
  })

  test("CPF-HU13-INV-033 — un estado fuera del catálogo se rechaza (CA1)", async () => {
    const id = idDe(await crear({ name: "Enum" }))
    expect((await pedir("cashier", "put", `${BASE}/items/${id}`, { data: { situation: "ROTO" } })).status).toBe(400)
  })

  test("CPF-HU13-INV-034 — repetir el mismo estado no crea historial redundante (CA5)", async () => {
    const id = idDe(await crear({ name: "Mismo", situation: "OPERATIVE" }))
    await pedir("cashier", "put", `${BASE}/items/${id}`, { data: { situation: "OPERATIVE" } })
    const filas = await sql(`SELECT 1 FROM "InventoryItemHistory" WHERE "inventoryItemId" = $1 AND field = 'situation'`, [id])
    expect(filas).toHaveLength(0)
  })

  test("CPF-HU13-INV-035 — dar de baja un ítem activo: queda inactivo, sin borrarse (CA3, CA7)", async () => {
    const id = idDe(await crear({ name: "Baja" }))
    expect((await pedir("cashier", "delete", `${BASE}/items/${id}`)).status).toBe(200)
    const [fila] = await sql<{ isActive: boolean }>(`SELECT "isActive" FROM "InventoryItem" WHERE id = $1`, [id])
    expect(fila.isActive, "el ítem se borró físicamente").toBe(false)
  })

  test("CPF-HU13-INV-036 — dar de baja un ítem inexistente o ya inactivo: 404 (CA3)", async () => {
    const id = idDe(await crear({ name: "Doble baja" }))
    await pedir("cashier", "delete", `${BASE}/items/${id}`)
    expect((await pedir("cashier", "delete", `${BASE}/items/${id}`)).status).toBe(404)
    expect((await pedir("cashier", "delete", `${BASE}/items/00000000-0000-4000-8000-000000000000`)).status).toBe(404)
  })

  test("CPF-HU13-INV-037 — el historial de un ítem viene ordenado del más reciente al más antiguo, con su usuario (CA5)", async () => {
    const id = idDe(await crear({ name: "Historial", situation: "OPERATIVE" }))
    await pedir("cashier", "put", `${BASE}/items/${id}`, { data: { situation: "MAINTENANCE" } })
    const r = await pedir("admin", "get", `${BASE}/items/${id}/history`)
    expect(r.status).toBe(200)
    const filas = (r.body?.data ?? r.body) as { createdAt: string; user?: unknown }[]
    expect(filas.length).toBeGreaterThanOrEqual(2)
    const fechas = filas.map((f) => new Date(f.createdAt).getTime())
    expect([...fechas].sort((a, b) => b - a)).toEqual(fechas)
    expect(filas[0].user).toBeTruthy()
  })

  test("CPF-HU13-INV-038 — historial de un ítem inexistente: 404 (CA5)", async () => {
    expect((await pedir("admin", "get", `${BASE}/items/00000000-0000-4000-8000-000000000000/history`)).status).toBe(404)
  })

  test("CPF-HU13-INV-039 — no se elimina una categoría con ítems activos (CA3)", async () => {
    const r = await pedir("cashier", "delete", `${BASE}/categories/${categoriaId}`)
    expect(r.status).toBe(400)
    expect(JSON.stringify(r.body)).toContain("tiene ítems activos")
  })

  test("CPF-HU13-INV-040 — una categoría sin ítems activos se da de baja (CA3)", async () => {
    expect((await pedir("cashier", "delete", `${BASE}/categories/${categoriaVaciaId}`)).status).toBe(200)
    const [fila] = await sql<{ isActive: boolean }>(`SELECT "isActive" FROM "InventoryCategory" WHERE id = $1`, [categoriaVaciaId])
    expect(fila.isActive).toBe(false)
  })
})
