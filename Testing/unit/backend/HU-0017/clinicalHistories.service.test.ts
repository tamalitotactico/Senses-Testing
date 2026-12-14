import { describe, it, expect, vi, beforeEach } from "vitest"
import { fakeModel, clinicalHistoryRows, type FakeModel } from "../support/fakePrisma"

/**
 * Catálogo de Pruebas — HU-0017 (Formato de nomenclatura correlativa de Historias Clínicas)
 * Módulo A: servicio de listado — Backend (getAllClinicalHistoriesService).
 *
 * Prisma se reemplaza por un doble EN MEMORIA que interpreta la consulta: las pruebas
 * verifican el RESULTADO (qué historias devuelve y en qué orden), no la forma del `where`.
 */
const { db } = vi.hoisted(() => ({ db: { clinicalHistory: undefined as unknown as FakeModel<Record<string, unknown>> } }))
vi.mock("@back/lib/prisma", () => ({ default: db }))

import { getAllClinicalHistoriesService } from "@back/features/clinicalHistories/service"

const load = (n: number, overrides: Parameters<typeof clinicalHistoryRows>[1] = {}) => {
  const { rows, physicalOrder } = clinicalHistoryRows(n, overrides)
  db.clinicalHistory = fakeModel(rows, physicalOrder)
}
const ids = (result: { clinicalHistories: { displayInt: number }[] }) => result.clinicalHistories.map((h) => h.displayInt)

describe("HU-0017 — Servicio de listado de Historias Clínicas (backend)", () => {
  beforeEach(() => load(15))

  it("TCN-PE-HCL-GER-001 — listado paginado sin búsqueda devuelve la página pedida", async () => {
    const result = await getAllClinicalHistoriesService({ page: 1, take: 10 })
    expect(result.clinicalHistories).toHaveLength(10)
    expect(result.totalPages).toBe(2)
    expect(result.currentPage).toBe(1)
  })

  it("TCN-PE-HCL-GER-002 — búsqueda por DNI completo devuelve solo esa historia (CA2)", async () => {
    load(15, { 4: { patient: { id: "p-4", dni: "11111111", firstName: "Juan", lastName: "Pérez", psychologist: null } } })
    const result = await getAllClinicalHistoriesService({ page: 1, take: 10, search: "11111111" })
    expect(ids(result)).toEqual([4])
  })

  it("TCN-PE-HCL-GER-003 — la búsqueda ignora espacios al inicio y al final", async () => {
    load(15, { 5: { patient: { id: "p-5", dni: "47777123", firstName: "A", lastName: "B", psychologist: null } } })
    const result = await getAllClinicalHistoriesService({ page: 1, take: 10, search: "  7777  " })
    expect(ids(result)).toContain(5)
    for (const h of result.clinicalHistories as { patient: { dni: string } }[]) expect(h.patient.dni).toContain("7777")
  })

  it.each([[""], ["   "]])("TCN-PE-HCL-GER-004 — búsqueda vacía (%j) no filtra", async (search) => {
    const result = await getAllClinicalHistoriesService({ page: 1, take: 100, search })
    expect(result.clinicalHistories).toHaveLength(15)
  })

  it("TCN-PE-HCL-GER-005 — búsqueda por código correlativo 'HC-3' devuelve la HC-3 (CA2)", async () => {
    const result = await getAllClinicalHistoriesService({ page: 1, take: 10, search: "HC-3" })
    expect(ids(result), "La búsqueda por código HC-n no está soportada: solo se filtra por DNI").toEqual([3])
  })

  it("TCN-PE-HCL-GER-006 — búsqueda por código sin distinguir mayúsculas ('hc-3') (CA2)", async () => {
    const result = await getAllClinicalHistoriesService({ page: 1, take: 10, search: "hc-3" })
    expect(ids(result)).toEqual([3])
  })

  it.todo("TCN-PE-HCL-GER-006 — búsqueda numérica sin prefijo ('3'): regla pendiente de decisión del PO")

  it("TCN-PE-HCL-GER-007 — orden cronológico estricto aunque una fila se haya actualizado (CA3)", async () => {
    const result = await getAllClinicalHistoriesService({ page: 1, take: 10 })
    expect(ids(result), "Sin ORDER BY el orden depende de la posición física de las filas").toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  })

  it("TCN-PE-HCL-GER-008 — total de páginas redondea hacia arriba", async () => {
    load(21)
    const result = await getAllClinicalHistoriesService({ page: 1, take: 10 })
    expect(result.totalPages).toBe(3)
  })

  it("TCN-PE-HCL-GER-009 — el total de páginas usa el mismo filtro que el listado", async () => {
    const result = await getAllClinicalHistoriesService({ page: 1, take: 1, search: "5555" })
    const matching = db.clinicalHistory.rows.filter((h) => String((h.patient as { dni: string }).dni).includes("5555")).length
    expect(result.totalPages).toBe(matching)
  })

  it("TCN-PE-HCL-GER-010 — las páginas no repiten ni omiten historias", async () => {
    const page1 = ids(await getAllClinicalHistoriesService({ page: 1, take: 10 }))
    const page2 = ids(await getAllClinicalHistoriesService({ page: 2, take: 10 }))
    expect(page2).toHaveLength(5)
    expect(new Set([...page1, ...page2]).size).toBe(15)
  })
  // TCN-PE-HCL-GER-014 (sin page/take) se prueba de punta a punta en e2e/specs/HU-0017/api.spec.ts:
  // los valores por defecto los pone el CONTROLADOR (page = 1, take = 10), no el servicio.
})
