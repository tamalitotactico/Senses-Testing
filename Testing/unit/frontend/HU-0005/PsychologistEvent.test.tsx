import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import type { Event } from "react-big-calendar"
import { PsychologistEvent } from "@/features/schedules/components/PsychologistEvent"

/**
 * Catálogo de Pruebas — HU-0005
 * Render del evento dentro de la matriz/calendario (panel HU5).
 * Verifica qué dato se muestra según el tipo de vista (psicólogo vs oficina).
 */
const event = {
  title: "Consulta",
  start: new Date(),
  end: new Date(),
  resource: {
    officeName: "Consultorio 1",
    psychologistName: "María Gómez",
    patientName: "Ana García",
  },
} as unknown as Event

describe("PsychologistEvent", () => {
  it("TCN-PE-CIT-ADM-035 — vista 'psychologist': muestra el consultorio y el paciente", () => {
    render(<PsychologistEvent event={event} type="psychologist" />)
    expect(screen.getByText("Consultorio 1")).toBeInTheDocument()
    expect(screen.getByText("Ana García")).toBeInTheDocument()
    expect(screen.queryByText("María Gómez")).not.toBeInTheDocument()
  })

  it("TCN-PE-CIT-ADM-036 — vista 'office': muestra el psicólogo y el paciente", () => {
    render(<PsychologistEvent event={event} type="office" />)
    expect(screen.getByText("María Gómez")).toBeInTheDocument()
    expect(screen.getByText("Ana García")).toBeInTheDocument()
    expect(screen.queryByText("Consultorio 1")).not.toBeInTheDocument()
  })
})
