import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from "vitest"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

/**
 * Catálogo HU-0005 (CA1, CA2, CA3) — AppointmentScheduler
 * Casos del libro CPF-HU05-CITAS-001 a CPF-HU05-CITAS-027 (IDs de trabajo TCN-PE-SCH-ADM-001 a 027).
 * CPF-HU05-CITAS-020: el botón de cancelar vive en el panel lateral, no en el detalle.
 * CPF-HU05-CITAS-022 a 025: la cita cancelada permanece en la grilla tachada y su detalle dice "Cancelada".
 *
 * Psicólogo: "Psychologist User" · LUNES 7-14, VIERNES 7-14
 * Cita base: "Juan Pérez" Lunes 1 jun 2026 11-12h
 * Fecha fijada: 2026-06-01 (lunes)
 */

// ─────────────────────────────────── MOCKS ────────────────────────────────────

const {
  mockUseQuery,
  mockCreateMutateAsync,
  mockUpdateMutateAsync,
  mockRefetch,
  mockShowAlert,
  mockUsePatientSearchQuery,
  mockUsePsychologistSearch,
} = vi.hoisted(() => ({
  mockUseQuery: vi.fn(),
  mockCreateMutateAsync: vi.fn(),
  mockUpdateMutateAsync: vi.fn(),
  mockRefetch: vi.fn().mockResolvedValue(undefined),
  mockShowAlert: vi.fn(),
  mockUsePatientSearchQuery: vi.fn(),
  mockUsePsychologistSearch: vi.fn(),
}))

vi.mock("@tanstack/react-query", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-query")>("@tanstack/react-query")
  return { ...actual, useQuery: mockUseQuery }
})
vi.mock("@/features/systemUsers/api/systemUsersApi", () => ({ getUserByIdApi: vi.fn() }))
vi.mock("@/features/schedules/api/schedulesApi", () => ({ getAppointmentEventsByPsychologistApi: vi.fn() }))
vi.mock("@/features/appointments/api/appointmentsApi", () => ({ getAppointmentByIdApi: vi.fn() }))
vi.mock("@/features/appointments/hooks/useAppointmentMutations", () => ({
  useCreateAppointment: () => ({ mutateAsync: mockCreateMutateAsync, isPending: false }),
  useUpdateAppointmentStatus: () => ({ mutateAsync: mockUpdateMutateAsync }),
  // Front agregó la edición de citas (useUpdateAppointment); el scheduler la usa al mover una cita.
  useUpdateAppointment: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
vi.mock("@/features/patients/hooks", () => ({ usePatientSearchQuery: mockUsePatientSearchQuery }))
vi.mock("@/features/systemUsers/hooks", () => ({ usePsychologistSearchByNameQuery: mockUsePsychologistSearch }))
vi.mock("@/shared/hooks/useAlert", () => ({ useAlert: () => ({ showAlert: mockShowAlert }) }))

// ─────────────────────────────── FIXTURES ─────────────────────────────────────

const PSYCH = {
  id: "psych-1",
  firstName: "Psychologist",
  lastName: "User",
  dni: "00000003",
  workSchedule: [
    { day: "MONDAY", startTime: "07:00", endTime: "14:00", officeId: "off-202", office: { id: "off-202", name: "Consultorio 202" } },
    { day: "FRIDAY", startTime: "07:00", endTime: "14:00", officeId: "off-202", office: { id: "off-202", name: "Consultorio 202" } },
  ],
}

const EVT_JUAN = {
  title: "Consulta inicial",
  startDate: "2026-06-01T11:00:00",
  endDate: "2026-06-01T12:00:00",
  resource: { id: "appt-juan", patientName: "Juan Pérez", psychologistName: "Psychologist User", officeName: "Consultorio 202", status: "PENDING", type: "PARTICULAR" },
}

const EVT_MARIA = {
  title: "Seguimiento",
  startDate: "2026-06-05T13:00:00",
  endDate: "2026-06-05T14:00:00",
  resource: { id: "appt-maria", patientName: "María López", psychologistName: "Psychologist User", officeName: "Consultorio 202", status: "PENDING", type: "SOCIAL" },
}

const APPT_DETAIL = {
  id: "appt-juan",
  patient: { id: "pat-juan", firstName: "Juan", lastName: "Pérez", dni: "11111111" },
  user: { firstName: "Psychologist", lastName: "User" },
  office: { name: "Consultorio 202" },
  startDate: "2026-06-01T11:00:00",
  endDate: "2026-06-01T12:00:00",
  reason: "Consulta inicial",
  type: "PARTICULAR",
  status: "PENDING",
}

const DEFAULT_PATIENTS = [{ id: "pat-juan", firstName: "Juan", lastName: "Pérez", dni: "11111111" }]
const DEFAULT_PSYCHOLOGISTS = [{ id: "psych-1", firstName: "Psychologist", lastName: "User", dni: "00000003" }]

// ─────────────────────────────── RENDER HELPER ────────────────────────────────

const renderScheduler = async () => {
  const { AppointmentScheduler } = await import("@/features/appointments/components/AppointmentScheduler")
  return render(<AppointmentScheduler />)
}

// userEvent conectado a fake timers para que debounces y waitFor convivan.
const mkUser = () =>
  userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) })

