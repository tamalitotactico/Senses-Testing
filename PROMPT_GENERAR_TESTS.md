# Referencia para generar tests — AppointmentScheduler (HU-0005)

## Stack
Vitest 4 + React Testing Library + userEvent. Fake timers (`vi.useFakeTimers`). No MSW (todos los módulos mockeados).

## Archivo destino
`Senses/frontend_project_centropsicologico_pisw2025-main/src/features/appointments/components/AppointmentScheduler.test.tsx`

## Imports requeridos
```ts
import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from "vitest"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
```

## Patrón de mocks (obligatorio)

```ts
const { mockUseQuery, mockCreateMutateAsync, mockUpdateMutateAsync,
        mockRefetch, mockShowAlert } = vi.hoisted(() => ({
  mockUseQuery: vi.fn(),
  mockCreateMutateAsync: vi.fn(),
  mockUpdateMutateAsync: vi.fn(),
  mockRefetch: vi.fn().mockResolvedValue(undefined),
  mockShowAlert: vi.fn(),
}))

vi.mock("@tanstack/react-query", async () => {
  const actual = await vi.importActual("@tanstack/react-query")
  return { ...actual, useQuery: mockUseQuery }
})
vi.mock("@/features/systemUsers/api/systemUsersApi", () => ({ getUserByIdApi: vi.fn() }))
vi.mock("@/features/schedules/api/schedulesApi", () => ({ getAppointmentEventsByPsychologistApi: vi.fn() }))
vi.mock("../api/appointmentsApi", () => ({ getAppointmentByIdApi: vi.fn() }))
vi.mock("../hooks/useAppointmentMutations", () => ({
  useCreateAppointment: () => ({ mutateAsync: mockCreateMutateAsync, isPending: false }),
  useUpdateAppointmentStatus: () => ({ mutateAsync: mockUpdateMutateAsync }),
}))
vi.mock("@/features/patients/hooks", () => ({
  usePatientSearchQuery: () => ({
    patients: [{ id:"pat-juan", firstName:"Juan", lastName:"Pérez", dni:"11111111" }],
    isLoading: false, setSearchFilters: vi.fn(),
  }),
}))
vi.mock("@/features/systemUsers/hooks", () => ({
  usePsychologistSearchByNameQuery: () => ({
    psychologists: [{ id:"psych-1", firstName:"Psychologist", lastName:"User", dni:"00000003" }],
    isLoading: false, setDniQuery: vi.fn(), setFirstnameQuery: vi.fn(), setLastnameQuery: vi.fn(),
  }),
}))
vi.mock("@/shared/hooks/useAlert", () => ({ useAlert: () => ({ showAlert: mockShowAlert }) }))
```

## Setup por defecto (beforeAll / beforeEach)

```ts
beforeAll(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 5, 1)) // Lunes 1 jun 2026
})
afterAll(() => vi.useRealTimers())

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(window, "confirm").mockReturnValue(true)
  mockUseQuery.mockImplementation(({ queryKey }) => {
    if (queryKey[0]==="appointment-scheduler" && queryKey[1]==="psychologist" && queryKey[2])
      return { data: PSYCH, isLoading: false }
    if (queryKey[0]==="appointment-scheduler" && queryKey[1]==="appointments" && queryKey[2])
      return { data: [EVT_JUAN], isLoading: false, refetch: mockRefetch }
    if (queryKey[0]==="appointment")
      return { data: APPT_DETAIL }
    return { data: undefined, isLoading: false, refetch: mockRefetch }
  })
})
```

## Fixtures

```ts
const PSYCH = {
  id: "psych-1", firstName: "Psychologist", lastName: "User", dni: "00000003",
  workSchedule: [
    { day:"MONDAY", startTime:"07:00", endTime:"14:00",
      officeId:"office-202", office:{ id:"office-202", name:"Consultorio 202" } },
    { day:"FRIDAY", startTime:"07:00", endTime:"14:00",
      officeId:"office-202", office:{ id:"office-202", name:"Consultorio 202" } },
  ],
}

const EVT_JUAN = {
  title: "Consulta inicial",
  startDate: "2026-06-01T11:00:00",
  endDate: "2026-06-01T12:00:00",
  resource: { id:"appt-juan", patientName:"Juan Pérez", psychologistName:"Psychologist User",
    officeName:"Consultorio 202", status:"PENDING", type:"PARTICULAR" },
}

const APPT_DETAIL = {
  id: "appt-juan",
  patient: { id:"pat-juan", firstName:"Juan", lastName:"Pérez", dni:"11111111" },
  user: { firstName:"Psychologist", lastName:"User" },
  office: { name:"Consultorio 202" },
  startDate: "2026-06-01T11:00:00", endDate: "2026-06-01T12:00:00",
  reason: "Consulta inicial", type: "PARTICULAR", status: "PENDING",
}
```

## Render + helpers

```ts
const renderScheduler = async () => {
  const { AppointmentScheduler } = await import("./AppointmentScheduler")
  return render(<AppointmentScheduler />)
}

// Simula selección de psicólogo via NAME search dropdown
const selectPsychologist = async (user) => {
  await user.type(screen.getByPlaceholderText("Nombre"), "P")
  vi.advanceTimersByTime(350)
  await user.click(await screen.findByText("Psychologist User - DNI: 00000003"))
}

// Abre dialog Detalle (requiere psychologist ya seleccionado)
const openDetail = async (user) => {
  await user.click(screen.getByRole("button", { name: /Ver cita de Juan Pérez/i }))
  await screen.findByRole("dialog", { name: /Detalle de cita/i })
}

// Abre dialog Nueva cita (slot 7 AM libre, requiere psychologist ya seleccionado)
const openNewDialog = async (user) => {
  await user.click(screen.getByRole("button", { name: /Crear cita el lunes.*7 am - 8 am/i }))
  await screen.findByRole("dialog", { name: /Nueva cita/i })
}
```

