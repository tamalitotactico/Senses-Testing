import { describe, it, expect } from "vitest"
import type ExcelJS from "exceljs"
import { generatePatientExcel } from "@back/common/utils/patientExcel"

/**
 * Catálogo de Pruebas — HU-0018 (Acceso gerencial y exportación de datos de marketing)
 * Módulo E: generación del Excel consolidado — Backend (generatePatientExcel).
 * + HU-0017 TCN-PE-HCL-GER-043: nomenclatura HC-n en el reporte.
 */
const group = (code: string, name: string) => ({ id: `g-${code}`, code, name, selectionType: "MULTIPLE", isActive: true })
const option = (name: string, groupCode: string, groupName: string, sortOrder = 1) => ({
  isPrimary: false,
  notes: null,
  intakeOption: { id: `o-${name}`, code: name.toUpperCase(), name, sortOrder, isActive: true, group: group(groupCode, groupName) },
})

const patient = (overrides: Record<string, unknown> = {}) => ({
  id: "p-1",
  firstName: "Ana",
  lastName: "López",
  dni: "77777777",
  gender: "FEMALE",
  birthdate: new Date("1990-05-10"),
  educationLevel: "Superior",
  birthPlace: "Arequipa",
  occupation: "Analista",
  address: "Av. Pruebas 123",
  maritalStatus: "SINGLE",
  religion: null,
  occupationLocation: "Arequipa",
  phoneNumber: "987654321",
  districtId: "d-1",
  district: { id: "d-1", name: "Cercado", province: { id: "pr-1", name: "Arequipa", region: { id: "r-1", name: "Arequipa" } } },
  psychologistId: "u-1",
  psychologist: { id: "u-1", firstName: "Laura", lastName: "Psico", dni: "00000003", email: "psychologist@gmail.com" },
  clinicalHistoryId: "hc-7",
  clinicalHistory: { id: "hc-7", displayInt: 7 },
  isActive: true,
  createdAt: new Date("2026-09-01T10:00:00Z"),
  updatedAt: new Date("2026-09-01T10:00:00Z"),
  patientConsents: [],
  intakeInfo: {
    id: "i-1",
    email: "ana@example.com",
    sex: null,
    livesWithText: null,
    childrenCount: null,
    guardianName: null,
    guardianPhone: null,
    mainConsultationReason: "Ansiedad",
    situationDurationText: null,
    hadPreviousTherapy: false,
    takesPsychiatricMedication: null,
    comparedOtherCenters: true,
    referredByName: "Rosa Referente QA",
    referredByRelation: null,
    referredByPhone: null,
    attractionNote: "La atención rápida por WhatsApp",
    incomeRange: { id: "ir-3", label: "S/ 1501 - S/ 2500" },
    extraData: { frontend: { howFoundUs: "Facebook, Recomendación", workSector: "Tecnología" } },
    selections: [
      option("Facebook", "ACQUISITION_SOURCE", "Como nos conocio", 3),
      option("Recomendacion", "ACQUISITION_SOURCE", "Como nos conocio", 5),
      option("Con trabajo", "EMPLOYMENT_STATUS", "Situacion laboral"),
      option("Mixto", "WORK_MODE", "Modo de trabajo"),
      option("Yape", "PAYMENT_METHOD", "Metodo de pago preferido"),
    ],
  },
  ...overrides,
})

const sheetOf = async (patients: unknown[]) => {
  const workbook = await generatePatientExcel({ patients, intakeOptionGroups: [], consentTypes: [] } as never)
  return workbook.getWorksheet("Pacientes") as ExcelJS.Worksheet
}

const headersOf = (sheet: ExcelJS.Worksheet) => (sheet.getRow(1).values as unknown[]).filter(Boolean).map(String)

const cell = (sheet: ExcelJS.Worksheet, header: string, rowNumber = 2) => {
  const index = (sheet.getRow(1).values as unknown[]).findIndex((v) => v === header)
  if (index < 0) throw new Error(`No existe la columna "${header}"`)
  return sheet.getRow(rowNumber).getCell(index).value
}

describe("HU-0018 — Excel consolidado de pacientes (backend)", () => {
  it("TCN-PE-MKT-GER-033 — hoja 'Pacientes' con columnas comerciales, de marketing y socioeconómicas (CA2)", async () => {
    const sheet = await sheetOf([patient()])
    expect(sheet, "El libro no tiene la hoja 'Pacientes'").toBeDefined()
    expect(headersOf(sheet)).toEqual(
      expect.arrayContaining([
        "DNI",
        "Comparo otros centros",
        "Referido por",
        "Nota de atraccion",
        "Rango de ingresos",
        "Intake - Como nos conocio",
        "Intake - Situacion laboral",
        "Intake - Modo de trabajo",
        "Intake - Metodo de pago preferido",
      ])
    )
    expect(sheet.rowCount).toBe(2)
  })

  it("TCN-PE-MKT-GER-033 — la fila del paciente lleva sus datos comerciales (CA2)", async () => {
    const sheet = await sheetOf([patient()])
    expect(cell(sheet, "Comparo otros centros")).toBe("Si")
    expect(cell(sheet, "Referido por")).toBe("Rosa Referente QA")
    expect(cell(sheet, "Nota de atraccion")).toBe("La atención rápida por WhatsApp")
    expect(cell(sheet, "Rango de ingresos")).toBe("S/ 1501 - S/ 2500")
    expect(cell(sheet, "Intake - Como nos conocio")).toBe("Facebook, Recomendacion")
    expect(cell(sheet, "Intake - Situacion laboral")).toBe("Con trabajo")
  })

  it("TCN-PE-MKT-GER-034 — paciente sin encuesta ni psicólogo no rompe la exportación", async () => {
    const sheet = await sheetOf([patient({ intakeInfo: null, psychologist: null, psychologistId: null })])
    expect(sheet.rowCount).toBe(2)
    expect(cell(sheet, "Psicologo asignado")).toBeNull()
    expect(cell(sheet, "Rango de ingresos")).toBeNull()
  })

  it("TCN-PE-MKT-GER-034 — varios pacientes: una fila por paciente, sin mezclar datos", async () => {
    const sheet = await sheetOf([patient(), patient({ id: "p-2", dni: "11111111", intakeInfo: null })])
    expect(sheet.rowCount).toBe(3)
    expect(cell(sheet, "DNI", 3)).toBe("11111111")
    expect(cell(sheet, "Referido por", 3)).toBeNull()
  })

  it("TCN-PE-HCL-GER-043 — el reporte usa la nomenclatura correlativa 'HC-n' (HU-0017)", async () => {
    const sheet = await sheetOf([patient()])
    expect(cell(sheet, "Historia clinica"), "El Excel muestra el número suelto en lugar del código HC-n").toBe("HC-7")
  })
})