// El selector de psicólogo ahora es un SearchableSelect ("Disponibilidad del psicólogo", HU-0022).
const selectPsychologist = async (user: ReturnType<typeof userEvent.setup>) => {
  const input = screen.getByLabelText("Disponibilidad del psicólogo")
  await user.click(input)
  await user.type(input, "P")
  vi.advanceTimersByTime(350)
  await user.click(await screen.findByText("Psychologist User - DNI: 00000003"))
}

// Desde el rediseño, cancelar pide confirmación en un AlertDialog ("Cancelar cita" / "Volver").
const cancelAppointment = async (user: ReturnType<typeof userEvent.setup>, patient: RegExp) => {
  await user.click(screen.getByRole("button", { name: new RegExp(`Cancelar cita de ${patient.source}`, "i") }))
  const confirm = await screen.findByRole("alertdialog")
  await user.click(within(confirm).getByRole("button", { name: /^Cancelar cita$/i }))
}

const openDetail = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("button", { name: /Ver cita de Juan Pérez/i }))
  await screen.findByRole("dialog", { name: /Detalle de cita/i })
}

// Exact aria-label for June 1, 2026 at 7 AM
const SLOT_7AM = "Crear cita el lunes, 1 de junio de 2026 de 7 AM - 8 AM"
const SLOT_8AM = "Crear cita el lunes, 1 de junio de 2026 de 8 AM - 9 AM"
const SLOT_9AM = "Crear cita el lunes, 1 de junio de 2026 de 9 AM - 10 AM"

const openNewDialog = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("button", { name: SLOT_7AM }))
  await screen.findByRole("dialog", { name: /Nueva cita/i })
}

// ─────────────────────────────── GLOBAL SETUP ─────────────────────────────────

beforeAll(() => {
  // shouldAdvanceTime: waitFor/findBy* polls avanzan en tiempo real mientras los
  // vi.advanceTimersByTime() manuales disparan debounces inmediatamente.
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date(2026, 5, 1))
})
afterAll(() => vi.useRealTimers())

beforeEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
  vi.setSystemTime(new Date(2026, 5, 1))
  // Radix Dialog sets pointer-events:none on body when open; reset if previous test failed mid-dialog.
  document.body.style.pointerEvents = ""
  vi.spyOn(window, "confirm").mockReturnValue(true)

  mockUsePatientSearchQuery.mockReturnValue({
    patients: DEFAULT_PATIENTS,
    isLoading: false,
    setSearchFilters: vi.fn(),
  })

  mockUsePsychologistSearch.mockReturnValue({
    psychologists: DEFAULT_PSYCHOLOGISTS,
    isLoading: false,
    setDniQuery: vi.fn(),
    setFirstnameQuery: vi.fn(),
    setLastnameQuery: vi.fn(),
  })

  mockUseQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
    const k = queryKey as string[]
    if (k[0] === "appointment-scheduler" && k[1] === "psychologist" && k[2])
      return { data: PSYCH, isLoading: false }
    if (k[0] === "appointment-scheduler" && k[1] === "appointments" && k[2])
      return { data: [EVT_JUAN], isLoading: false, refetch: mockRefetch }
    if (k[0] === "appointment")
      return { data: APPT_DETAIL }
    return { data: undefined, isLoading: false, refetch: mockRefetch }
  })
})

// ══════════════════════════════════════════════════════════════════════════════
//  GRUPO 1 — Grilla de tiles
// ══════════════════════════════════════════════════════════════════════════════

