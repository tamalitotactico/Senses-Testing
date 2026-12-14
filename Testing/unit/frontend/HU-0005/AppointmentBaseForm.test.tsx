import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import {
  appointmentFormSchema,
  type AppointmentFormSchema,
} from "@/shared/interfaces/forms/AppointmentFormSchema"
import { AppointmentBaseForm, type FormMode } from "@/features/appointments/components/AppointmentBaseForm"

/**
 * Catálogo de Pruebas — HU-0005
 * Pruebas de componente del formulario de cita (AppointmentBaseForm).
 * Se mockea SiteHeader porque depende de SidebarProvider (irrelevante aquí).
 */
vi.mock("@/shared/components/SiteHeader", () => ({
  SiteHeader: ({ title }: { title: string }) => <header>{title}</header>,
}))

const FUTURE_DATE = "2030-01-01"

const validValues: AppointmentFormSchema = {
  patientId: "patient-1",
  date: FUTURE_DATE,
  startTime: "09:00",
  endTime: "10:00",
  psychologistId: "psych-1",
  officeId: "office-1",
  reason: "Evaluación inicial",
  typeId: "PARTICULAR",
}

interface HostProps {
  mode: FormMode
  onSave: (data: AppointmentFormSchema) => void
  defaultValues?: Partial<AppointmentFormSchema>
  appointmentStatus?: "PENDING" | "CANCELED" | "DONE" | "IN_PROGRESS"
  onCancel?: () => void
}

const Host = ({ mode, onSave, defaultValues, appointmentStatus, onCancel = () => {} }: HostProps) => {
  const form = useForm<AppointmentFormSchema>({
    resolver: zodResolver(appointmentFormSchema),
    defaultValues: {
      patientId: "",
      date: "",
      startTime: "",
      endTime: "",
      psychologistId: "",
      officeId: "",
      reason: "",
      typeId: "PARTICULAR",
      ...defaultValues,
    },
  })

  return (
    <AppointmentBaseForm
      mode={mode}
      form={form}
      onSave={onSave}
      onCancel={onCancel}
      loading={false}
      onPatientSearch={() => {}}
      onPsychologistSearch={() => {}}
      onOfficeSearch={() => {}}
      patientOptions={[]}
      psychologistOptions={[]}
      officeOptions={[]}
      assignedOffice={
        defaultValues?.officeId
          ? { id: "office-1", name: "Consultorio 1", location: "Av. Lima 123" }
          : null
      }
      appointmentStatus={appointmentStatus}
    />
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe("AppointmentBaseForm — render por modo", () => {
  it("modo create: muestra título y botón 'Crear cita'", () => {
    render(<Host mode="create" onSave={vi.fn()} />)
    expect(screen.getByText("Crear nueva cita")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Crear cita/i })).toBeInTheDocument()
  })

  it("modo edit: muestra título y botón 'Guardar cambios'", () => {
    render(<Host mode="edit" onSave={vi.fn()} defaultValues={validValues} />)
    expect(screen.getByText("Editar cita")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Guardar cambios/i })).toBeInTheDocument()
  })

  it("modo view: muestra título 'Detalle de cita' y botón 'Volver'", () => {
    render(<Host mode="view" onSave={vi.fn()} defaultValues={validValues} />)
    expect(screen.getByText("Detalle de cita")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Volver/i })).toBeInTheDocument()
  })
})

describe("AppointmentBaseForm — validación en pantalla (envío inválido)", () => {
  it("envío de formulario vacío muestra mensajes de error y NO llama onSave", async () => {
    const user = userEvent.setup()
    const onSave = vi.fn()
    render(<Host mode="create" onSave={onSave} />)

    await user.click(screen.getByRole("button", { name: /Crear cita/i }))

    expect(await screen.findByText("Debe seleccionar un paciente")).toBeInTheDocument()
    expect(screen.getByText("Debe seleccionar un psicólogo")).toBeInTheDocument()
    expect(screen.getByText("El motivo es requerido")).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()
  })

  it("TCN-PE-CIT-ADM-007: hora de fin igual a inicio muestra error y NO llama onSave", async () => {
    const user = userEvent.setup()
    const onSave = vi.fn()
    render(
      <Host mode="create" onSave={onSave} defaultValues={{ ...validValues, startTime: "09:00", endTime: "09:00" }} />
    )

    await user.click(screen.getByRole("button", { name: /Crear cita/i }))

    expect(await screen.findByText("La hora de fin debe ser posterior a la hora de inicio")).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()
  })
})

describe("AppointmentBaseForm — envío válido", () => {
  it("con datos válidos llama onSave una vez", async () => {
    const user = userEvent.setup()
    const onSave = vi.fn()
    render(<Host mode="create" onSave={onSave} defaultValues={validValues} />)

    await user.click(screen.getByRole("button", { name: /Crear cita/i }))

    expect(onSave).toHaveBeenCalledTimes(1)
  })
})

describe("AppointmentBaseForm — búsqueda del psicólogo por DNI", () => {
  const PSICOLOGOS = [{ id: "psych-1", firstName: "Psychologist", lastName: "User", dni: "00000003" }]
  const SearchHost = ({ onSearch }: { onSearch: (q: string) => void }) => {
    const form = useForm<AppointmentFormSchema>({ resolver: zodResolver(appointmentFormSchema), defaultValues: { typeId: "PARTICULAR" } })
    return (
      <AppointmentBaseForm
        mode="create"
        form={form}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        loading={false}
        onPatientSearch={() => {}}
        onPsychologistSearch={onSearch}
        onOfficeSearch={() => {}}
        patientOptions={[]}
        psychologistOptions={PSICOLOGOS as never}
        officeOptions={[]}
        assignedOffice={null}
      />
    )
  }

  it("TCN-PE-CIT-ADM-001 — un DNI numérico se acepta, se busca y aparece la opción 'Nombre - DNI'", async () => {
    const user = userEvent.setup()
    const onSearch = vi.fn()
    render(<SearchHost onSearch={onSearch} />)
    const campo = screen.getByLabelText("Psicólogo a cargo")
    await user.click(campo)
    await user.type(campo, "00000003")
    await vi.waitFor(() => expect(onSearch).toHaveBeenCalledWith("00000003"))
    expect(screen.getByText("Psychologist User - DNI: 00000003")).toBeInTheDocument()
  })

  it("TCN-PE-CIT-ADM-002 — un texto no numérico no rompe la búsqueda: se usa para filtrar por nombre", async () => {
    const user = userEvent.setup()
    const onSearch = vi.fn()
    render(<SearchHost onSearch={onSearch} />)
    const campo = screen.getByLabelText("Psicólogo a cargo")
    await user.click(campo)
    await user.type(campo, "abc")
    await vi.waitFor(() => expect(onSearch).toHaveBeenCalledWith("abc"))
  })
})
