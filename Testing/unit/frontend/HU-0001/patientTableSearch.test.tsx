import { describe, it, expect, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { PatientTableSearch } from "@/features/patients/components/PatientTableSearch"

/**
 * Catálogo de Pruebas — HU-0001 (Búsqueda de pacientes por nombre y apellido) · validación de entrada.
 * Componente real del buscador de /patients: qué deja escribir cada campo y qué filtros emite.
 */
const montar = () => {
  const onFiltersChange = vi.fn()
  render(<PatientTableSearch onFiltersChange={onFiltersChange} />)
  return onFiltersChange
}
const aNombreApellido = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("combobox"))
  await user.click(await screen.findByRole("option", { name: "Nombre y Apellido" }))
}

describe("HU-0001 — Búsqueda por DNI: validación del campo", () => {
  it.each([
    ["CPF-HU01-BUS-004", "letras", "a", ""],
    ["CPF-HU01-BUS-005", "caracteres especiales", "@%", ""],
    ["CPF-HU01-BUS-006", "noveno dígito", "123456789", "12345678"],
  ])("%s — el campo DNI rechaza %s", async (_id, _caso, entrada, queda) => {
    const user = userEvent.setup()
    montar()
    const dni = screen.getByPlaceholderText("Buscar por DNI...")
    await user.type(dni, entrada)
    expect(dni).toHaveValue(queda)
  })

  it("CPF-HU01-BUS-003 — DNI vacío emite filtros vacíos (se listan todos)", async () => {
    const onFilters = montar()
    await waitFor(() => expect(onFilters).toHaveBeenCalledWith({ dni: "", firstname: "", lastname: "" }))
  })
})

describe("HU-0001 — Búsqueda por nombre y apellido: validación de los campos", () => {
  it.each([
    ["CPF-HU01-BUS-013", "Nombre", "números", "123"],
    ["CPF-HU01-BUS-014", "Apellido", "números", "456"],
    ["CPF-HU01-BUS-015", "Nombre", "caracteres especiales", "@Juan"],
    ["CPF-HU01-BUS-016", "Apellido", "caracteres especiales", "@#$"],
  ])("%s — el campo %s rechaza %s", async (_id, campo, _caso, entrada) => {
    const user = userEvent.setup()
    montar()
    await aNombreApellido(user)
    const input = screen.getByPlaceholderText(campo)
    await user.type(input, entrada)
    expect((input as HTMLInputElement).value, `el campo aceptó "${(input as HTMLInputElement).value}"`).not.toMatch(/[0-9@#$%]/)
  })

  it.each([
    ["CPF-HU01-BUS-017", "Nombre", "Alejandrajosefinaaaaaaaaaaaaaaaaaaaaaaaaaa"],
    ["CPF-HU01-BUS-018", "Apellido", "Rodriguezde Mendozaaaaaaaaaaaaaaaaaaaaa"],
  ])("%s — el campo %s admite el texto largo completo y lo usa para buscar", async (_id, campo, entrada) => {
    const user = userEvent.setup()
    const onFilters = montar()
    await aNombreApellido(user)
    const input = screen.getByPlaceholderText(campo)
    await user.type(input, entrada)
    expect(input, `se cortó en ${(input as HTMLInputElement).value.length} caracteres`).toHaveValue(entrada)
    const clave = campo === "Nombre" ? "firstname" : "lastname"
    await waitFor(() => expect(onFilters).toHaveBeenLastCalledWith(expect.objectContaining({ [clave]: entrada })))
  })

  it("CPF-HU01-BUS-012 — nombre y apellido vacíos emiten filtros vacíos (se listan todos)", async () => {
    const user = userEvent.setup()
    const onFilters = montar()
    await aNombreApellido(user)
    await user.click(screen.getByRole("button", { name: "Buscar" }))
    expect(onFilters).toHaveBeenLastCalledWith({ dni: "", firstname: "", lastname: "" })
  })
})