describe("CPF-HU05-CITAS-001 — Grid muestra tiles con cita y tiles disponibles", () => {
  it("tile Juan Pérez visible; tile libre 7AM es botón clicable", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)

    // tile con cita — aria-label único
    expect(screen.getByRole("button", { name: /Ver cita de Juan Pérez/i })).toBeInTheDocument()
    // tile libre
    expect(screen.getByRole("button", { name: SLOT_7AM })).toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-002 — Turno Tarde muestra slots 14-21h", () => {
  it("al clicar Tarde los labels horarios cambian a PM y desaparecen los de AM", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)

    await user.click(screen.getByRole("button", { name: /Tarde/i }))

    // El label de fila "2 PM - 3 PM" aparece en múltiples semanas; basta uno
    expect(screen.getAllByText("2 PM - 3 PM").length).toBeGreaterThan(0)
    // El label de mañana ya no debe estar en la columna de filas
    expect(screen.queryByText("7 AM - 8 AM")).not.toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-003 — Múltiples citas: cada tile muestra su paciente", () => {
  it("Juan Pérez y María López aparecen en tiles distintos", async () => {
    mockUseQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      const k = queryKey as string[]
      if (k[0] === "appointment-scheduler" && k[1] === "appointments" && k[2])
        return { data: [EVT_JUAN, EVT_MARIA], isLoading: false, refetch: mockRefetch }
      if (k[0] === "appointment-scheduler" && k[1] === "psychologist" && k[2])
        return { data: PSYCH, isLoading: false }
      return { data: undefined, isLoading: false, refetch: mockRefetch }
    })

    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)

    expect(screen.getByRole("button", { name: /Ver cita de Juan Pérez/i })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Ver cita de María López/i })).toBeInTheDocument()
  })
})

// ══════════════════════════════════════════════════════════════════════════════
//  GRUPO 2 — Modal Detalle de cita
// ══════════════════════════════════════════════════════════════════════════════

describe("CPF-HU05-CITAS-004 — Clic en tile de cita abre dialog 'Detalle de cita'", () => {
  it("dialog con título 'Detalle de cita' visible tras clic", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openDetail(user)

    expect(screen.getByRole("dialog", { name: /Detalle de cita/i })).toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-005 — Detalle muestra Nombre y DNI del paciente", () => {
  it("muestra 'Juan Pérez' y '11111111' dentro del dialog", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openDetail(user)

    const dialog = screen.getByRole("dialog", { name: /Detalle de cita/i })
    expect(within(dialog).getByText("Juan Pérez")).toBeInTheDocument()
    expect(within(dialog).getByText(/11111111/)).toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-006 — Detalle muestra fecha y rango horario", () => {
  it("muestra '11 am - 12 pm' y 'junio' dentro del dialog", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openDetail(user)

    const dialog = screen.getByRole("dialog", { name: /Detalle de cita/i })
    expect(within(dialog).getByText(/11 am - 12 pm/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/junio/i)).toBeInTheDocument()
  })
})

// ══════════════════════════════════════════════════════════════════════════════
//  GRUPO 3 — Copiar y pegar cita
// ══════════════════════════════════════════════════════════════════════════════

describe("CPF-HU05-CITAS-007 — 'Copiar cita' cierra dialog y muestra banner", () => {
  it("banner 'Cita copiada:' visible y dialog cerrado tras copiar", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openDetail(user)

    await user.click(screen.getByRole("button", { name: /Copiar cita/i }))

    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: /Detalle de cita/i })).not.toBeInTheDocument()
    )
    expect(await screen.findByText(/Cita copiada:/i)).toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-008 — Banner conserva nombre del paciente copiado", () => {
  it("banner contiene 'Juan Pérez'", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openDetail(user)

    await user.click(screen.getByRole("button", { name: /Copiar cita/i }))

    // El banner muestra "Cita copiada: Juan Pérez" como bloque único
    expect(await screen.findByText(/Cita copiada:.*Juan Pérez/i)).toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-009 — Tile libre con cita copiada activa abre 'Pegar cita copiada'", () => {
  it("dialog 'Pegar cita copiada' aparece al clicar tile libre", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openDetail(user)
    await user.click(screen.getByRole("button", { name: /Copiar cita/i }))

    await user.click(screen.getByRole("button", { name: SLOT_8AM }))

    expect(await screen.findByRole("dialog", { name: /Pegar cita copiada/i })).toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-010 — 'Pegar cita' llama createMutation y cierra dialog", () => {
  it("mutación llamada con datos de la cita copiada; dialog cerrado", async () => {
    mockCreateMutateAsync.mockResolvedValue({ id: "appt-new" })
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openDetail(user)
    await user.click(screen.getByRole("button", { name: /Copiar cita/i }))
    await user.click(screen.getByRole("button", { name: SLOT_8AM }))
    await screen.findByRole("dialog", { name: /Pegar cita copiada/i })

    await user.click(screen.getByRole("button", { name: /^Pegar cita$/i }))

    await waitFor(() => expect(mockCreateMutateAsync).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: /Pegar cita copiada/i })).not.toBeInTheDocument()
    )
  })
})

