import { describe, it, expect } from "vitest"
import { getAllClinicalHistoriesSchema } from "@back/features/clinicalHistories/schema"

/**
 * Catálogo de Pruebas — HU-0017
 * Módulo B (nivel unitario): validación de parámetros de GET /clinical-histories.
 * Las mismas reglas se verifican de punta a punta en e2e/specs/HU-0017/api.spec.ts.
 */
const parse = (query: Record<string, string>) => getAllClinicalHistoriesSchema.safeParse({ query, body: {}, params: {} })

describe("HU-0017 — Validación de parámetros del listado (schema)", () => {
  it("TCN-PE-HCL-GER-011 — page = 0 se rechaza", () => {
    expect(parse({ page: "0", take: "10" }).success).toBe(false)
  })

  it("TCN-PE-HCL-GER-012 — take = 0 se rechaza", () => {
    expect(parse({ page: "1", take: "0" }).success).toBe(false)
  })

  it("TCN-PE-HCL-GER-013 — page no numérico se rechaza", () => {
    expect(parse({ page: "abc", take: "10" }).success).toBe(false)
  })

  it("TCN-PE-HCL-GER-010 — page y take válidos se convierten a número", () => {
    const result = parse({ page: "2", take: "10", search: "HC-3" })
    expect(result.success).toBe(true)
    expect(result.data?.query).toMatchObject({ page: 2, take: 10, search: "HC-3" })
  })
})
