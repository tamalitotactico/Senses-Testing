import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"

/**
 * Catálogo de Pruebas — HU-0018 (Acceso gerencial y exportación de datos de marketing)
 * Módulo C: filtros y exportación del listado de pacientes (PatientsList) — Frontend.
 * Se captura el archivo generado (Blob) para validar su CONTENIDO real.
 */
const api = vi.hoisted(() => ({ list: vi.fn(), byId: vi.fn() }))
vi.mock("@/features/patients/api/patientsApi", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getAllPatientsApi: api.list,
  getPatientByIdApi: api.byId,
}))
vi.mock("@/shared/components/SiteHeader", () => ({ SiteHeader: ({ title }: { title: string }) => <header>{title}</header> }))

import { PatientsList } from "@/features/patients/pages/PatientsList"
import { useAuth } from "@/store/auth/auth.store"
import { queryClient } from "@/lib/queryClient"

const summary = (i: number, overrides: Record<string, unknown> = {}) => ({
  id: `p-${i}`,
  firstName: `Nombre${i}`,
  lastName: `Apellido${i}`,
  dni: String(20000000 + i),
  phoneNumber: "987654321",
  ...overrides,
})
const detail = (patient: ReturnType<typeof summary>) => ({
  ...patient,
  gender: "FEMALE",
  birthdate: "1990-05-10T00:00:00.000Z",
  maritalStatus: "SINGLE",
  intakeInfo: {
    referredByName: "Rosa Referente QA",
    comparedOtherCenters: true,
    incomeRange: { label: "S/ 1501 - S/ 2500" },
    extraData: { frontend: { howFoundUs: "Facebook, Recomendación", employmentStatus: "Con trabajo", acceptDataPolicy: true } },
  },
})

let patients: ReturnType<typeof summary>[] = []
const blobs: Blob[] = []
const downloads: string[] = []

const renderAs = (role = "ADMIN") => {
  useAuth.setState({ roleSelected: role as never, accessToken: "token", isAuthBootstrapped: true })
  return render(
    <MemoryRouter>
      <PatientsList />
    </MemoryRouter>
  )
}
const exportNow = async () => {
  await userEvent.setup().click(await screen.findByRole("button", { name: /exportar pacientes/i }))
  await waitFor(() => expect(blobs.length).toBeGreaterThan(0))
  const text = await blobs.at(-1)!.text()
  return { text, lines: text.replace(/^﻿/, "").split("\n") }
}

describe("HU-0018 — Filtros y exportación de pacientes (frontend)", () => {
  beforeEach(() => {
    queryClient.clear()
    blobs.length = 0
    downloads.length = 0
    patients = [summary(1), summary(2), summary(3)]
    api.list.mockReset()
    api.byId.mockReset()
    api.list.mockImplementation(async ({ page = 1, take = 10, dni }: { page?: number; take?: number; dni?: string }) => {
      const filtered = dni ? patients.filter((p) => p.dni.includes(dni)) : patients
      return {
        currentPage: page,
        totalPages: Math.max(1, Math.ceil(filtered.length / take)),
        patients: filtered.slice((page - 1) * take, page * take),
      }
    })
    api.byId.mockImplementation(async ({ id }: { id: string }) => detail(patients.find((p) => p.id === id)!))
    URL.createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob)
      return "blob:qa"
    }) as never
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download)
    })
  })
  afterEach(() => vi.restoreAllMocks())

  it("TCN-PE-MKT-GER-015 — Gerencia ve 'Exportar pacientes' y no 'Agregar nuevo paciente' (CA2)", async () => {
    renderAs("ADMIN")
    expect(await screen.findByRole("button", { name: /exportar pacientes/i })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /agregar nuevo paciente/i })).toBeNull()
  })

  it("TCN-PE-MKT-GER-016 — el archivo incluye las columnas de marketing y socioeconómicas (CA2)", async () => {
    renderAs()
    const { lines } = await exportNow()
    for (const header of [
      "¿Cómo nos encontró?",
      "¿Quién le recomendó el servicio?",
      "¿Comparó otros centros antes de elegirnos?",
      "Situación laboral",
      "Rango aproximado de ingresos",
      "Métodos de pago",
    ]) {
      expect(lines[0], `Falta la columna "${header}"`).toContain(`"${header}"`)
    }
    expect(lines[1]).toContain('"Facebook, Recomendación"')
    expect(lines[1]).toContain('"Rosa Referente QA"')
  })

  it("TCN-PE-MKT-GER-017 — formato: BOM UTF-8, comillas escapadas y Sí/No", async () => {
    patients = [summary(1, { firstName: 'Ana "Anita"' })]
    renderAs()
    const { lines } = await exportNow()
    // Bytes crudos: Blob.text() decodifica UTF-8 y QUITA el BOM, así que no sirve para verificarlo.
    const firstBytes = [...new Uint8Array(await blobs.at(-1)!.arrayBuffer()).slice(0, 3)]
    expect(firstBytes, "Sin BOM, Excel muestra mal las tildes").toEqual([0xef, 0xbb, 0xbf])
    expect(lines[1]).toContain('"Ana ""Anita"""')
    expect(lines[1]).toContain('"Sí"')
  })

  it("TCN-PE-MKT-GER-018 — recorre todas las páginas del listado", async () => {
    patients = Array.from({ length: 250 }, (_, i) => summary(i + 1))
    renderAs()
    const { lines } = await exportNow()
    const exportPages = api.list.mock.calls.filter(([args]) => args.take === 100).map(([args]) => args.page)
    expect(exportPages).toEqual([1, 2, 3])
    expect(lines).toHaveLength(251)
  })

  it("TCN-PE-MKT-GER-019 — la exportación respeta el filtro aplicado (CA2 'filtrar y exportar')", async () => {
    renderAs()
    await screen.findByText("Nombre1 Apellido1")
    await userEvent.setup().type(screen.getByPlaceholderText("Buscar por DNI..."), "20000002")
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ dni: "20000002" })))
    const { lines } = await exportNow()
    expect(lines.length - 1, "Se exportaron todos los pacientes, no solo los filtrados").toBe(1)
  })

  it("TCN-PE-MKT-GER-020 — existe un filtro por canal de captación / datos socioeconómicos (CA2)", async () => {
    renderAs()
    await screen.findByText("Nombre1 Apellido1")
    const filter =
      screen.queryByLabelText(/c[oó]mo nos (encontr|conoci)|canal|captaci[oó]n|ingresos/i) ??
      screen.queryByRole("combobox", { name: /c[oó]mo nos (encontr|conoci)|canal|captaci[oó]n|ingresos/i }) ??
      screen.queryByText(/filtrar por (canal|captaci[oó]n|ingresos)/i)
    expect(filter, "Solo hay filtros por DNI y nombre").not.toBeNull()
  })

  it("TCN-PE-MKT-GER-021 — el archivo exportado es Excel (.xlsx) (CA2)", async () => {
    renderAs()
    await exportNow()
    expect(downloads.at(-1), "Se descarga un CSV").toMatch(/\.xlsx$/)
  })

  it("TCN-PE-MKT-GER-024 — la exportación no hace una petición por cada paciente (N+1)", async () => {
    patients = Array.from({ length: 30 }, (_, i) => summary(i + 1))
    renderAs()
    await exportNow()
    expect(api.byId.mock.calls.length, `${api.byId.mock.calls.length} peticiones GET /patients/:id para ${patients.length} pacientes`).toBeLessThan(patients.length)
  })
})