describe("CPF-HU05-CITAS-011 — Tile ocupado con cita copiada activa abre 'Detalle' (no Pegar)", () => {
  it("click sobre tile Juan Pérez con copia activa → dialog Detalle", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openDetail(user)
    await user.click(screen.getByRole("button", { name: /Copiar cita/i }))

    await user.click(screen.getByRole("button", { name: /Ver cita de Juan Pérez/i }))

    expect(await screen.findByRole("dialog", { name: /Detalle de cita/i })).toBeInTheDocument()
    expect(screen.queryByRole("dialog", { name: /Pegar cita copiada/i })).not.toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-012 — Tiles fuera del turno activo no tienen botón de acción", () => {
  it("no hay botón 'Crear cita' para slot 9 PM (fuera del turno mañana)", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)

    expect(screen.queryByRole("button", { name: /Crear cita.*9 pm/i })).not.toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-013 — 'Crear cita nueva' en dialog Pegar abre 'Nueva cita'", () => {
  it("botón 'Crear cita nueva' abre el dialog de nueva cita", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openDetail(user)
    await user.click(screen.getByRole("button", { name: /Copiar cita/i }))
    await user.click(screen.getByRole("button", { name: SLOT_8AM }))
    await screen.findByRole("dialog", { name: /Pegar cita copiada/i })

    await user.click(screen.getByRole("button", { name: /Crear cita nueva/i }))

    expect(await screen.findByRole("dialog", { name: /Nueva cita/i })).toBeInTheDocument()
  })
})

// ══════════════════════════════════════════════════════════════════════════════
//  GRUPO 4 — Búsqueda de paciente en "Nueva cita"
// ══════════════════════════════════════════════════════════════════════════════

