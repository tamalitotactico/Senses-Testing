import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Routes, Route, useParams } from "react-router"

/**
 * Catálogo de Pruebas — HU-0017 (Formato de nomenclatura correlativa de Historias Clínicas)
 * Módulo C: tabla de Historias Clínicas (ClinicalHistoriesList) — Frontend.
 * Ejercita el CÓDIGO REAL de Front/.../features/clinical-histories (APIs simuladas).
 */
const api = vi.hoisted(() => ({
  histories: vi.fn(),
  users: vi.fn(),
  exportExcel: vi.fn(),
}))

vi.mock("@/features/clinical-histories/api/clinicalHistoriesApi", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getAllClinicalHistoriesPaginatedApi: api.histories,
}))
vi.mock("@/features/systemUsers/api/systemUsersApi", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getAllUsersPaginatedApi: api.users,
}))
vi.mock("@/features/patients/api/patientsApi", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  exportPatientsToExcelApi: api.exportExcel,
}))
// SiteHeader arrastra SidebarProvider + NotificationBell (socket/fetch); no aporta a esta HU.
vi.mock("@/shared/components/SiteHeader", () => ({ SiteHeader: ({ title }: { title: string }) => <header>{title}</header> }))

import { ClinicalHistoriesList } from "@/features/clinical-histories/pages/ClinicalHistoriesList"
import { queryClient } from "@/lib/queryClient"

type HistoryInput = { id: string; displayInt: number; dni?: string | null; psychologist?: { firstName: string; lastName: string } | null }
const history = ({ id, displayInt, dni = "11111111", psychologist = { firstName: "Laura", lastName: "Psico" } }: HistoryInput) => ({
  id,
  displayInt,
  patient: { id: `p-${id}`, dni, firstName: "Juan", lastName: "Pérez", psychologist },
})
const page = (items: ReturnType<typeof history>[], totalPages = 1) => ({ currentPage: 1, totalPages, clinicalHistories: items })
const user = (firstName: string, role: string) => ({ id: firstName, firstName, lastName: "QA", roles: [{ role: { name: role } }] })

const DetailProbe = () => <div>DETALLE {useParams().id}</div>

const renderList = () =>
  render(
    <MemoryRouter initialEntries={["/clinical-histories"]}>
      <Routes>
        <Route path="/clinical-histories" element={<ClinicalHistoriesList />} />
        <Route path="/clinical-histories/:id" element={<DetailProbe />} />
      </Routes>
    </MemoryRouter>
  )

const dataRows = () => screen.getAllByRole("row").slice(1)
const searchInput = () => screen.getByPlaceholderText(/buscar/i)
const search = async (text: string) => {
  const u = userEvent.setup()
  await u.clear(searchInput())
  await u.type(searchInput(), text)
  await u.click(screen.getByRole("button", { name: "Buscar" }))
}

