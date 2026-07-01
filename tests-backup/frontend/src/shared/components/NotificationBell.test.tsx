import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

/**
 * Catálogo de Pruebas — HU-0006 (CA2 — Notificación Visual Destacada)
 * Pruebas del componente NotificationBell: campana con badge de no leídas,
 * panel desplegable de notificaciones y marcado como leído.
 * TCN-PE-EVT-ADM-025 a TCN-PE-EVT-ADM-029
 */

// --- Mocks (hoisted: deben declararse antes de cualquier import real) ---

const { mockSocket } = vi.hoisted(() => {
  const mockSocket = { on: vi.fn(), disconnect: vi.fn() }
  return { mockSocket }
})

vi.mock("socket.io-client", () => ({ io: vi.fn(() => mockSocket) }))

vi.mock("@/store/auth/auth.store", () => ({
  useAuth: vi.fn((selector: (s: { accessToken: string }) => string) =>
    selector({ accessToken: "mock-token" })
  ),
}))

vi.mock("@/api/api", () => ({
  default: {
    get: vi.fn(),
    patch: vi.fn(),
  },
}))

// Silenciar sonner en tests
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
  }),
}))

// --- Imports reales (después de los mocks) ---

import { NotificationBell } from "@/shared/components/NotificationBell"
import api from "@/api/api"

const apiGetMock = api.get as ReturnType<typeof vi.fn>
const apiPatchMock = api.patch as ReturnType<typeof vi.fn>

const NOTIFICATIONS = [
  {
    id: "n-001",
    title: "Reunión Mensual de Casos Clínicos",
    message: "Mañana a las 10:00 en sala principal",
    type: "REMINDER",
    isRead: false,
    createdAt: new Date().toISOString(),
  },
  {
    id: "n-002",
    title: "Capacitación completada",
    message: "La capacitación del viernes fue marcada como finalizada",
    type: "REMINDER",
    isRead: true,
    createdAt: new Date().toISOString(),
  },
]

beforeEach(() => {
  vi.clearAllMocks()
  apiGetMock.mockResolvedValue({ data: { data: [] } })
  apiPatchMock.mockResolvedValue({})
})

describe("NotificationBell — HU-0006 CA2 (Notificación Visual Destacada)", () => {
  it("TCN-PE-EVT-ADM-025 — renderiza el ícono de campana sin badge cuando no hay no leídas", async () => {
    // Todas las notificaciones ya leídas → no debe aparecer el badge numérico
    apiGetMock.mockResolvedValue({
      data: { data: NOTIFICATIONS.map((n) => ({ ...n, isRead: true })) },
    })

    render(<NotificationBell />)

    await waitFor(() => {
      expect(screen.getByRole("button")).toBeInTheDocument()
    })

    // Badge de conteo no debe aparecer (no hay no-leídas)
    expect(screen.queryByText("1")).toBeNull()
    expect(screen.queryByText("2")).toBeNull()
  })

  it("TCN-PE-EVT-ADM-026 — muestra badge con el número de notificaciones no leídas", async () => {
    // NOTIFICATIONS tiene 1 notificación no leída (n-001)
    apiGetMock.mockResolvedValue({ data: { data: NOTIFICATIONS } })

    render(<NotificationBell />)

    await waitFor(() => {
      expect(screen.getByText("1")).toBeInTheDocument()
    })
  })

  it("TCN-PE-EVT-ADM-027 — panel vacío muestra el texto 'No tienes notificaciones'", async () => {
    apiGetMock.mockResolvedValue({ data: { data: [] } })

    const user = userEvent.setup()
    render(<NotificationBell />)

    await user.click(screen.getByRole("button"))

    await waitFor(() => {
      expect(screen.getByText("No tienes notificaciones")).toBeInTheDocument()
    })
  })

  it("TCN-PE-EVT-ADM-028 — renderiza los títulos de notificaciones en el panel desplegable", async () => {
    apiGetMock.mockResolvedValue({ data: { data: NOTIFICATIONS } })

    const user = userEvent.setup()
    render(<NotificationBell />)

    await user.click(screen.getByRole("button"))

    await waitFor(() => {
      expect(screen.getByText("Reunión Mensual de Casos Clínicos")).toBeInTheDocument()
      expect(screen.getByText("Capacitación completada")).toBeInTheDocument()
    })
  })

  it("TCN-PE-EVT-ADM-029 — clic en notificación no leída llama al endpoint PATCH /notifications/:id/read", async () => {
    apiGetMock.mockResolvedValue({ data: { data: NOTIFICATIONS } })

    const user = userEvent.setup()
    render(<NotificationBell />)

    await user.click(screen.getByRole("button"))

    await waitFor(() => {
      expect(screen.getByText("Reunión Mensual de Casos Clínicos")).toBeInTheDocument()
    })

    await user.click(screen.getByText("Reunión Mensual de Casos Clínicos"))

    expect(apiPatchMock).toHaveBeenCalledWith("/api/v1/notifications/n-001/read")
  })
})