describe("CPF-HU05-CITAS-014 — Tile libre sin cita copiada abre 'Nueva cita'", () => {
  it("click en slot libre → dialog 'Nueva cita'", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openNewDialog(user)

    expect(screen.getByRole("dialog", { name: /Nueva cita/i })).toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-015 — Búsqueda por DNI autocompleta campos read-only", () => {
  it("seleccionar paciente rellena Nombre, DNI, Psicólogo y Consultorio como read-only", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openNewDialog(user)

    const dialog = screen.getByRole("dialog", { name: /Nueva cita/i })
    const dniInput = within(dialog).getByPlaceholderText(/Buscar por DNI/i)
    await user.type(dniInput, "11111111")
    vi.advanceTimersByTime(400)

    const option = await within(dialog).findByText(/Juan Pérez.*11111111/i)
    await user.click(option)

    expect(within(dialog).getByDisplayValue("Juan Pérez")).toBeInTheDocument()
    expect(within(dialog).getByDisplayValue("11111111")).toBeInTheDocument()
    expect(within(dialog).getByDisplayValue("Psychologist User")).toBeInTheDocument()
    expect(within(dialog).getByDisplayValue("Consultorio 202")).toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-016 — Búsqueda por Nombre y Apellido autocompleta campos", () => {
  it("cambiar a 'Nombre y Apellido', seleccionar paciente rellena campos", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openNewDialog(user)

    const dialog = screen.getByRole("dialog", { name: /Nueva cita/i })
    const searchTypeSelect = within(dialog).getByRole("combobox")
    await user.click(searchTypeSelect)
    // "Nombre y Apellido" puede aparecer como label y opción; elegir la opción del dropdown
    const options = screen.getAllByText("Nombre y Apellido")
    await user.click(options[options.length - 1])

    const firstnameInput = within(dialog).getByPlaceholderText("Nombre")
    await user.type(firstnameInput, "Juan")
    vi.advanceTimersByTime(400)

    const option = await within(dialog).findByText(/Juan Pérez/i)
    await user.click(option)

    expect(within(dialog).getByDisplayValue("Juan Pérez")).toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-017 — Campos rellenados por búsqueda son read-only", () => {
  it("Nombre y DNI tienen atributo readOnly tras selección", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openNewDialog(user)

    const dialog = screen.getByRole("dialog", { name: /Nueva cita/i })
    const dniInput = within(dialog).getByPlaceholderText(/Buscar por DNI/i)
    await user.type(dniInput, "11111111")
    vi.advanceTimersByTime(400)
    await user.click(await within(dialog).findByText(/Juan Pérez.*11111111/i))

    const readOnlyInputs = within(dialog).getAllByDisplayValue(/Juan Pérez|11111111/)
    readOnlyInputs.forEach((input) => expect(input).toHaveAttribute("readonly"))
  })
})

describe("CPF-HU05-CITAS-018 — DNI no encontrado muestra 'No se encontraron pacientes'", () => {
  it("con lista de pacientes vacía y búsqueda activa muestra mensaje de sin resultados", async () => {
    mockUsePatientSearchQuery.mockReturnValue({
      patients: [],
      isLoading: false,
      setSearchFilters: vi.fn(),
    })

    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openNewDialog(user)

    const dialog = screen.getByRole("dialog", { name: /Nueva cita/i })
    const dniInput = within(dialog).getByPlaceholderText(/Buscar por DNI/i)
    await user.type(dniInput, "99999999")
    vi.advanceTimersByTime(400)
    await user.click(dniInput)

    expect(await screen.findByText(/No se encontraron pacientes/i)).toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-019 — Nombre no encontrado muestra 'No se encontraron pacientes'", () => {
  it("sin resultados para nombre inexistente muestra mensaje", async () => {
    mockUsePatientSearchQuery.mockReturnValue({
      patients: [],
      isLoading: false,
      setSearchFilters: vi.fn(),
    })

    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openNewDialog(user)

    const dialog = screen.getByRole("dialog", { name: /Nueva cita/i })
    const searchTypeSelect = within(dialog).getByRole("combobox")
    await user.click(searchTypeSelect)
    // Hay múltiples nodos con texto "Nombre y Apellido"; tomar el último (opción del dropdown)
    const allNombreOptions = screen.getAllByText("Nombre y Apellido")
    await user.click(allNombreOptions[allNombreOptions.length - 1])

    const firstnameInput = within(dialog).getByPlaceholderText("Nombre")
    await user.type(firstnameInput, "XYZABC")
    vi.advanceTimersByTime(400)
    await user.click(firstnameInput)

    expect(await screen.findByText(/No se encontraron pacientes/i)).toBeInTheDocument()
  })
})

// ══════════════════════════════════════════════════════════════════════════════
//  GRUPO 5 — Cancelar cita
// ══════════════════════════════════════════════════════════════════════════════

describe("CPF-HU05-CITAS-020 — Panel lateral muestra botón de cancelar por cita", () => {
  it("aparece botón 'Cancelar cita de Juan Pérez' en el panel lateral", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)

    expect(screen.getByRole("button", { name: /Cancelar cita de Juan Pérez/i })).toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-021 — Cancelar llama updateMutation con status CANCELED", () => {
  it("mutación recibe { id: 'appt-juan', status: 'CANCELED' }", async () => {
    mockUpdateMutateAsync.mockResolvedValue({ id: "appt-juan", status: "CANCELED" })

    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)

    await cancelAppointment(user, /Juan Pérez/)

    await waitFor(() =>
      expect(mockUpdateMutateAsync).toHaveBeenCalledWith({ id: "appt-juan", status: "CANCELED" })
    )
  })
})

describe("CPF-HU05-CITAS-022 — Tras cancelar se refresca la grilla", () => {
  it("mockRefetch llamado después de cancelar", async () => {
    mockUpdateMutateAsync.mockResolvedValue({ id: "appt-juan", status: "CANCELED" })
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await cancelAppointment(user, /Juan Pérez/)
    await waitFor(() => expect(mockUpdateMutateAsync).toHaveBeenCalled())
    await waitFor(() => expect(mockRefetch).toHaveBeenCalled())
  })
})

// ── Citas canceladas en la grilla ──────────────────────────────────────────────
const EVT_JUAN_CANCELADA = { ...EVT_JUAN, resource: { ...EVT_JUAN.resource, status: "CANCELED" } }
const EVT_MARIA_CANCELADA = { ...EVT_MARIA, resource: { ...EVT_MARIA.resource, status: "CANCELED" } }
const DETALLE_MARIA = {
  ...APPT_DETAIL,
  id: "appt-maria",
  patient: { id: "pat-maria", firstName: "María", lastName: "López", dni: "22222222" },
  startDate: "2026-06-05T13:00:00",
  endDate: "2026-06-05T14:00:00",
  reason: "Seguimiento",
  type: "SOCIAL",
}
const conCitas = (eventos: unknown[], detalles: Record<string, unknown>) =>
  mockUseQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
    const k = queryKey as string[]
    if (k[0] === "appointment-scheduler" && k[1] === "psychologist" && k[2]) return { data: PSYCH, isLoading: false }
    if (k[0] === "appointment-scheduler" && k[1] === "appointments" && k[2]) return { data: eventos, isLoading: false, refetch: mockRefetch }
    if (k[0] === "appointment") return { data: k[1] ? detalles[k[1]] : undefined }
    return { data: undefined, isLoading: false, refetch: mockRefetch }
  })

describe("CPF-HU05-CITAS-022 — El tile de una cita cancelada sigue ocupado y no admite pegar otra cita", () => {
  it("con una cita copiada, clicar el tile cancelado abre su detalle (no 'Pegar cita copiada')", async () => {
    conCitas([EVT_JUAN_CANCELADA, EVT_MARIA], { "appt-juan": { ...APPT_DETAIL, status: "CANCELED" }, "appt-maria": DETALLE_MARIA })
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await user.click(screen.getByRole("button", { name: /Ver cita de María López/i }))
    const detalle = await screen.findByRole("dialog", { name: /Detalle de cita/i })
    await user.click(within(detalle).getByRole("button", { name: /Copiar cita/i }))
    await screen.findByText(/Cita copiada:/)
    await user.click(screen.getByRole("button", { name: /Ver cita de Juan Pérez/i }))
    const otro = await screen.findByRole("dialog", { name: /Detalle de cita/i })
    expect(within(otro).getByText("Cancelada")).toBeInTheDocument()
    expect(screen.queryByRole("dialog", { name: /Pegar cita copiada/i })).toBeNull()
  })
})

describe("CPF-HU05-CITAS-023 / CPF-HU05-CITAS-024 — El detalle de una cita cancelada muestra el estado y conserva los datos", () => {
  it("dialog con 'Cancelada', paciente, DNI, motivo y tipo originales; sin 'Copiar cita'", async () => {
    conCitas([EVT_JUAN_CANCELADA], { "appt-juan": { ...APPT_DETAIL, status: "CANCELED" } })
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openDetail(user)
    const d = screen.getByRole("dialog", { name: /Detalle de cita/i })
    expect(within(d).getByText("Cancelada")).toBeInTheDocument()
    expect(within(d).getByText(/Juan Pérez/)).toBeInTheDocument()
    expect(within(d).getByText(/11111111/)).toBeInTheDocument()
    expect(within(d).getByText("Consulta inicial")).toBeInTheDocument()
    expect(within(d).getByText(/Particular/i)).toBeInTheDocument()
    expect(within(d).queryByRole("button", { name: /Copiar cita/i })).toBeNull()
  })
})

describe("CPF-HU05-CITAS-025 — Varias citas canceladas siguen visibles como canceladas", () => {
  it("ambos tiles permanecen y el panel marca cada una como 'Cancelada'", async () => {
    conCitas([EVT_JUAN_CANCELADA, EVT_MARIA_CANCELADA], {})
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    expect(screen.getByRole("button", { name: /Ver cita de Juan Pérez/i })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Ver cita de María López/i })).toBeInTheDocument()
    expect(screen.getAllByText("Cancelada").length).toBeGreaterThanOrEqual(2)
    expect(screen.queryByRole("button", { name: /Cancelar cita de/i })).toBeNull()
  })
})

