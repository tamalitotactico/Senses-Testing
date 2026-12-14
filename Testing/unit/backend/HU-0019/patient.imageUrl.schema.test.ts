import { describe, it, expect } from "vitest"
import { createPatientSchema, updatePatientSchema } from "@back/features/patients/schema"

/**
 * Catálogo de Pruebas — HU-0019
 * Módulo C (nivel unitario): validación de `imageUrl` al crear/editar pacientes.
 */
const validBody = {
  firstName: "QA",
  lastName: "Foto",
  dni: "91234567",
  gender: "FEMALE",
  birthdate: "1990-05-10T00:00:00.000Z",
  birthPlace: "Arequipa",
  educationLevel: "Superior",
  occupation: "Analista",
  maritalStatus: "SINGLE",
  occupationLocation: "Arequipa",
  phoneNumber: "987654321",
  districtId: "d-1",
  address: "Av. Pruebas 123",
}
const create = (imageUrl: unknown) => createPatientSchema.safeParse({ body: { ...validBody, imageUrl }, query: {}, params: {} })
const update = (imageUrl: unknown) =>
  updatePatientSchema.safeParse({ body: { imageUrl }, query: {}, params: { id: "8c0b8a39-3a39-4d0a-9d38-2d1b7f0a7f11" } })

describe("HU-0019 — Validación de imageUrl (schema)", () => {
  it("TCN-PE-FOT-ADM-017 — acepta la URL devuelta por la subida", () => {
    expect(create("https://drive.google.com/file/d/abc123/view?usp=drivesdk").success).toBe(true)
  })

  it("TCN-PE-FOT-ADM-018 — rechaza un texto que no es URL", () => {
    expect(create("abc").success).toBe(false)
  })

  it("TCN-PE-FOT-ADM-018 — rechaza URLs de dominios ajenos al almacenamiento del sistema (seguridad)", () => {
    expect(
      create("https://tracker.example.com/pixel.png").success,
      "Se acepta cualquier URL: la cabecera de la historia clínica podría cargar contenido externo"
    ).toBe(false)
  })

  it("TCN-PE-FOT-ADM-018 — rechaza esquemas peligrosos (javascript:)", () => {
    expect(create("javascript:alert(1)").success).toBe(false)
  })

  it("TCN-PE-FOT-ADM-019 — al editar se puede quitar la foto (null)", () => {
    expect(update(null).success).toBe(true)
  })
})
