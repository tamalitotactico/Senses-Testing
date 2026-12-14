import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, waitFor, fireEvent } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

/**
 * Catálogo de Pruebas — HU-0019 (Captura y visualización de fotografía del paciente)
 * Módulo D (unitario): PatientPhotoField y cliente de subida — Frontend (main @ e27bc77).
 */
const api = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock("@/api/api", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  default: { post: api.post, get: vi.fn(), put: vi.fn() },
}))

import { PatientPhotoField } from "@/features/patients/components/PatientPhotoField"
import { uploadPatientImageApi } from "@/features/patients/api/patientsApi"

const fileOf = (name: string, type: string, size = 1024) => new File([new Uint8Array(size)], name, { type })
const input = (container: HTMLElement) => container.querySelector('input[type="file"]') as HTMLInputElement
const choose = (container: HTMLElement, file: File) => fireEvent.change(input(container), { target: { files: [file] } })

describe("HU-0019 — PatientPhotoField (frontend)", () => {
  const onChange = vi.fn()
  const originalGetUserMedia = navigator.mediaDevices?.getUserMedia

  beforeEach(() => {
    onChange.mockReset()
    URL.createObjectURL = vi.fn(() => "blob:qa-preview")
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn() },
    })
  })
  afterEach(() => {
    if (originalGetUserMedia) Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: originalGetUserMedia } })
  })

  it("TCN-PE-FOT-ADM-023 — una imagen elegida muestra la vista previa y se entrega al formulario", () => {
    const { container } = render(<PatientPhotoField onChange={onChange} />)
    expect(screen.getByText("Sin foto")).toBeInTheDocument()
    const photo = fileOf("foto.jpg", "image/jpeg")
    choose(container, photo)
    expect(screen.getByAltText("Vista previa de la fotografía del paciente")).toHaveAttribute("src", "blob:qa-preview")
    expect(onChange).toHaveBeenCalledWith(photo)
  })

  it("TCN-PE-FOT-ADM-027 — un PDF se rechaza con mensaje y no se entrega al formulario", () => {
    const { container } = render(<PatientPhotoField onChange={onChange} />)
    choose(container, fileOf("documento.pdf", "application/pdf"))
    expect(screen.getByText("Selecciona un archivo de imagen válido.")).toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
  })

  it("TCN-PE-FOT-ADM-028 — más de 10 MB se rechaza; exactamente 10 MB se acepta (VL)", () => {
    const { container } = render(<PatientPhotoField onChange={onChange} />)
    choose(container, fileOf("grande.jpg", "image/jpeg", 10 * 1024 * 1024 + 1))
    expect(screen.getByText("La imagen no debe superar los 10 MB.")).toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
    choose(container, fileOf("limite.jpg", "image/jpeg", 10 * 1024 * 1024))
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it("TCN-PE-FOT-ADM-029 — 'Quitar' vuelve a 'Sin foto' y avisa al formulario (null)", async () => {
    const { container } = render(<PatientPhotoField onChange={onChange} />)
    choose(container, fileOf("foto.jpg", "image/jpeg"))
    await userEvent.setup().click(screen.getByRole("button", { name: /quitar/i }))
    expect(screen.getByText("Sin foto")).toBeInTheDocument()
    expect(onChange).toHaveBeenLastCalledWith(null)
  })

  it("TCN-PE-FOT-ADM-029 — con una foto guardada, 'Quitar' también la elimina", async () => {
    render(<PatientPhotoField imageUrl="https://drive.google.com/uc?export=view&id=abc" onChange={onChange} />)
    expect(screen.getByAltText("Vista previa de la fotografía del paciente")).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole("button", { name: /quitar/i }))
    expect(onChange).toHaveBeenLastCalledWith(null)
  })

  it("TCN-PE-FOT-ADM-042 — en modo solo lectura no hay botones para cambiar la foto", () => {
    render(<PatientPhotoField imageUrl="https://example.com/foto.webp" disabled onChange={onChange} />)
    expect(screen.queryByRole("button", { name: /subir imagen|usar c[aá]mara|quitar/i })).toBeNull()
  })

  it("TCN-PE-FOT-ADM-026 — sin cámara: aviso y 'Capturar' deshabilitado", async () => {
    ;(navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>).mockRejectedValue(new DOMException("No camera", "NotFoundError"))
    render(<PatientPhotoField onChange={onChange} />)
    await userEvent.setup().click(screen.getByRole("button", { name: /usar c[aá]mara/i }))
    await waitFor(() => expect(screen.getAllByText(/no fue posible acceder a la c[aá]mara/i).length).toBeGreaterThan(0))
    expect(screen.getByRole("button", { name: /capturar/i })).toBeDisabled()
  })

  it("TCN-PE-FOT-ADM-044 — el aviso distingue 'sin cámara' de 'permiso denegado'", async () => {
    ;(navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>).mockRejectedValue(new DOMException("No camera", "NotFoundError"))
    render(<PatientPhotoField onChange={onChange} />)
    await userEvent.setup().click(screen.getByRole("button", { name: /usar c[aá]mara/i }))
    // El mensaje de error se pinta con la clase "text-destructive" (no confundir con la descripción del campo).
    await waitFor(() => expect(document.querySelectorAll("p.text-destructive").length).toBeGreaterThan(0))
    const message = [...document.querySelectorAll("p.text-destructive")]
    expect(
      message[0].textContent,
      "Sin cámara conectada se pide 'verificar los permisos', que no es la causa"
    ).not.toMatch(/permisos/i)
  })

  it("TCN-PE-FOT-ADM-043 — cancelar la cámara detiene el video (libera la cámara)", async () => {
    const stop = vi.fn()
    ;(navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>).mockResolvedValue({ getTracks: () => [{ stop }] })
    render(<PatientPhotoField onChange={onChange} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole("button", { name: /usar c[aá]mara/i }))
    await waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled())
    await user.click(screen.getByRole("button", { name: /cancelar/i }))
    await waitFor(() => expect(stop).toHaveBeenCalled())
  })
})

describe("HU-0019 — Cliente de subida (frontend)", () => {
  beforeEach(() => api.post.mockReset())

  it("TCN-PE-FOT-ADM-015 — convierte el visor de Drive en una URL de imagen", async () => {
    api.post.mockResolvedValue({ data: { url: "https://drive.google.com/file/d/abc123/view?usp=drivesdk", filePath: "abc123" } })
    const url = await uploadPatientImageApi(new File(["x"], "foto.jpg", { type: "image/jpeg" }))
    expect(url).toBe("https://drive.google.com/uc?export=view&id=abc123")
    const [path, body] = api.post.mock.calls[0]
    expect(path).toBe("/api/v1/patients/upload-image")
    expect((body as FormData).get("image")).toBeInstanceOf(File)
  })

  it("TCN-PE-FOT-ADM-015 — una URL que no es de Drive se usa tal cual", async () => {
    api.post.mockResolvedValue({ data: { url: "https://cdn.example.com/p/abc.webp", filePath: "abc" } })
    expect(await uploadPatientImageApi(new File(["x"], "foto.jpg", { type: "image/jpeg" }))).toBe("https://cdn.example.com/p/abc.webp")
  })
})
