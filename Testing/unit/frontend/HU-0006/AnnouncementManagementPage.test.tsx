import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"

/**
 * Catálogo de Pruebas — HU-0006 (CA2 — Notificación Visual Destacada)
 * Pruebas de la página de gestión de alertas y eventos institucionales.
 *  - Tab "Avisos Globales": envío instantáneo de notificaciones por rol.
 *  - Tab "Programar Evento": creación de recordatorios con alertas automáticas.
 * TCN-PE-EVT-ADM-030 a TCN-PE-EVT-ADM-034
 */

vi.mock("@/api/api", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}))

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
  }),
}))

import { AnnouncementManagementPage } from "@/features/announcements/pages/AnnouncementManagementPage"
import api from "@/api/api"

const apiGetMock = api.get as ReturnType<typeof vi.fn>
const apiPostMock = api.post as ReturnType<typeof vi.fn>

const MOCK_USERS = [
  {
    id: "user-1",
    firstName: "María",
    lastName: "Gómez",
    roles: [{ role: { name: "PSYCHOLOGIST" } }],
  },
  {
    id: "user-2",
    firstName: "Juan",
    lastName: "Pérez",
    roles: [{ role: { name: "ADMIN" } }],
  },
]

// Wrapper con QueryClient para cada test (evita estado compartido entre tests)
const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  Wrapper.displayName = "TestQueryWrapper"
  return Wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  apiGetMock.mockResolvedValue({ data: { users: MOCK_USERS } })
  apiPostMock.mockResolvedValue({ data: {} })
})

describe("AnnouncementManagementPage — HU-0006 CA2 (Gestión de Alertas y Eventos)", () => {
  it("TCN-PE-EVT-ADM-030 — renderiza el título principal 'Central de Alertas y Eventos'", async () => {
    render(<AnnouncementManagementPage />, { wrapper: createWrapper() })

    await waitFor(() => {
      expect(screen.getByText("Central de Alertas y Eventos")).toBeInTheDocument()
    })
  })

  it("TCN-PE-EVT-ADM-031 — el tab 'Avisos Globales (En Vivo)' está activo por defecto", async () => {
    render(<AnnouncementManagementPage />, { wrapper: createWrapper() })

    await waitFor(() => {
      expect(screen.getByText("Nuevo Aviso Global Instantáneo")).toBeInTheDocument()
    })
  })

  it("TCN-PE-EVT-ADM-032 — clic en 'Programar Evento / Reunión' muestra el formulario de evento", async () => {
    const user = userEvent.setup()
    render(<AnnouncementManagementPage />, { wrapper: createWrapper() })

    await user.click(screen.getByText(/Programar Evento \/ Reunión/i))

    await waitFor(() => {
      expect(screen.getByText("Programar Evento Interno")).toBeInTheDocument()
    })
  })

  it("TCN-PE-EVT-ADM-033 — formulario de evento muestra campos de título, fecha y tipo", async () => {
    const user = userEvent.setup()
    render(<AnnouncementManagementPage />, { wrapper: createWrapper() })

    await user.click(screen.getByText(/Programar Evento \/ Reunión/i))

    await waitFor(() => {
      expect(screen.getByLabelText("Título del Evento")).toBeInTheDocument()
      expect(screen.getByLabelText("Fecha y Hora")).toBeInTheDocument()
      expect(screen.getByLabelText("Tipo")).toBeInTheDocument()
    })
  })

  it("TCN-PE-EVT-ADM-034 — botón 'Programar Evento' permanece deshabilitado sin destinatarios seleccionados", async () => {
    const user = userEvent.setup()
    render(<AnnouncementManagementPage />, { wrapper: createWrapper() })

    await user.click(screen.getByText(/Programar Evento \/ Reunión/i))

    await waitFor(() => {
      // La pestaña "Programar Evento / Reunión" ahora también es un botón: se busca el de envío exacto.
      const btn = screen.getByRole("button", { name: /^Programar Evento$/i })
      expect(btn).toBeDisabled()
    })
  })
})
