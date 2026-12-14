import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { MemoryRouter } from "react-router"

/**
 * Catálogo de Pruebas — HU-0008 (Registro de egresos)
 * Módulo: Libro de Egresos / Panel de Administración (AdminExpensesPage).
 *
 * ⚠️ La AUTORIZACIÓN por Gerencia está declarada FUERA DEL ALCANCE de HU-0008
 * (historia posterior), pero el prototipo ya la implementa. Se prueba para
 * documentar su comportamiento actual.
 *
 * Cubre: TCN-PE-EGR-ADM-019 a 023
 */

vi.mock("@/shared/components/SiteHeader", () => ({
  SiteHeader: ({ title }: { title: string }) => <header>{title}</header>,
}))

vi.mock("@/api/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}))

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}))

import { AdminExpensesPage } from "@/features/accounting/pages/AdminExpensesPage"
import api from "@/api/api"
import { toast } from "sonner"
import { useAuth } from "@/store/auth/auth.store"

const apiGet = api.get as ReturnType<typeof vi.fn>
const apiPatch = api.patch as ReturnType<typeof vi.fn>
const toastInfo = toast.info as ReturnType<typeof vi.fn>

const makeExpense = (over: Record<string, unknown> = {}) => ({
  id: "exp-1",
  type: "FIXED",
  concept: "Alquiler de consultorio",
  amount: 650,
  purpose: "SERVICES",
  supplierName: "Inmobiliaria Demo",
  supplierDocument: "20123456789",
  receiptType: "INVOICE",
  receiptNumber: "F001-2345",
  paymentMethod: "BANK_TRANSFER",
  status: "PENDING",
  createdAt: "2026-07-04T10:00:00.000Z",
  updatedAt: "2026-07-04T10:00:00.000Z",
  ...over,
})

const resolveGetWith = (rows: unknown[]) =>
  apiGet.mockResolvedValue({ data: { data: rows, meta: { total: rows.length, page: 1, lastPage: 1 } } })

const createWrapper = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const Wrapper = ({ children }: { children: ReactNode }) => (
    // La página ahora navega (useNavigate): necesita un Router.
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </MemoryRouter>
  )
  Wrapper.displayName = "TestQueryWrapper"
  return Wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  resolveGetWith([])
  apiPatch.mockResolvedValue({ data: makeExpense({ status: "APPROVED" }) })
})

describe("AdminExpensesPage — HU-0008 (Libro de Egresos / aprobación FUERA DE ALCANCE)", () => {
  it("TCN-PE-EGR-ADM-019 — renderiza el Libro de Egresos con las tarjetas de resumen", async () => {
    resolveGetWith([])
    render(<AdminExpensesPage />, { wrapper: createWrapper() })
    expect(await screen.findByText(/Libro de Egresos \(Administración\)/i)).toBeInTheDocument()
    expect(screen.getByText("Total Gastado (Aprobados)")).toBeInTheDocument()
    expect(screen.getByText("Por Revisar (Pendientes)")).toBeInTheDocument()
    expect(screen.getByText("Gastos Rechazados")).toBeInTheDocument()
  })

  it("TCN-PE-EGR-ADM-020 — Total Gastado suma solo los egresos APROBADOS", async () => {
    resolveGetWith([
      makeExpense({ id: "a", status: "APPROVED", amount: 650, concept: "Uno" }),
      makeExpense({ id: "b", status: "APPROVED", amount: 350, concept: "Dos" }),
      makeExpense({ id: "c", status: "PENDING", amount: 100, concept: "Tres" }),
      makeExpense({ id: "d", status: "REJECTED", amount: 50, concept: "Cuatro" }),
    ])
    render(<AdminExpensesPage />, { wrapper: createWrapper() })
    // 650 + 350 = 1000 (los PENDING/REJECTED no cuentan)
    expect(await screen.findByText("S/ 1000.00")).toBeInTheDocument()
  })

  it("TCN-PE-EGR-ADM-021 — cuenta correctamente pendientes y rechazados", async () => {
    resolveGetWith([
      makeExpense({ id: "a", status: "PENDING", concept: "Uno" }),
      makeExpense({ id: "b", status: "PENDING", concept: "Dos" }),
      makeExpense({ id: "c", status: "REJECTED", concept: "Tres" }),
    ])
    render(<AdminExpensesPage />, { wrapper: createWrapper() })
    await screen.findByText("Uno")
    const pendCard = screen.getByText("Por Revisar (Pendientes)").parentElement as HTMLElement
    const rejCard = screen.getByText("Gastos Rechazados").parentElement as HTMLElement
    expect(within(pendCard).getByText("2")).toBeInTheDocument()
    expect(within(rejCard).getByText("1")).toBeInTheDocument()
  })

  it("TCN-PE-EGR-ADM-022 — aprobar un egreso pendiente hace PATCH con status APPROVED", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    resolveGetWith([makeExpense({ id: "exp-77", status: "PENDING" })])
    // Desde Front a22be65 solo Caja (rol CASHIER) aprueba o rechaza egresos.
    useAuth.setState({ roleSelected: "CASHIER" })
    render(<AdminExpensesPage />, { wrapper: createWrapper() })
    await screen.findByText("Alquiler de consultorio")
    await user.click(screen.getByTitle("Aprobar"))
    await waitFor(() => {
      expect(apiPatch).toHaveBeenCalledWith("/api/v1/accounting-expenses/exp-77/status", {
        status: "APPROVED",
      })
    })
  })

  it("TCN-PE-EGR-ADM-023 — 'Exportar a Excel' sin egresos avisa que no hay datos y no descarga nada", async () => {
    // Desde Front a22be65 la exportación ya genera un archivo (CSV); sin datos muestra "Sin datos".
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    resolveGetWith([])
    const createObjectURL = vi.fn(() => "blob:qa")
    URL.createObjectURL = createObjectURL
    render(<AdminExpensesPage />, { wrapper: createWrapper() })
    await user.click(await screen.findByRole("button", { name: /Exportar a Excel/i }))
    expect(toast.error).toHaveBeenCalledWith("Sin datos", expect.anything())
    expect(createObjectURL).not.toHaveBeenCalled()
  })
})