describe("CPF-HU05-CITAS-020 — Dialog Detalle tiene botones 'Copiar cita' y 'Cerrar'", () => {
  it("ambos botones presentes dentro del dialog", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openDetail(user)

    const dialog = screen.getByRole("dialog", { name: /Detalle de cita/i })
    expect(within(dialog).getByRole("button", { name: /Copiar cita/i })).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: /Cerrar/i })).toBeInTheDocument()
  })
})

describe("CPF-HU05-CITAS-006 — Detalle muestra motivo y tipo de la cita", () => {
  it("muestra 'Consulta inicial' y 'Particular' en el dialog", async () => {
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openDetail(user)

    const dialog = screen.getByRole("dialog", { name: /Detalle de cita/i })
    expect(within(dialog).getByText("Consulta inicial")).toBeInTheDocument()
    expect(within(dialog).getByText(/Particular/i)).toBeInTheDocument()
  })
})

// ══════════════════════════════════════════════════════════════════════════════
//  GRUPO 6 — Flujos completos
// ══════════════════════════════════════════════════════════════════════════════

describe("CPF-HU05-CITAS-025 — Cancelar dos citas llama la mutación dos veces", () => {
  it("updateMutation llamada exactamente dos veces", async () => {
    mockUpdateMutateAsync.mockResolvedValue({})
    mockUseQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      const k = queryKey as string[]
      if (k[0] === "appointment-scheduler" && k[1] === "appointments" && k[2])
        return { data: [EVT_JUAN, EVT_MARIA], isLoading: false, refetch: mockRefetch }
      if (k[0] === "appointment-scheduler" && k[1] === "psychologist" && k[2])
        return { data: PSYCH, isLoading: false }
      return { data: undefined, isLoading: false, refetch: mockRefetch }
    })

    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)

    await cancelAppointment(user, /Juan Pérez/)
    await cancelAppointment(user, /María López/)

    await waitFor(() => expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(2))
  })
})

