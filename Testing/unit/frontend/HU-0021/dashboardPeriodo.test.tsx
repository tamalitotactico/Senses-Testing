import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent, waitFor } from "@testing-library/react"

/**
 * Catálogo de Pruebas — HU-0021 (Filtros del dashboard gerencial) · Módulo A: selector de período.
 * Se verifica qué rango (from/to) envía la pantalla real a la API para cada período.
 */
const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock("@/api/api", () => ({ default: { get: api.get } }))
vi.mock("@/components/ui/sidebar", () => ({ SidebarTrigger: () => null }))
vi.mock("@/features/systemUsers/api/systemUsersApi", () => ({ searchPsychologistByName: vi.fn(async () => []) }))
vi.mock("@/features/offices/api/officesApi", () => ({ searchOfficesByName: vi.fn(async () => []) }))

import { Dashboard } from "@/features/dashboard/pages/Dashboard"

const respuesta = (path: string) => {
  if (/patients-age-groups|psychologists-with-patients|appointments-by-weekday/.test(path)) return { data: [] }
  if (/total-hours/.test(path)) return { data: { hours: 0, appointmentsCount: 0 } }
  return { data: { count: 0 } }
}
/** Rangos que la pantalla pidió a /dashboard/patients, en orden. */
const rangos = () =>
  api.get.mock.calls.filter(([path]) => String(path).endsWith("/dashboard/patients")).map(([, cfg]) => cfg?.params as { from?: string; to?: string })
const ultimo = () => rangos().at(-1)!
const local = (s: string) => new Date(s).toISOString()

describe("HU-0021 — Selector de período (A)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-11-17T15:00:00-05:00"))
    api.get.mockReset()
    api.get.mockImplementation(async (path: string) => respuesta(path))
  })
  afterEach(() => vi.useRealTimers())

  // La pantalla muestra "Cargando" mientras llegan los datos: se espera al selector.
  const elegir = async (valor: string) => fireEvent.change(await screen.findByLabelText("Período"), { target: { value: valor } })

  it("TCN-PE-DSH-GER-001 — por defecto es 'Mensual': del día 1 del mes hasta hoy (CA1)", async () => {
    render(<Dashboard />)
    await waitFor(() => expect(rangos().length).toBeGreaterThan(0))
    expect((screen.getByLabelText("Período") as HTMLSelectElement).value).toBe("month")
    expect(ultimo()).toMatchObject({ from: local("2026-11-01T00:00:00"), to: local("2026-11-17T23:59:59.999") })
  })

  it("TCN-PE-DSH-GER-002 — 'Diario' consulta solo el día de hoy (CA1)", async () => {
    render(<Dashboard />)
    await elegir("day")
    await waitFor(() => expect(ultimo()).toMatchObject({ from: local("2026-11-17T00:00:00"), to: local("2026-11-17T23:59:59.999") }))
  })

  it("TCN-PE-DSH-GER-003 — 'Anual' empieza el 1 de enero (CA1)", async () => {
    render(<Dashboard />)
    await elegir("year")
    await waitFor(() => expect(ultimo()).toMatchObject({ from: local("2026-01-01T00:00:00"), to: local("2026-11-17T23:59:59.999") }))
  })

  it("TCN-PE-DSH-GER-004 — un rango personalizado envía esas fechas (CA1)", async () => {
    render(<Dashboard />)
    await elegir("custom")
    fireEvent.change(await screen.findByLabelText("Desde"), { target: { value: "2026-10-01" } })
    fireEvent.change(await screen.findByLabelText("Hasta"), { target: { value: "2026-10-31" } })
    await waitFor(() => expect(ultimo()).toMatchObject({ from: local("2026-10-01T00:00:00"), to: local("2026-10-31T23:59:59.999") }))
  })

  it("TCN-PE-DSH-GER-005 — un rango invertido muestra un aviso y no se consulta (CA1)", async () => {
    render(<Dashboard />)
    await elegir("custom")
    fireEvent.change(await screen.findByLabelText("Hasta"), { target: { value: "2026-10-01" } })
    fireEvent.change(await screen.findByLabelText("Desde"), { target: { value: "2026-10-31" } })
    await new Promise((r) => setTimeout(r, 50))
    const invertidos = rangos().filter((r) => r.from && r.to && new Date(r.from) > new Date(r.to))
    expect(invertidos, `se consultó con el rango invertido ${JSON.stringify(invertidos[0])}`).toEqual([])
    expect(screen.getByText(/rango|fecha.*(inicial|final|desde|hasta)|desde.*hasta/i)).toBeInTheDocument()
  })
})
