import { describe, it, expect } from "vitest"
import { getNavMainItemsByRole } from "@/shared/utils/getNavMainItemsByRole"

/**
 * Catálogo de Pruebas — HU-0018 (Acceso gerencial y exportación de datos de marketing)
 * Módulo A: menú por rol — Frontend.
 */
const urls = (role: string) => getNavMainItemsByRole(role).map((item) => item.url)

describe("HU-0018 — Menú por rol", () => {
  it("TCN-PE-MKT-GER-001 — Gerencia tiene 'Pacientes (CRM)' en el menú (CA1)", () => {
    expect(getNavMainItemsByRole("ADMIN")).toEqual(
      expect.arrayContaining([expect.objectContaining({ title: "Pacientes (CRM)", url: "/patients" })])
    )
  })

  it("TCN-PE-MKT-GER-002 — el Psicólogo no tiene acceso a pacientes/CRM en el menú (CA3)", () => {
    expect(urls("PSYCHOLOGIST")).not.toContain("/patients")
  })

  it.each(["CASHIER", "HR", "AUDITOR", "INTERNAL"])(
    "TCN-PE-MKT-GER-038 — el rol %s no tiene pacientes/CRM en el menú",
    (role) => {
      expect(urls(role)).not.toContain("/patients")
    }
  )

  it("TCN-PE-MKT-GER-006 — Admisión conserva 'Gestión de pacientes' (regresión)", () => {
    expect(urls("ADMISSION")).toContain("/patients")
  })
})
