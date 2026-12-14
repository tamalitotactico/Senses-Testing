import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"

/**
 * Catálogo de Pruebas — HU-0018 (Acceso gerencial y exportación de datos de marketing)
 * Módulo B: ficha del paciente (PatientForm) según el rol — Frontend.
 * Ejercita el CÓDIGO REAL del formulario; solo se simulan las consultas de ubigeo y las mutaciones.
 */
// EMPTY es una referencia ESTABLE, como la que devuelve React Query: un arreglo nuevo en
// cada render dispararía en bucle los useEffect de ubigeo del formulario.
const { mutations, EMPTY } = vi.hoisted(() => ({ mutations: { create: vi.fn(), update: vi.fn() }, EMPTY: [] as never[] }))

vi.mock("@/shared/hooks", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useGetAllRegionsQuery: () => ({ data: EMPTY }),
  useProvincesByRegionIdQuery: () => ({ data: EMPTY }),
  useDistrictsByProvinceIdQuery: () => ({ data: EMPTY }),
}))
vi.mock("@/features/patients/hooks", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useCreatePatient: () => ({ mutate: mutations.create }),
  useUpdatePatient: () => ({ mutate: mutations.update }),
}))
vi.mock("@/shared/components/SiteHeader", () => ({ SiteHeader: ({ title }: { title: string }) => <header>{title}</header> }))

import { PatientForm } from "@/features/patients/components/PatientForm"
import { useAuth } from "@/store/auth/auth.store"

const basePatient = {
  id: "p-1",
  firstName: "Ana",
  lastName: "López",
  dni: "77777777",
  gender: "FEMALE",
  birthdate: "1990-05-10T00:00:00.000Z",
  birthPlace: "Arequipa",
  educationLevel: "Superior",
  occupation: "Analista",
  maritalStatus: "SINGLE",
  religion: "",
  occupationLocation: "Arequipa",
  phoneNumber: "987654321",
  address: "Av. Pruebas 123",
  isActive: true,
  districtId: "d-1",
  district: { id: "d-1", name: "Cercado", province: { id: "pr-1", name: "Arequipa", region: { id: "r-1", name: "Arequipa" } } },
}

/** Tal como lo devuelve GET /patients/:id para un paciente registrado desde el formulario. */
const patientWithSurvey = {
  ...basePatient,
  intakeInfo: {
    referredByName: "Rosa Referente QA",
    attractionNote: "La atención rápida por WhatsApp",
    comparedOtherCenters: true,
    incomeRange: { id: "ir-3", label: "S/ 1501 - S/ 2500" },
    selections: [],
    extraData: {
      frontend: {
        howFoundUs: "Facebook, Recomendación",
        employmentStatus: "Con trabajo",
        workSector: "Tecnología",
        workMode: "Mixto",
        paymentMethods: "Yape, Efectivo",
        acceptPromotions: "Sí",
      },
    },
  },
}

/** Encuesta registrada con el catálogo estructurado (contrato de la API), sin extraData del formulario. */
const patientWithStructuredSurvey = {
  ...basePatient,
  intakeInfo: {
    referredByName: null,
    attractionNote: null,
    comparedOtherCenters: null,
    incomeRange: { id: "ir-3", label: "S/ 1501 - S/ 2500" },
    extraData: null,
    selections: [
      { isPrimary: true, intakeOption: { id: "o-3", code: "FACEBOOK", name: "Facebook", group: { code: "ACQUISITION_SOURCE", name: "Como nos conocio" } } },
      { isPrimary: false, intakeOption: { id: "o-29", code: "EMPLOYED", name: "Con trabajo", group: { code: "EMPLOYMENT_STATUS", name: "Situacion laboral" } } },
    ],
  },
}

const renderAs = (role: string, data: object = patientWithSurvey) => {
  useAuth.setState({ roleSelected: role as never, accessToken: "token", isAuthBootstrapped: true })
  return render(
    <MemoryRouter>
      <PatientForm data={data as never} patientId="p-1" />
    </MemoryRouter>
  )
}