describe("CPF-HU05-CITAS-026 — Crear cita nueva desde dialog Pegar con tipo SOCIAL", () => {
  it("createMutation recibe { type: 'SOCIAL', reason: 'Seguimiento' }", async () => {
    mockCreateMutateAsync.mockResolvedValue({ id: "appt-new" })
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)
    await openDetail(user)
    await user.click(screen.getByRole("button", { name: /Copiar cita/i }))
    await user.click(screen.getByRole("button", { name: SLOT_8AM }))
    await screen.findByRole("dialog", { name: /Pegar cita copiada/i })
    await user.click(screen.getByRole("button", { name: /Crear cita nueva/i }))

    const dialog = await screen.findByRole("dialog", { name: /Nueva cita/i })

    // El formulario requiere paciente; seleccionarlo por DNI
    const dniInput = within(dialog).getByPlaceholderText(/Buscar por DNI/i)
    await user.type(dniInput, "11111111")
    vi.advanceTimersByTime(400)
    await user.click(await within(dialog).findByText(/Juan Pérez.*11111111/i))

    await user.type(within(dialog).getByPlaceholderText(/Evaluación de seguimiento/i), "Seguimiento")
    await user.click(within(dialog).getByRole("radio", { name: /Caso social/i }))
    await user.click(within(dialog).getByRole("button", { name: /Agendar/i }))

    await waitFor(() =>
      expect(mockCreateMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ type: "SOCIAL", reason: "Seguimiento" })
      )
    )
  })
})

describe("CPF-HU05-CITAS-027 — Crear segunda cita en slot diferente para Juan Pérez", () => {
  it("createMutation recibe patientId y reason correctos para slot 9 AM", async () => {
    mockCreateMutateAsync.mockResolvedValue({ id: "appt-2" })
    const user = mkUser()
    await renderScheduler()
    await selectPsychologist(user)

    await user.click(screen.getByRole("button", { name: SLOT_9AM }))
    const dialog = await screen.findByRole("dialog", { name: /Nueva cita/i })

    const dniInput = within(dialog).getByPlaceholderText(/Buscar por DNI/i)
    await user.type(dniInput, "11111111")
    vi.advanceTimersByTime(400)
    await user.click(await within(dialog).findByText(/Juan Pérez/i))

    await user.type(within(dialog).getByPlaceholderText(/Evaluación de seguimiento/i), "Evaluación")
    await user.click(within(dialog).getByRole("button", { name: /Agendar/i }))

    await waitFor(() =>
      expect(mockCreateMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ patientId: "pat-juan", reason: "Evaluación" })
      )
    )
  })
})
