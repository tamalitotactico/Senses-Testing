import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import type { Event } from "react-big-calendar"
import { useBigCalendar } from "@/features/schedules/hooks/useBigCalendar"

/**
 * Catálogo de Pruebas — HU-0005
 * Render de la matriz interactiva (calendario) — panel HU5.
 */
interface HostProps {
  events: Event[]
  type: "psychologist" | "office"
  workSchedule?: Array<{ day?: string; startTime?: string; endTime?: string }>
}

const Host = ({ events, type, workSchedule }: HostProps) => {
  const { AppointmentCalendar } = useBigCalendar({
    events,
    setSheetOpen: vi.fn(),
    type,
    workSchedule,
  })
  return <AppointmentCalendar />
}

const today = new Date()
const sampleEvents = [
  {
    title: "Consulta",
    start: today,
    end: new Date(today.getTime() + 60 * 60 * 1000),
    resource: {
      officeName: "Consultorio 1",
      psychologistName: "María Gómez",
      patientName: "Ana García",
    },
  },
] as unknown as Event[]

describe("useBigCalendar — render de la matriz", () => {
  it("TCN-PE-CIT-ADM-037 — monta el calendario con la barra en español", () => {
    render(<Host events={[]} type="office" />)
    expect(screen.getByText("Hoy")).toBeInTheDocument()
    expect(screen.getByText("Mes")).toBeInTheDocument()
    expect(screen.getByText("Semana")).toBeInTheDocument()
    expect(screen.getByText("Día")).toBeInTheDocument()
  })

  it("TCN-PE-CIT-ADM-038 — pinta las citas como eventos en la matriz", () => {
    render(<Host events={sampleEvents} type="office" />)
    expect(screen.getByText("Ana García")).toBeInTheDocument()
    expect(screen.getByText("María Gómez")).toBeInTheDocument()
  })
})
