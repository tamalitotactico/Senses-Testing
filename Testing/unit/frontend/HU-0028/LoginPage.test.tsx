import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios"

/**
 * Catálogo de Pruebas — HU-0028 (Rediseño del login y visibilidad de contraseña)
 * Módulos A (formulario) y B (mensajes de error) — Frontend, LoginPage real.
 * Se reemplaza la mutación de login (estado controlado por cada prueba) y el botón de Google.
 */
const login = vi.hoisted(() => ({
  mutate: vi.fn(),
  isError: false,
  error: undefined as unknown,
  isPending: false,
}))
vi.mock("@/features/auth/hooks", () => ({ useLoginMutation: () => login }))
vi.mock("@/features/auth/components/GoogleSignInButton", () => ({ GoogleSignInButton: () => <button type="button">Continuar con Google</button> }))

import { LoginPage } from "@/features/auth/pages/LoginPage"

const montar = () => render(<MemoryRouter initialEntries={["/auth"]}><LoginPage /></MemoryRouter>)
const password = () => document.getElementById("password") as HTMLInputElement
const ojo = () => screen.getByRole("button", { name: /mostrar contraseña|ocultar contraseña/i })

function errorHttp(status?: number, data?: unknown) {
  const config = { headers: new AxiosHeaders() }
  const response = status ? ({ status, statusText: "", data, headers: {}, config } as unknown as AxiosResponse) : undefined
  return new AxiosError("Request failed", status ? "ERR_BAD_RESPONSE" : "ERR_NETWORK", config, {}, response)
}
const conError = (error: unknown) => {
  login.isError = true
  login.error = error
  montar()
  return screen.getByRole("alert").textContent
}

describe("HU-0028 — Formulario de inicio de sesión (A)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    login.isError = false
    login.error = undefined
    login.isPending = false
  })

  it("TCN-PE-LOG-USR-001 — la contraseña está oculta al abrir (CA2)", () => {
    montar()
    expect(password()).toHaveAttribute("type", "password")
  })

  it("TCN-PE-LOG-USR-002 — el botón del ojo muestra la contraseña y cambia su etiqueta (CA2)", async () => {
    montar()
    await userEvent.click(screen.getByRole("button", { name: "Mostrar contraseña" }))
    expect(password()).toHaveAttribute("type", "text")
    expect(screen.getByRole("button", { name: "Ocultar contraseña" })).toBeInTheDocument()
  })

  it("TCN-PE-LOG-USR-003 — un segundo clic vuelve a ocultarla (CA2)", async () => {
    montar()
    await userEvent.click(ojo())
    await userEvent.click(ojo())
    expect(password()).toHaveAttribute("type", "password")
  })

  it("TCN-PE-LOG-USR-004 — el botón del ojo no envía el formulario (CA2)", async () => {
    montar()
    await userEvent.type(screen.getByLabelText("Correo electrónico"), "admin@gmail.com")
    await userEvent.type(password(), "sensespass")
    await userEvent.click(ojo())
    expect(ojo()).toHaveAttribute("type", "button")
    expect(login.mutate).not.toHaveBeenCalled()
  })

  it("TCN-PE-LOG-USR-005 — el botón es accesible: etiqueta, aria-controls y uso con teclado (CA2)", async () => {
    montar()
    const boton = ojo()
    expect(boton).toHaveAttribute("aria-controls", "password")
    boton.focus()
    await userEvent.keyboard("{Enter}")
    expect(password()).toHaveAttribute("type", "text")
    await userEvent.keyboard(" ")
    expect(password()).toHaveAttribute("type", "password")
  })

  it("TCN-PE-LOG-USR-006 — un correo inválido muestra el error bajo el campo (CA3)", async () => {
    montar()
    await userEvent.type(screen.getByLabelText("Correo electrónico"), "ana@")
    await userEvent.type(password(), "sensespass")
    await userEvent.click(screen.getByRole("button", { name: "Ingresar" }))
    expect(await screen.findByText("Formato de correo inválido")).toBeInTheDocument()
    expect(screen.getByLabelText("Correo electrónico")).toHaveAttribute("aria-invalid", "true")
    expect(login.mutate).not.toHaveBeenCalled()
  })
})

describe("HU-0028 — Mensajes de error (B)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    login.isError = false
    login.error = undefined
    login.isPending = false
  })

  it("TCN-PE-LOG-USR-007 — credenciales incorrectas (401) (CA3)", () => {
    expect(conError(errorHttp(401, { message: "Invalid credentials" }))).toBe("El correo o la contraseña son incorrectos.")
  })

  it("TCN-PE-LOG-USR-008 — sin conexión con el backend (CA3)", () => {
    expect(conError(errorHttp())).toMatch(/No pudimos conectar con Senses/)
  })

  it("TCN-PE-LOG-USR-009 — un 500 muestra un mensaje genérico sin detalle técnico (CA3)", () => {
    const texto = conError(errorHttp(500, { message: "PrismaClientKnownRequestError: P2002 at prisma.user.findUnique" }))
    expect(texto).toBe("No pudimos iniciar sesión. Inténtalo de nuevo.")
  })

  it("TCN-PE-LOG-USR-010 — un 400 con mensaje muestra el mensaje del backend (CA3)", () => {
    expect(conError(errorHttp(400, { message: "Tu cuenta aún no está activada." }))).toBe("Tu cuenta aún no está activada.")
  })

  it("TCN-PE-LOG-USR-011 — el botón se deshabilita mientras inicia sesión (CA1)", () => {
    login.isPending = true
    montar()
    const boton = screen.getByRole("button", { name: "Ingresando…" })
    expect(boton).toBeDisabled()
  })
})
