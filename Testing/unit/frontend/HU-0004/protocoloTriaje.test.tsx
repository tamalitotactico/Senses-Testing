import { describe, it, expect, vi } from "vitest"
import { render, screen, fireEvent, within } from "@testing-library/react"
import { FormFillerModal } from "@/features/my-appointments/components/FormFillerModal"

/**
 * Catálogo de Pruebas — HU-0004 · Módulo B: validación del protocolo de Triaje en pantalla.
 * El backend guarda responseData sin validar los campos: las reglas las aplica este formulario
 * (FormFillerModal, el que usa el psicólogo en la cita). Plantilla de Triaje del libro:
 * motivo (texto, obligatorio), duración en días (número, obligatorio), fecha de inicio (fecha),
 * nivel de síntoma (lista: Leve/Moderado/Severo, obligatorio) y nivel de ansiedad (escala 1–10).
 */
const TRIAJE = [
  {
    id: "s1",
    title: "Triaje",
    order: 0,
    subsections: [],
    fields: [
      { id: "motivo", label: "Motivo de consulta", type: "TEXTAREA", required: true, order: 0 },
      { id: "duracion", label: "Duración síntomas (días)", type: "NUMBER", required: true, order: 1 },
      { id: "inicio", label: "Fecha de inicio", type: "DATE", required: false, order: 2 },
      { id: "nivel", label: "Nivel de síntoma", type: "SELECT", required: true, order: 3, options: ["Leve", "Moderado", "Severo"] },
      { id: "ansiedad", label: "Nivel de ansiedad", type: "SCALE", required: false, order: 4, scaleMin: 1, scaleMax: 10 },
    ],
  },
]

function montar() {
  const onSave = vi.fn(async () => undefined)
  render(<FormFillerModal isOpen handleClose={() => {}} formTemplateName="Triaje" fieldsSchema={TRIAJE as never} patientDni="12345678" onSave={onSave} />)
  return onSave
}
const valido = () => {
  fireEvent.change(screen.getByLabelText(/Motivo de consulta/), { target: { value: "Dolor de cabeza frecuente" } })
  fireEvent.change(screen.getByLabelText(/Duración síntomas/), { target: { value: "5" } })
}
const elegirNivel = async (opcion: string) => {
  const campo = screen.getByText("Nivel de síntoma").closest("div")!
  const select = campo.querySelector("select")
  if (select) fireEvent.change(select, { target: { value: opcion } })
  else fireEvent.click(within(campo).getByText(opcion))
}
const guardar = () => fireEvent.click(screen.getByRole("button", { name: /Guardar Respuestas/ }))

describe("HU-0004 — Protocolo de Triaje en pantalla (B)", () => {
  it("CPF-HU04-PROT-002 — motivo de consulta vacío: no se guarda (CA1)", async () => {
    const onSave = montar()
    fireEvent.change(screen.getByLabelText(/Duración síntomas/), { target: { value: "5" } })
    await elegirNivel("Moderado")
    guardar()
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getAllByText("Este campo es obligatorio.").length).toBeGreaterThan(0)
  })

  it("CPF-HU04-PROT-005 — duración de síntomas vacía: no se guarda (CA1)", async () => {
    const onSave = montar()
    fireEvent.change(screen.getByLabelText(/Motivo de consulta/), { target: { value: "x" } })
    await elegirNivel("Moderado")
    guardar()
    expect(onSave).not.toHaveBeenCalled()
  })

  it("CPF-HU04-PROT-006 — duración alfanumérica: el campo no la acepta (CA1)", () => {
    montar()
    const duracion = screen.getByLabelText(/Duración síntomas/) as HTMLInputElement
    fireEvent.change(duracion, { target: { value: "abc" } })
    expect(duracion.value).toBe("")
  })

  it("CPF-HU04-PROT-007 — duración negativa: se rechaza (CA1)", async () => {
    const onSave = montar()
    valido()
    fireEvent.change(screen.getByLabelText(/Duración síntomas/), { target: { value: "-1" } })
    await elegirNivel("Moderado")
    guardar()
    expect(onSave, "se guardó una duración de -1 días").not.toHaveBeenCalled()
  })

  it("CPF-HU04-PROT-011 — una fecha con formato inválido no se acepta (CA1)", () => {
    montar()
    const fecha = screen.getByLabelText(/Fecha de inicio/) as HTMLInputElement
    fireEvent.change(fecha, { target: { value: "32/13/2026" } })
    expect(fecha.value).toBe("")
  })

  it("CPF-HU04-PROT-013 — nivel de síntoma sin seleccionar: no se guarda (CA1)", () => {
    const onSave = montar()
    valido()
    guardar()
    expect(onSave).not.toHaveBeenCalled()
  })

  it("CPF-HU04-PROT-014 — un nivel fuera del catálogo no se puede elegir (CA1)", () => {
    montar()
    const campo = screen.getByText("Nivel de síntoma").closest("div")!
    expect(within(campo).queryByText("Extremo")).toBeNull()
    expect(within(campo).getAllByText(/^(Leve|Moderado|Severo)$/).length).toBe(3)
  })

  it("CPF-HU04-PROT-018 / CPF-HU04-PROT-023 / CPF-HU04-PROT-024 — la escala de ansiedad solo ofrece 1 a 10 (CA1)", () => {
    montar()
    const campo = screen.getByText("Nivel de ansiedad").closest("div")!
    const valores = within(campo).getAllByRole("button").map((b) => b.textContent?.trim())
    expect(valores).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"])
  })

  it("CPF-HU04-PROT-001 / CPF-HU04-PROT-004 / CPF-HU04-PROT-012 / CPF-HU04-PROT-022 — un protocolo completo se guarda con sus respuestas (CA1, CA2)", async () => {
    const onSave = montar()
    valido()
    await elegirNivel("Moderado")
    fireEvent.click(within(screen.getByText("Nivel de ansiedad").closest("div")!).getByRole("button", { name: "10" }))
    guardar()
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    expect(onSave.mock.calls[0][0]).toMatchObject({ motivo: "Dolor de cabeza frecuente", duracion: 5, nivel: "Moderado", ansiedad: 10 })
  })
})