const isSelectedChip = (name: string) => screen.getByRole("button", { name }).className.includes("bg-[#0B2035]")

describe("HU-0018 — Ficha del paciente según el rol (frontend)", () => {
  beforeEach(() => {
    mutations.create.mockReset()
    mutations.update.mockReset()
  })

  it("TCN-PE-MKT-GER-007 — Gerencia ve las secciones comercial/marketing y socioeconómica (CA1)", async () => {
    renderAs("ADMIN")
    expect(await screen.findByText("Información Comercial y Marketing")).toBeInTheDocument()
    expect(screen.getByText("Información Socioeconómica")).toBeInTheDocument()
  })

  it("TCN-PE-MKT-GER-008 — Gerencia ve los valores de marketing ('¿Cómo nos encontró?', referido, atracción) (CA1)", async () => {
    renderAs("ADMIN")
    await screen.findByText("Información Comercial y Marketing")
    expect(isSelectedChip("Facebook")).toBe(true)
    expect(isSelectedChip("Recomendación")).toBe(true)
    expect(isSelectedChip("Instagram")).toBe(false)
    expect(screen.getByText("Rosa Referente QA")).toBeInTheDocument()
    expect(screen.getByDisplayValue("La atención rápida por WhatsApp")).toBeInTheDocument()
  })

  it("TCN-PE-MKT-GER-009 — Gerencia ve los valores socioeconómicos (CA1)", async () => {
    renderAs("ADMIN")
    await screen.findByText("Información Socioeconómica")
    for (const text of ["Con trabajo", "Tecnología", "Mixto", "S/ 1501 - S/ 2500"]) {
      expect(screen.getByText(text), `No se muestra "${text}"`).toBeInTheDocument()
    }
    expect(isSelectedChip("Yape")).toBe(true)
    expect(isSelectedChip("Efectivo")).toBe(true)
    expect(isSelectedChip("Plin")).toBe(false)
  })

  it("TCN-PE-MKT-GER-010 — Gerencia no ve el botón 'Editar' (solo lectura)", async () => {
    renderAs("ADMIN")
    await screen.findByText("Información Comercial y Marketing")
    expect(screen.getByRole("button", { name: "Volver" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /editar/i })).toBeNull()
  })

  it("TCN-PE-MKT-GER-011 — Gerencia no puede modificar la encuesta (chips deshabilitados)", async () => {
    renderAs("ADMIN")
    await screen.findByText("Información Comercial y Marketing")
    expect(screen.getByRole("button", { name: "Instagram" })).toBeDisabled()
    await userEvent.setup().click(screen.getByRole("button", { name: "Instagram" }))
    expect(isSelectedChip("Instagram")).toBe(false)
    expect(mutations.update).not.toHaveBeenCalled()
  })

  it("TCN-PE-MKT-GER-012 — Admisión ve las secciones y puede editar (regresión)", async () => {
    renderAs("ADMISSION")
    expect(await screen.findByText("Información Comercial y Marketing")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /editar/i })).toBeInTheDocument()
  })

  it("TCN-PE-MKT-GER-013 — el Psicólogo no ve las secciones comerciales aunque se renderice el formulario (CA3)", async () => {
    renderAs("PSYCHOLOGIST")
    expect(await screen.findByText("Consentimiento")).toBeInTheDocument()
    expect(screen.queryByText("Información Comercial y Marketing")).toBeNull()
    expect(screen.queryByText("Información Socioeconómica")).toBeNull()
    expect(screen.queryByText("Rosa Referente QA")).toBeNull()
  })

  it("TCN-PE-MKT-GER-036 — encuesta registrada con el catálogo estructurado también se muestra a Gerencia (CA1)", async () => {
    renderAs("ADMIN", patientWithStructuredSurvey)
    await screen.findByText("Información Comercial y Marketing")
    expect(isSelectedChip("Facebook"), "El formulario solo lee extraData.frontend; ignora las selecciones del catálogo").toBe(true)
    expect(screen.getByText("Con trabajo")).toBeInTheDocument()
    expect(screen.getByText("S/ 1501 - S/ 2500")).toBeInTheDocument()
  })
})