describe("HU-0017 — Tabla de Historias Clínicas (frontend)", () => {
  beforeEach(() => {
    queryClient.clear()
    api.histories.mockReset()
    api.users.mockReset()
    api.exportExcel.mockReset()
    api.users.mockResolvedValue({ currentPage: 1, totalPages: 1, users: [user("Laura", "PSYCHOLOGIST")] })
    api.histories.mockResolvedValue(page([history({ id: "hc-7", displayInt: 7 })]))
  })

  it("TCN-PE-HCL-GER-018 — columnas en orden: N° Historia, DNI, Paciente, Psicólogo (CA1)", async () => {
    renderList()
    await screen.findByText("HC-7")
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent?.trim()).filter(Boolean)
    expect(headers).toEqual(["N° Historia", "DNI", "Paciente", "Psicólogo"])
  })

  it("TCN-PE-HCL-GER-019 — la fila muestra el correlativo HC-n y el DNI del paciente (CA1)", async () => {
    renderList()
    const row = (await screen.findByText("HC-7")).closest("tr")!
    expect(within(row).getByText("11111111")).toBeInTheDocument()
    expect(within(row).getByText("Juan Pérez")).toBeInTheDocument()
  })

  it("TCN-PE-HCL-GER-020 — paciente sin DNI muestra 'Sin DNI'", async () => {
    api.histories.mockResolvedValue(page([history({ id: "hc-8", displayInt: 8, dni: null })]))
    renderList()
    const row = (await screen.findByText("HC-8")).closest("tr")!
    expect(within(row).getByText("Sin DNI")).toBeInTheDocument()
  })

  it("TCN-PE-HCL-GER-021 — paciente sin psicólogo muestra 'No asignado' en el listado", async () => {
    api.histories.mockResolvedValue(page([history({ id: "hc-9", displayInt: 9, psychologist: null })]))
    renderList()
    const row = (await screen.findByText("HC-9")).closest("tr")!
    expect(within(row).getByText("No asignado")).toBeInTheDocument()
  })

  it("TCN-PE-HCL-GER-022 — paciente sin psicólogo muestra 'No asignado' en resultados de búsqueda", async () => {
    renderList()
    await screen.findByText("HC-7")
    api.histories.mockResolvedValue(page([history({ id: "hc-9", displayInt: 9, dni: "11119999", psychologist: null })]))
    await search("1111")
    const row = (await screen.findByText("HC-9")).closest("tr")!
    expect(within(row).queryByText(/undefined/), `La celda muestra "${row.textContent}"`).toBeNull()
    expect(within(row).getByText("No asignado")).toBeInTheDocument()
  })

  it("TCN-PE-HCL-GER-023 — la búsqueda envía el término al API (CA2)", async () => {
    renderList()
    await screen.findByText("HC-7")
    await search("7777")
    await waitFor(() => expect(api.histories).toHaveBeenLastCalledWith({ page: 1, take: 10, search: "7777" }))
  })

  it("TCN-PE-HCL-GER-038 — el buscador permite escribir el código 'HC-1' (CA2)", async () => {
    renderList()
    await screen.findByText("HC-7")
    await userEvent.setup().type(searchInput(), "HC-1")
    expect(searchInput(), `El campo es type="${searchInput().getAttribute("type")}" y descarta letras`).toHaveValue("HC-1")
  })

  it("TCN-PE-HCL-GER-024 — el buscador indica que acepta código HC o DNI (CA2)", async () => {
    renderList()
    await screen.findByText("HC-7")
    const placeholder = searchInput().getAttribute("placeholder") ?? ""
    expect(placeholder, `Placeholder actual: "${placeholder}"`).toMatch(/HC|c[oó]digo|historia/i)
    expect(placeholder).toMatch(/DNI/i)
  })

  it("TCN-PE-HCL-GER-025 — la caché de la búsqueda no pisa la caché de usuarios", async () => {
    renderList()
    await screen.findByText("HC-7")
    await waitFor(() => expect(api.users).toHaveBeenCalled())
    await search("7777")
    await waitFor(() => expect(api.histories).toHaveBeenLastCalledWith(expect.objectContaining({ search: "7777" })))
    const cachedUsers = queryClient.getQueryData<Record<string, unknown>>(["users", 1, 10])
    expect(cachedUsers && "users" in cachedUsers, "La clave ['users',1,10] ahora contiene historias clínicas").toBe(true)
  })

  it("TCN-PE-HCL-GER-026 — 'Ver Detalles' abre la historia de esa fila", async () => {
    renderList()
    await screen.findByText("HC-7")
    await userEvent.setup().click(screen.getByRole("button", { name: /ver detalles/i }))
    expect(await screen.findByText("DETALLE hc-7")).toBeInTheDocument()
  })

  it("TCN-PE-HCL-GER-027 — (control) el filtro lista al psicólogo si está entre los primeros usuarios", async () => {
    renderList()
    await screen.findByText("HC-7")
    await userEvent.setup().click(screen.getByRole("button", { name: /filtrar por psic[oó]logo|psic[oó]logo/i }))
    expect(await screen.findByRole("menuitemcheckbox", { name: /Laura QA/ })).toBeInTheDocument()
  })

  it("TCN-PE-HCL-GER-027 — el filtro lista psicólogos aunque haya más de 10 usuarios", async () => {
    const tenStaff = Array.from({ length: 10 }, (_, i) => user(`Staff${i}`, "ADMISSION"))
    api.users.mockImplementation(async ({ page }: { page: number }) =>
      page === 1
        ? { currentPage: 1, totalPages: 2, users: tenStaff }
        : { currentPage: 2, totalPages: 2, users: [user("Laura", "PSYCHOLOGIST")] }
    )
    renderList()
    await screen.findByText("HC-7")
    await userEvent.setup().click(screen.getByRole("button", { name: /filtrar por psic[oó]logo|psic[oó]logo/i }))
    expect(
      await screen.findByRole("menuitemcheckbox", { name: /Laura QA/ }, { timeout: 2000 }),
      "Solo se consultan los primeros 10 usuarios del sistema"
    ).toBeInTheDocument()
  })

  it("TCN-PE-HCL-GER-028 — 'Exportar pacientes' descarga pacientes.xlsx", async () => {
    api.exportExcel.mockResolvedValue(new Blob(["xlsx"]))
    const downloads: string[] = []
    URL.createObjectURL = vi.fn(() => "blob:qa")
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download)
    })
    renderList()
    await screen.findByText("HC-7")
    await userEvent.setup().click(screen.getByRole("button", { name: /exportar pacientes/i }))
    await waitFor(() => expect(downloads).toEqual(["pacientes.xlsx"]))
    expect(api.exportExcel).toHaveBeenCalledTimes(1)
    click.mockRestore()
  })

  it("TCN-PE-HCL-GER-039 — paginar resultados de búsqueda conserva el filtro (CA2)", async () => {
    const all = Array.from({ length: 10 }, (_, i) => history({ id: `hc-${i + 1}`, displayInt: i + 1, dni: `2000000${i}` }))
    const matching = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => history({ id: `m-${from + i}`, displayInt: 100 + from + i, dni: `9612300${from + i}`.slice(0, 8) }))
    api.histories.mockImplementation(async ({ page: p, search: s }: { page: number; search?: string }) =>
      s ? page(p === 1 ? matching(0, 9) : matching(10, 11), 2) : page(all, 5)
    )
    renderList()
    await screen.findByText("HC-1")
    await search("96123")
    await screen.findByText("HC-100")
    await userEvent.setup().click(screen.getByRole("button", { name: /ir a la siguiente p[aá]gina/i }))
    await waitFor(() => expect(api.histories.mock.calls.length).toBeGreaterThanOrEqual(3))
    await waitFor(() => {
      for (const row of dataRows()) expect(row.textContent, "La página 2 volvió al listado sin filtro").toContain("96123")
    })
  })
})