## Selectores clave del componente

| Elemento | Selector |
|---|---|
| Tile con cita Juan | `getByRole("button", { name: /Ver cita de Juan Pérez/i })` |
| Tile disponible 7AM | `getByRole("button", { name: /Crear cita el lunes.*7 am - 8 am/i })` |
| Dialog detalle | `getByRole("dialog", { name: /Detalle de cita/i })` |
| Dialog nueva cita | `getByRole("dialog", { name: /Nueva cita/i })` |
| Dialog pegar cita | `getByRole("dialog", { name: /Pegar cita copiada/i })` |
| Btn copiar | `getByRole("button", { name: /Copiar cita/i })` |
| Btn cancelar lateral | `getByRole("button", { name: /Cancelar cita de Juan Pérez/i })` |
| Input DNI búsqueda | `getByPlaceholderText(/Buscar por DNI/i)` |
| Input nombre psicólogo | `getByPlaceholderText("Nombre")` |
| Radio Caso social | `getByRole("radio", { name: /Caso social/i })` |
| Btn agendar | `getByRole("button", { name: /Agendar/i })` |
| Turno tarde | `getByRole("button", { name: /Tarde/i })` |

## Comportamientos documentados

| # | Comportamiento | Acción |
|---|---|---|
| 001 | Grid muestra tiles cita (oscuro) y tiles libres (clicables) | selectPsychologist → ver texto paciente y btn disponible |
| 002 | Turno Tarde activa slots 14-21h | click Tarde → ver "2 PM - 3 PM", no "7 AM - 8 AM" |
| 003 | Varios pacientes: cada uno en su tile | mockear EVT_JUAN + EVT_MARIA en appointments query |
| 004 | Click tile cita → dialog "Detalle de cita" | openDetail |
| 005 | Detalle muestra nombre y DNI del paciente | within(dialog).getByText |
| 006 | Detalle muestra hora y fecha | /11 am - 12 pm/i + /junio/i |
| 007 | "Copiar cita" cierra dialog + banner "Cita copiada:" | click Copiar → dialog gone + findByText |
| 008 | Banner conserva nombre del paciente copiado | findByText /Juan Pérez/ |
| 009 | Tile libre con cita copiada activa → dialog Pegar | copy → click tile libre → findByRole Pegar |
| 010 | "Pegar cita" llama createMutation y cierra dialog | expect mockCreate called, dialog gone |
| 011 | Tile ocupado con cita copiada → abre Detalle (no Pegar) | openDetail en Juan Pérez |
| 012 | Tiles fuera de turno no tienen btn (status empty/unavailable) | queryByRole button no existe en horario incorrecto |
| 013 | "Crear cita nueva" en PasteDialog → dialog Nueva cita | click "Crear cita nueva" → findByRole "Nueva cita" |
| 014 | Tile libre sin copia → dialog "Nueva cita" | openNewDialog |
| 015 | Búsqueda DNI autocompleta campos read-only | type DNI → click opción → getByDisplayValue |
| 016 | Búsqueda Nombre+Apellido autocompleta campos | cambiar combobox → type → click opción |
| 017 | Campos rellenados por búsqueda tienen atributo readonly | toHaveAttribute("readonly") |
| 018 | DNI sin resultados → "No se encontraron pacientes" | mockear patients:[] |
| 019 | Nombre sin resultados → "No se encontraron pacientes" | ídem |
| 020 | Panel lateral muestra btn cancelar por paciente | getByRole "Cancelar cita de Juan Pérez" |
| 021 | Cancelar llama updateAppointmentStatus con CANCELED | expect mockUpdate called con { id, status:"CANCELED" } |
| 022 | Tras cancelar + refetch vacío, tile desaparece (**código actual** filtra CANCELED) | mockRefetch → queryByRole → not in doc |
| 023 | Dialog Detalle muestra btns "Copiar cita" y "Cerrar" | within(dialog).getByRole |
| 024 | Detalle muestra motivo y tipo | getByText "Consulta inicial", /Particular/i |
| 025 | Cancelar 2 citas → updateMutation llamada 2 veces | toHaveBeenCalledTimes(2) |
| 026 | Crear desde PasteDialog con tipo SOCIAL | mockCreate + expect called con { type:"SOCIAL" } |
| 027 | Crear cita nueva en slot diferente | type "11111111" → click paciente → type motivo → Agendar |

## Nota sobre spec vs implementación

**Test 021-022**: El catálogo (spec) dice que el tile de una cita cancelada "permanece ocupado". La implementación actual FILTRA `status !== "CANCELED"`, por lo que el tile **desaparece** tras el refetch. Los tests automáticos verifican el comportamiento real, no el del spec.

## Flags de debounce

El componente usa `setTimeout(fn, 300)` para disparar búsquedas. Con `vi.useFakeTimers()`:
```ts
await user.type(input, "texto")
vi.advanceTimersByTime(350)
const option = await screen.findByText("resultado")
```

## Configuración jsdom requerida (ya en setup.ts)
- ResizeObserverStub (Radix UI)
- window.matchMedia mock
- Element.prototype.scrollIntoView
- Element.prototype.hasPointerCapture / releasePointerCapture


# Test HU 5 
npx vitest run AppointmentScheduler

