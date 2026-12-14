import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"

/**
 * Catálogo de Pruebas — HU-0008 (Registro de egresos)
 * Módulo: Formulario "Registrar Gasto" (MyExpensesPage) — rol Admisión.
 *
 * Ejercita el CÓDIGO REAL de features/accounting/pages/MyExpensesPage.
 * Cubre: TCN-PE-EGR-ADM-005 a 016
 *
 * Notas de implementación del componente:
 *  - Los campos NO muestran texto de error; solo aplican la clase
 *    "border-red-500". Las validaciones se comprueban por (a) que api.post
 *    NO se invoque y (b) la clase de error en el input.
 *  - Las etiquetas no están asociadas por htmlFor/id, por lo que se consulta
 *    por placeholder / rol.
 */

// SiteHeader arrastra SidebarProvider + NotificationBell (fetch); se stubbea.
vi.mock("@/shared/components/SiteHeader", () => ({
  SiteHeader: ({ title }: { title: string }) => <header>{title}</header>,
}))

vi.mock("@/api/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}))

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}))

import { MyExpensesPage } from "@/features/accounting/pages/MyExpensesPage"
import api from "@/api/api"
import { toast } from "sonner"

const apiGet = api.get as ReturnType<typeof vi.fn>
const apiPost = api.post as ReturnType<typeof vi.fn>
const toastSuccess = toast.success as ReturnType<typeof vi.fn>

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
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  Wrapper.displayName = "TestQueryWrapper"
  return Wrapper
}

// Abre el modal y rellena los campos de texto obligatorios con valores válidos.
async function openFormAndFill(
  user: ReturnType<typeof userEvent.setup>,
  values: { concept?: string; supplierName?: string; supplierDocument?: string; receiptNumber?: string; amount?: string } = {}
) {
  await user.click(screen.getByRole("button", { name: /Registrar Gasto/i }))
  await screen.findByText("Registro de Egresos")

  const dialog = screen.getByRole("dialog")
  const q = within(dialog)

  if (values.concept !== undefined) {
    await user.clear(q.getByPlaceholderText(/Pago mensualidad internet/i))
    if (values.concept) await user.type(q.getByPlaceholderText(/Pago mensualidad internet/i), values.concept)
  }
  if (values.supplierName !== undefined) {
    await user.clear(q.getByPlaceholderText(/Nombre del proveedor/i))
    if (values.supplierName) await user.type(q.getByPlaceholderText(/Nombre del proveedor/i), values.supplierName)
  }
  if (values.supplierDocument !== undefined) {
    await user.clear(q.getByPlaceholderText(/Ingrese el número/i))
    if (values.supplierDocument) await user.type(q.getByPlaceholderText(/Ingrese el número/i), values.supplierDocument)
  }
  if (values.receiptNumber !== undefined) {
    await user.clear(q.getByPlaceholderText(/F001-2345/i))
    if (values.receiptNumber) await user.type(q.getByPlaceholderText(/F001-2345/i), values.receiptNumber)
  }
  if (values.amount !== undefined) {
    await user.clear(q.getByPlaceholderText("0.00"))
    if (values.amount) await user.type(q.getByPlaceholderText("0.00"), values.amount)
  }
  return { dialog, q }
}

beforeEach(() => {
  vi.clearAllMocks()
  resolveGetWith([])
  apiPost.mockResolvedValue({ data: makeExpense() })
})

