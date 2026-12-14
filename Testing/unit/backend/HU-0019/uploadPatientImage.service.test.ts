import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import sharp from "sharp"

/**
 * Catálogo de Pruebas — HU-0019 (Captura y visualización de fotografía del paciente)
 * Módulo A: procesamiento y compresión — Backend (uploadPatientImageService).
 *
 * `sharp` es el REAL del backend (se mide lo que realmente se almacenaría).
 * Back reemplazó Google Drive por `uploadBufferToCloudStorage` (GCS en producción, carpeta local
 * `uploads/` fuera de producción): se intercepta la escritura del archivo, no la lógica de nombres.
 */
const { drive } = vi.hoisted(() => ({
  drive: { upload: vi.fn() },
}))
vi.mock("fs", async () => {
  const actual = await vi.importActual<typeof import("fs")>("fs")
  const writeFileSync = (ruta: string, buffer: Buffer) => {
    const normal = String(ruta).split("\\").join("/")
    return drive.upload(buffer, normal.split("/").pop(), normal)
  }
  const mod = { ...actual, writeFileSync, mkdirSync: () => undefined }
  return { ...mod, default: mod }
})
vi.mock("@back/lib/prisma", () => ({ default: {} }))

import { uploadPatientImageService } from "@back/features/patients/service"

/** Ruido determinista: pesa como una foto real (el ruido casi no comprime). */
const noise = (width: number, height: number, channels = 3) => {
  const buffer = Buffer.alloc(width * height * channels)
  let x = 11
  for (let i = 0; i < buffer.length; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    buffer[i] = (x >> 16) & 0xff
  }
  return buffer
}
const jpeg = (width: number, height: number, orientation?: number) => {
  let image = sharp(noise(width, height), { raw: { width, height, channels: 3 } })
  if (orientation) image = image.withMetadata({ orientation })
  return image.jpeg({ quality: 92 }).toBuffer()
}

/** Buffer y nombre del archivo que el servicio almacenó en la última llamada. */
const uploaded = () => drive.upload.mock.calls.at(-1)![0] as Buffer
const uploadedName = () => drive.upload.mock.calls.at(-1)![1] as string

describe("HU-0019 — Procesamiento y compresión de la foto (backend)", () => {
  beforeEach(() => {
    drive.upload.mockReset()
  })
  afterEach(() => undefined)

  it("TCN-PE-FOT-ADM-001 — imagen grande se reduce a 1024 px manteniendo la proporción (CA3)", async () => {
    await uploadPatientImageService(await jpeg(3000, 2000), "foto.jpg")
    const meta = await sharp(uploaded()).metadata()
    expect({ width: meta.width, height: meta.height }).toEqual({ width: 1024, height: 683 })
  })

  it("TCN-PE-FOT-ADM-002 — imagen pequeña no se agranda (CA3)", async () => {
    await uploadPatientImageService(await jpeg(400, 300), "chica.jpg")
    const meta = await sharp(uploaded()).metadata()
    expect({ width: meta.width, height: meta.height }).toEqual({ width: 400, height: 300 })
  })

  it("TCN-PE-FOT-ADM-003 — se almacena en WebP y más liviana que el original (CA3)", async () => {
    const original = await jpeg(3000, 2000)
    await uploadPatientImageService(original, "foto.jpg")
    const meta = await sharp(uploaded()).metadata()
    expect(meta.format).toBe("webp")
    expect(uploaded().length).toBeLessThan(original.length)
  })

  it("TCN-PE-FOT-ADM-004 — PNG con transparencia se convierte a WebP", async () => {
    const png = await sharp(noise(800, 600, 4), { raw: { width: 800, height: 600, channels: 4 } }).png().toBuffer()
    await uploadPatientImageService(png, "logo.png")
    expect((await sharp(uploaded()).metadata()).format).toBe("webp")
  })

  it("TCN-PE-FOT-ADM-004 — foto de celular con orientación EXIF queda derecha (vertical)", async () => {
    // Orientación 6 = la cámara guardó 3000x2000 pero la foto se ve vertical (2000x3000).
    await uploadPatientImageService(await jpeg(3000, 2000, 6), "celular.jpg")
    const meta = await sharp(uploaded()).metadata()
    expect(
      (meta.height ?? 0) > (meta.width ?? 0),
      `Se almacenó ${meta.width}x${meta.height}: la foto vertical quedó acostada (no se aplica la orientación EXIF antes de redimensionar)`
    ).toBe(true)
  })

  it("TCN-PE-FOT-ADM-005 — nombre almacenado: timestamp + nombre original completo + .webp", async () => {
    await uploadPatientImageService(await jpeg(200, 200), "foto.jpg")
    expect(uploadedName()).toMatch(/^\d{13}-foto\.webp$/)
    await uploadPatientImageService(await jpeg(200, 200), "foto.perfil.jpg")
    expect(uploadedName(), "Se pierde la parte del nombre después del primer punto").toMatch(/^\d{13}-foto\.perfil\.webp$/)
  })

  it("TCN-PE-FOT-ADM-006 — se guarda en la carpeta de fotos de pacientes", async () => {
    await uploadPatientImageService(await jpeg(200, 200), "foto.jpg")
    expect(drive.upload.mock.calls.at(-1)![2]).toMatch(/\/patients\/images\/[^/]+\.webp$/)
  })

  it("TCN-PE-FOT-ADM-007 — un archivo que no es imagen se rechaza como error de validación (400)", async () => {
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n")
    const error = await uploadPatientImageService(pdf, "documento.pdf").catch((e) => e)
    expect(error?.statusCode, `Respondió ${error?.statusCode} "${error?.message}"`).toBe(400)
    expect(drive.upload).not.toHaveBeenCalled()
  })

  it("TCN-PE-FOT-ADM-008 — si el almacenamiento falla, responde 500 con mensaje controlado", async () => {
    drive.upload.mockImplementationOnce(() => { throw new Error("invalid_grant: token secreto expirado") })
    const error = await uploadPatientImageService(await jpeg(200, 200), "foto.jpg").catch((e) => e)
    expect(error?.statusCode).toBe(500)
    expect(error?.message).toBe("Error al procesar y subir la imagen")
    expect(error?.message).not.toContain("token")
  })

  it("TCN-PE-FOT-ADM-040 — no conserva metadatos EXIF/GPS del archivo original (privacidad)", async () => {
    const withGps = await sharp(noise(600, 400), { raw: { width: 600, height: 400, channels: 3 } })
      .withExif({ IFD0: { Make: "QA-Phone" }, IFD3: { GPSLatitudeRef: "S", GPSLatitude: "16/1 24/1 0/1" } })
      .jpeg()
      .toBuffer()
    expect((await sharp(withGps).metadata()).exif, "precondición: el original tiene EXIF").toBeDefined()
    await uploadPatientImageService(withGps, "gps.jpg")
    expect((await sharp(uploaded()).metadata()).exif).toBeUndefined()
  })
})
