import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"

/**
 * Catálogo de Pruebas — HU-0007 · Módulo A (corrección de datos del cliente): EditIncomeModal real.
 * Se reemplaza solo la mutación que envía la solicitud de corrección.
 */
const mutation = vi.hoisted(() => ({ mutateAsync: vi.fn(async () => ({})), isPending: false }))
vi.mock("@/features/ingresos/hooks/useIngresosMutations", () => ({ useCreateChangeRequest: () => mutation }))
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }) }))

import { EditIncomeModal } from "@/features/ingresos/components/EditIncomeModal"

const RECIBO = { id: "inc-1", series: "B001", number: 12, client: "Juan Pérez", clientDni: "12345678", phone: "987654321", patient: "Juan Pérez", total: 100 }
const montar = () => render(<EditIncomeModal receipt={RECIBO as never} open onClose={() => {}} />)
const campo = (etiqueta: string) => screen.getByText(etiqueta, { selector: "label" }).parentElement!.querySelector("input")!
const escribir = (etiqueta: string, valor: string) => fireEvent.change(campo(etiqueta), { target: { value: valor } })
const guardar = () => fireEvent.click(screen.getByRole("button", { name: "Guardar" }))
const enviado = () => mutation.mutateAsync.mock.calls.length > 0
const motivoEnviado = () => (mutation.mutateAsync.mock.calls.at(-1) as unknown as [{ payload: { reason: string } }])[0].payload.reason

describe("HU-0007 — Corrección de datos del cliente (A)", () => {
  beforeEach(() => mutation.mutateAsync.mockClear())

  it.each([
    ["CPF-HU07-COR-001", "Nombre del cliente", "María José García López"],
    ["CPF-HU07-COR-005", "Documento", "87654321"],
    ["CPF-HU07-COR-010", "Teléfono", "912345678"],
  ])("%s — %s válido: genera la solicitud de corrección", (_id, etiqueta, valor) => {
    montar()
    escribir(etiqueta, valor)
    guardar()
    expect(enviado()).toBe(true)
  })

  it.each([
    ["CPF-HU07-COR-002", "Nombre del cliente", "María@2024!!!"],
    ["CPF-HU07-COR-003", "Nombre del cliente", "A".repeat(1000)],
    ["CPF-HU07-COR-004", "Nombre del cliente", ""],
    ["CPF-HU07-COR-006", "Documento", "ABC12345"],
    ["CPF-HU07-COR-007", "Documento", "12345@67"],
    ["CPF-HU07-COR-008", "Documento", "1234567"],
    ["CPF-HU07-COR-009", "Documento", ""],
    ["CPF-HU07-COR-011", "Teléfono", "12345"],
    ["CPF-HU07-COR-012", "Teléfono", "ABC+123!!"],
    ["CPF-HU07-COR-013", "Teléfono", "1234567890123"],
    ["CPF-HU07-COR-014", "Teléfono", ""],
  ])("%s — %s inválido (%s): no se envía la solicitud", (_id, etiqueta, valor) => {
    montar()
    escribir(etiqueta, valor)
    guardar()
    expect(enviado(), `se envió la corrección con ${etiqueta} = "${valor.slice(0, 20)}"`).toBe(false)
  })

  it("CPF-HU07-COR-015 — tres cambios: el motivo registra los tres deltas exactos", () => {
    montar()
    escribir("Nombre del cliente", "Juana Pérez")
    escribir("Documento", "87654321")
    escribir("Teléfono", "912345678")
    guardar()
    expect(motivoEnviado()).toContain('nombre: "Juan Pérez" → "Juana Pérez"')
    expect(motivoEnviado()).toContain('documento: "12345678" → "87654321"')
    expect(motivoEnviado()).toContain('teléfono: "987654321" → "912345678"')
  })

  it("CPF-HU07-COR-026 — sin cambios no se puede enviar", () => {
    montar()
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled()
    guardar()
    expect(enviado()).toBe(false)
  })

  it("CPF-HU07-COR-027 — un solo cambio: el motivo solo lleva ese delta", () => {
    montar()
    escribir("Nombre del cliente", "Juana Pérez")
    guardar()
    expect(motivoEnviado()).toContain("nombre:")
    expect(motivoEnviado()).not.toMatch(/documento:|teléfono:/)
  })
})