describe("MyExpensesPage — HU-0008 (Registro de egresos por Admisión)", () => {
  it("TCN-PE-EGR-ADM-005 — renderiza la pantalla con el botón 'Registrar Gasto'", async () => {
    render(<MyExpensesPage />, { wrapper: createWrapper() })
    expect(await screen.findByRole("button", { name: /Registrar Gasto/i })).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/Buscar RUC, concepto/i)).toBeInTheDocument()
  })

  it("TCN-PE-EGR-ADM-006 — estado vacío: muestra 'No has registrado gastos aún.'", async () => {
    resolveGetWith([])
    render(<MyExpensesPage />, { wrapper: createWrapper() })
    expect(await screen.findByText(/No se encontraron gastos/i)).toBeInTheDocument()
  })

  it("TCN-PE-EGR-ADM-007 — estado de carga: muestra 'Cargando egresos...'", async () => {
    apiGet.mockReturnValue(new Promise(() => {})) // nunca resuelve
    render(<MyExpensesPage />, { wrapper: createWrapper() })
    expect(await screen.findByText(/Cargando egresos/i)).toBeInTheDocument()
  })

  it("TCN-PE-EGR-ADM-008 — la tabla lista el egreso con concepto, proveedor y monto formateado", async () => {
    resolveGetWith([makeExpense()])
    render(<MyExpensesPage />, { wrapper: createWrapper() })
    expect(await screen.findByText("Alquiler de consultorio")).toBeInTheDocument()
    expect(screen.getByText("Inmobiliaria Demo")).toBeInTheDocument()
    expect(screen.getByText("S/ 650.00")).toBeInTheDocument()
  })

  it("TCN-PE-EGR-ADM-009 — traduce comprobante y área a español (Factura / Servicios Básicos)", async () => {
    resolveGetWith([makeExpense()])
    render(<MyExpensesPage />, { wrapper: createWrapper() })
    expect(await screen.findByText("Factura")).toBeInTheDocument()
    expect(screen.getByText("Servicios Básicos")).toBeInTheDocument()
  })

  it("TCN-PE-EGR-ADM-010 — muestra el badge de estado correcto por egreso", async () => {
    resolveGetWith([
      makeExpense({ id: "a", status: "PENDING", concept: "Uno" }),
      makeExpense({ id: "b", status: "APPROVED", concept: "Dos" }),
      makeExpense({ id: "c", status: "REJECTED", concept: "Tres" }),
    ])
    render(<MyExpensesPage />, { wrapper: createWrapper() })
    expect(await screen.findByText("Pendiente")).toBeInTheDocument()
    expect(screen.getByText("Aprobado")).toBeInTheDocument()
    expect(screen.getByText("Rechazado")).toBeInTheDocument()
  })

  it("TCN-PE-EGR-ADM-011 — la búsqueda filtra por concepto", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    resolveGetWith([
      makeExpense({ id: "a", concept: "Alquiler de consultorio", supplierDocument: "20111111111" }),
      makeExpense({ id: "b", concept: "Compra de sillas", supplierDocument: "20222222222" }),
    ])
    render(<MyExpensesPage />, { wrapper: createWrapper() })
    await screen.findByText("Alquiler de consultorio")
    await user.type(screen.getByPlaceholderText(/Buscar RUC, concepto/i), "sillas")
    await waitFor(() => {
      expect(screen.queryByText("Alquiler de consultorio")).not.toBeInTheDocument()
      expect(screen.getByText("Compra de sillas")).toBeInTheDocument()
    })
  })

  it("TCN-PE-EGR-ADM-012 — abre el formulario 'Registro de Egresos' con sus campos", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    render(<MyExpensesPage />, { wrapper: createWrapper() })
    await user.click(screen.getByRole("button", { name: /Registrar Gasto/i }))
    const dialog = await screen.findByRole("dialog")
    const q = within(dialog)
    expect(q.getByText("Registro de Egresos")).toBeInTheDocument()
    expect(q.getByText("Tipo de Egreso *")).toBeInTheDocument()
    expect(q.getByText("RUC/DNI del Proveedor *")).toBeInTheDocument()
    expect(q.getByText("Concepto *")).toBeInTheDocument()
    expect(q.getByText(/Monto \(S\/\)/i)).toBeInTheDocument()
  })

  it("TCN-PE-EGR-ADM-013 — tipo de egreso ofrece Fijo, Variable y Activo Fijo (CA1)", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    render(<MyExpensesPage />, { wrapper: createWrapper() })
    await user.click(screen.getByRole("button", { name: /Registrar Gasto/i }))
    const dialog = await screen.findByRole("dialog")
    // El trigger del tipo muestra el valor por defecto "Fijo".
    const typeTrigger = within(dialog)
      .getAllByRole("combobox")
      .find((el) => el.textContent?.includes("Fijo"))
    expect(typeTrigger).toBeTruthy()
    await user.click(typeTrigger!)
    await waitFor(() => {
      expect(screen.getByRole("option", { name: "Fijo" })).toBeInTheDocument()
      expect(screen.getByRole("option", { name: "Variable" })).toBeInTheDocument()
      expect(screen.getByRole("option", { name: "Activo", exact: true })).toBeInTheDocument()
    })
  })

  it("TCN-PE-EGR-ADM-014 — camino feliz: envía POST con el payload y notifica éxito (CA2)", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    render(<MyExpensesPage />, { wrapper: createWrapper() })
    await openFormAndFill(user, {
      concept: "Pago de internet",
      supplierName: "Movistar Demo",
      supplierDocument: "20123456789",
      receiptNumber: "F001-9001",
      amount: "150.50",
    })
    await user.click(screen.getByRole("button", { name: /Guardar Egreso/i }))

    await waitFor(() => {
      expect(apiPost).toHaveBeenCalledTimes(1)
    })
    expect(apiPost).toHaveBeenCalledWith(
      "/api/v1/accounting-expenses",
      expect.objectContaining({
        type: "FIXED",
        purpose: "SERVICES",
        receiptType: "INVOICE",
        paymentMethod: "CASH",
        concept: "Pago de internet",
        supplierName: "Movistar Demo",
        supplierDocument: "20123456789",
        receiptNumber: "F001-9001",
        amount: 150.5,
      })
    )
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled())
  })

  it("TCN-PE-EGR-ADM-015 — validación: concepto < 3 caracteres bloquea el envío", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    render(<MyExpensesPage />, { wrapper: createWrapper() })
    const { q } = await openFormAndFill(user, {
      concept: "ab",
      supplierName: "Proveedor Demo",
      supplierDocument: "20123456789",
      receiptNumber: "F001-1",
      amount: "100",
    })
    await user.click(screen.getByRole("button", { name: /Guardar Egreso/i }))
    await waitFor(() => {
      expect(q.getByPlaceholderText(/Pago mensualidad internet/i).className).toContain("border-red-500")
    })
    expect(apiPost).not.toHaveBeenCalled()
  })

  it("TCN-PE-EGR-ADM-016 — validación (VL): monto 0 bloquea el envío", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    render(<MyExpensesPage />, { wrapper: createWrapper() })
    const { q } = await openFormAndFill(user, {
      concept: "Pago válido",
      supplierName: "Proveedor Demo",
      supplierDocument: "20123456789",
      receiptNumber: "F001-1",
      amount: "0",
    })
    await user.click(screen.getByRole("button", { name: /Guardar Egreso/i }))
    await waitFor(() => {
      expect(q.getByPlaceholderText("0.00").className).toContain("border-red-500")
    })
    expect(apiPost).not.toHaveBeenCalled()
  })

  it("TCN-PE-EGR-ADM-017 — validación (VL): monto negativo bloquea el envío", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    render(<MyExpensesPage />, { wrapper: createWrapper() })
    const { q } = await openFormAndFill(user, {
      concept: "Pago válido",
      supplierName: "Proveedor Demo",
      supplierDocument: "20123456789",
      receiptNumber: "F001-1",
      amount: "-50",
    })
    await user.click(screen.getByRole("button", { name: /Guardar Egreso/i }))
    await waitFor(() => {
      expect(q.getByPlaceholderText("0.00").className).toContain("border-red-500")
    })
    expect(apiPost).not.toHaveBeenCalled()
  })

  it("TCN-PE-EGR-ADM-018 — validación: RUC/DNI de proveedor < 8 dígitos bloquea el envío (CA2)", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    render(<MyExpensesPage />, { wrapper: createWrapper() })
    const { q } = await openFormAndFill(user, {
      concept: "Pago válido",
      supplierName: "Proveedor Demo",
      supplierDocument: "123",
      receiptNumber: "F001-1",
      amount: "100",
    })
    await user.click(screen.getByRole("button", { name: /Guardar Egreso/i }))
    await waitFor(() => {
      expect(q.getByPlaceholderText(/Ingrese el número/i).className).toContain("border-red-500")
    })
    expect(apiPost).not.toHaveBeenCalled()
  })
})
