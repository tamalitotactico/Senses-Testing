import { describe, it, expect, vi, beforeEach } from "vitest"

/**
 * Catálogo de Pruebas — HU-0008 (Registro de egresos)
 * Módulo: Cliente API de Egresos — contrato Frontend ↔ Backend.
 *
 * Verifica que el cliente `accountingExpensesApi` (CÓDIGO REAL de
 * features/accounting/api) invoque los endpoints correctos con el método,
 * la URL y el payload esperados. Define el contrato que el backend deberá
 * implementar (aún inexistente en el repo).
 *
 * Cubre: TCN-PE-EGR-ADM-001 a 004
 */

// Se mockea el módulo axios interno del proyecto.
vi.mock("@/api/api", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}))

import { accountingExpensesApi } from "@/features/accounting/api/accountingExpensesApi"
import api from "@/api/api"

const apiGet = api.get as ReturnType<typeof vi.fn>
const apiPost = api.post as ReturnType<typeof vi.fn>
const apiPatch = api.patch as ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.clearAllMocks()
  apiGet.mockResolvedValue({ data: { data: [], meta: { total: 0, page: 1, lastPage: 1 } } })
  apiPost.mockResolvedValue({ data: { id: "exp-1" } })
  apiPatch.mockResolvedValue({ data: { id: "exp-1", status: "APPROVED" } })
})

describe("accountingExpensesApi — HU-0008 (contrato de endpoints)", () => {
  it("TCN-PE-EGR-ADM-001 — getAll hace GET a /api/v1/accounting-expenses con params", async () => {
    await accountingExpensesApi.getAll({ status: "PENDING", page: 1 })
    expect(apiGet).toHaveBeenCalledWith("/api/v1/accounting-expenses", {
      params: { status: "PENDING", page: 1 },
    })
  })

  it("TCN-PE-EGR-ADM-002 — getById hace GET a /api/v1/accounting-expenses/:id", async () => {
    apiGet.mockResolvedValue({ data: { id: "exp-9" } })
    await accountingExpensesApi.getById("exp-9")
    expect(apiGet).toHaveBeenCalledWith("/api/v1/accounting-expenses/exp-9")
  })

  it("TCN-PE-EGR-ADM-003 — create hace POST a /api/v1/accounting-expenses con el payload del egreso", async () => {
    const payload = {
      type: "FIXED",
      concept: "Alquiler de consultorio",
      amount: 650,
      purpose: "SERVICES",
      supplierName: "Inmobiliaria Demo",
      supplierDocument: "20123456789",
      receiptType: "INVOICE",
      receiptNumber: "F001-2345",
      paymentMethod: "BANK_TRANSFER",
    }
    await accountingExpensesApi.create(payload)
    expect(apiPost).toHaveBeenCalledWith("/api/v1/accounting-expenses", payload)
  })

  it("TCN-PE-EGR-ADM-004 — updateStatus hace PATCH a /api/v1/accounting-expenses/:id/status", async () => {
    await accountingExpensesApi.updateStatus("exp-1", { status: "APPROVED" })
    expect(apiPatch).toHaveBeenCalledWith("/api/v1/accounting-expenses/exp-1/status", {
      status: "APPROVED",
    })
  })
})
