import { test, expect, request } from "@playwright/test"
import { apiAs, bodyOf } from "../../support/api"
import { sql } from "../../support/db"
import { createPatient, uniqueDni, basePatientPayload, patientByDni } from "../../support/data"
import { jpeg, jpegWithGps, metadataOf, padTo, MINIMAL_PDF } from "../../support/images"
import { driveFailNext, driveFile, driveReset, driveState, expectTestBackend } from "../../support/testBackend"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0019 (Captura y visualización de fotografía del paciente)
 * Módulos B y C: API de subida y persistencia de la foto — Backend REAL con Google Drive
 * simulado (e2e/support/backend-preload.cjs): se inspecciona QUÉ se almacenó y con qué permisos.
 */
const UPLOAD = "/api/v1/patients/upload-image"
const image = (buffer: Buffer, name = "foto.jpg", mimeType = "image/jpeg") => ({ image: { name, mimeType, buffer } })

const upload = async (role: RoleKey | null, multipart: Record<string, unknown>) => {
  const api = await apiAs(role)
  const response = await api.post(UPLOAD, { multipart: multipart as never })
  return { status: response.status(), body: await bodyOf(response) }
}

test.beforeAll(async () => {
  await expectTestBackend()
})
test.beforeEach(async () => {
  await driveReset()
})

test.describe("HU-0019 — Subida de la foto (API)", () => {
  test("TCN-PE-FOT-ADM-009 — sin archivo responde 400", async () => {
    const result = await upload("admission", { note: "sin imagen" })
    expect(result.status).toBe(400)
    expect(JSON.stringify(result.body)).toContain("No file uploaded")
  })

  test("TCN-PE-FOT-ADM-010 — sin sesión responde 401", async () => {
    expect((await upload(null, image(await jpeg({ width: 300, height: 300 })))).status).toBe(401)
  })

  test("TCN-PE-FOT-ADM-011 — archivo en un campo con otro nombre responde 400 con mensaje claro", async () => {
    const photo = await jpeg({ width: 300, height: 300 })
    const result = await upload("admission", { photo: { name: "foto.jpg", mimeType: "image/jpeg", buffer: photo } })
    expect(result.status, `Respuesta: ${JSON.stringify(result.body).slice(0, 200)}`).toBe(400)
  })

  test("TCN-PE-FOT-ADM-039 — lo almacenado es WebP de máximo 1024 px (CA3, de punta a punta)", async () => {
    const result = await upload("admission", image(await jpeg({ width: 3000, height: 2000 })))
    expect(result.status).toBe(200)
    const [stored] = (await driveState()).files
    expect(stored.mimeType).toBe("image/webp")
    const meta = await metadataOf(await driveFile(stored.id))
    expect({ format: meta.format, width: meta.width, height: meta.height }).toEqual({ format: "webp", width: 1024, height: 683 })
  })

  test("TCN-PE-FOT-ADM-006 — se guarda en la carpeta de fotos de pacientes", async () => {
    // Back cambió Drive por cloudStorage: la carpeta ahora es fija ("patients/images").
    await upload("admission", image(await jpeg({ width: 300, height: 300 })))
    expect((await driveState()).files[0].parents).toEqual(["patients/images"])
  })

  test("TCN-PE-FOT-ADM-040 — lo almacenado no conserva EXIF/GPS de la foto original (privacidad)", async () => {
    await upload("admission", image(await jpegWithGps(800, 600)))
    const meta = await metadataOf(await driveFile((await driveState()).files[0].id))
    expect(meta.exif).toBeUndefined()
  })

  test("TCN-PE-FOT-ADM-012 — una imagen normal (≈2 MB) se acepta", async () => {
    const photo = await jpeg({ width: 1600, height: 1200, quality: 92 })
    expect(photo.length).toBeGreaterThan(1_000_000)
    expect((await upload("admission", image(photo))).status).toBe(200)
  })

  test("TCN-PE-FOT-ADM-012 — un archivo de 25 MB se rechaza con 413 (límite de tamaño)", async () => {
    const huge = padTo(await jpeg({ width: 1200, height: 900 }), 25 * 1024 * 1024)
    const result = await upload("admission", image(huge, "enorme.jpg"))
    expect(result.status, "El backend acepta y carga en memoria archivos de cualquier tamaño").toBe(413)
  })

  test("TCN-PE-FOT-ADM-013 — un archivo que no es imagen se rechaza con 400/415", async () => {
    const result = await upload("admission", image(MINIMAL_PDF, "documento.pdf", "application/pdf"))
    expect([400, 415], `Respondió ${result.status}: ${JSON.stringify(result.body).slice(0, 150)}`).toContain(result.status)
  })

  test("TCN-PE-FOT-ADM-013 — un texto disfrazado de .jpg se rechaza con 400/415", async () => {
    const result = await upload("admission", image(Buffer.from("esto no es una imagen"), "malware.jpg"))
    expect([400, 415], `Respondió ${result.status}`).toContain(result.status)
  })

  test("TCN-PE-FOT-ADM-008 — si el almacenamiento falla responde 500 con mensaje controlado", async () => {
    await driveFailNext()
    const result = await upload("admission", image(await jpeg({ width: 300, height: 300 })))
    expect(result.status).toBe(500)
    expect((result.body as { message?: string }).message).toBe("Error al procesar y subir la imagen")
  })

  for (const [role, expected] of [
    ["admission", 200],
    ["psychologist", 200],
    ["admin", 403],
    ["cashier", 403],
    ["hr", 403],
  ] as const) {
    test(`TCN-PE-FOT-ADM-014 — rol ${role}: puede subir foto = ${expected === 200}`, async () => {
      const result = await upload(role, image(await jpeg({ width: 300, height: 300 })))
      expect(result.status, `El rol ${role} recibió ${result.status}`).toBe(expected)
    })
  }

  test("TCN-PE-FOT-ADM-015 — la URL devuelta sirve directamente como imagen (CA2)", async () => {
    const result = await upload("admission", image(await jpeg({ width: 300, height: 300 })))
    const url = (result.body as { url: string }).url
    expect(url, "Devuelve el visor web de Drive (HTML), que no funciona en <img src>").not.toMatch(/drive\.google\.com\/file\/d\/[^/]+\/view/)
    const ctx = await request.newContext()
    const r = await ctx.get(url).catch(() => null)
    const tipo = r?.headers()["content-type"] ?? ""
    await ctx.dispose()
    expect(`${r?.status()} ${tipo}`, `GET ${url} no devuelve la imagen (fuera de producción no hay ruta /uploads)`).toMatch(/^200 image\//)
  })

  test("TCN-PE-FOT-ADM-016 — la foto NO queda pública para cualquiera con el enlace", async () => {
    await upload("admission", image(await jpeg({ width: 300, height: 300 })))
    const { permissions } = await driveState()
    expect(permissions.filter((p) => p.type === "anyone"), "Se otorga lectura a 'anyone' sobre la foto del paciente").toEqual([])
  })

  test("TCN-PE-FOT-ADM-022 — subir una foto sin registrar al paciente no deja archivos huérfanos", async () => {
    await upload("admission", image(await jpeg({ width: 300, height: 300 })))
    const { files } = await driveState()
    const referenced = await sql<{ n: string }>(`SELECT count(*) AS n FROM "Patient" WHERE "imageUrl" LIKE '%' || $1 || '%'`, [files[0].name])
    expect(
      { stored: files.length, referenced: Number(referenced[0].n) },
      "La foto queda almacenada (y pública) aunque ningún paciente la use"
    ).toEqual({ stored: 0, referenced: 0 })
  })
})

test.describe("HU-0019 — Persistencia de la foto (API)", () => {
  const photoUrl = "https://drive.google.com/file/d/qa-foto-123/view?usp=drivesdk"

  test("TCN-PE-FOT-ADM-017 — crear un paciente con foto la guarda", async () => {
    const patient = await createPatient({ body: { imageUrl: photoUrl } })
    const api = await apiAs("admission")
    expect((await (await api.get(`/api/v1/patients/${patient.id}`)).json()).imageUrl).toBe(photoUrl)
  })

  test("TCN-PE-FOT-ADM-018 — imageUrl que no es URL se rechaza con 400", async () => {
    const api = await apiAs("admission")
    const dni = await uniqueDni("93")
    const response = await api.post("/api/v1/patients", { data: { ...(await basePatientPayload(dni)), imageUrl: "abc" } })
    expect(response.status()).toBe(400)
    expect(await patientByDni(dni)).toBeUndefined()
  })

  test("TCN-PE-FOT-ADM-018 — imageUrl de un dominio ajeno al almacenamiento se rechaza", async () => {
    const api = await apiAs("admission")
    const dni = await uniqueDni("93")
    const response = await api.post("/api/v1/patients", {
      data: { ...(await basePatientPayload(dni)), imageUrl: "https://tracker.example.com/pixel.png" },
    })
    expect(response.status(), "Se acepta una foto alojada en cualquier dominio").toBe(400)
  })

  test("TCN-PE-FOT-ADM-019 — al editar se cambia y luego se quita la foto (CA1)", async () => {
    const patient = await createPatient({ body: { imageUrl: photoUrl } })
    const api = await apiAs("admission")
    const newUrl = "https://drive.google.com/file/d/qa-foto-456/view?usp=drivesdk"
    expect((await api.put(`/api/v1/patients/${patient.id}`, { data: { imageUrl: newUrl } })).status()).toBe(200)
    expect((await (await api.get(`/api/v1/patients/${patient.id}`)).json()).imageUrl).toBe(newUrl)
    expect((await api.put(`/api/v1/patients/${patient.id}`, { data: { imageUrl: null } })).status()).toBe(200)
    expect((await (await api.get(`/api/v1/patients/${patient.id}`)).json()).imageUrl).toBeNull()
  })

  test("TCN-PE-FOT-ADM-021 — la historia clínica expone la foto para la cabecera (CA2)", async () => {
    const patient = await createPatient({ body: { imageUrl: photoUrl } })
    const api = await apiAs("admin")
    const history = await (await api.get(`/api/v1/clinical-histories/${patient.clinicalHistoryId}`)).json()
    expect(history.patient?.imageUrl).toBe(photoUrl)
  })

  test("TCN-PE-FOT-ADM-021 — el Psicólogo recibe la foto de su paciente en la historia (CA2)", async () => {
    const patient = await createPatient({ psychologist: true, body: { imageUrl: photoUrl } })
    const api = await apiAs("psychologist")
    const response = await api.get(`/api/v1/clinical-histories/${patient.clinicalHistoryId}`)
    expect(response.status()).toBe(200)
    expect((await response.json()).patient?.imageUrl).toBe(photoUrl)
  })

  test("TCN-PE-FOT-ADM-035 — Admisión obtiene la historia clínica para ver la foto (CA2)", async () => {
    const patient = await createPatient({ body: { imageUrl: photoUrl } })
    const api = await apiAs("admission")
    const response = await api.get(`/api/v1/clinical-histories/${patient.clinicalHistoryId}`)
    expect(response.status(), "Admisión no puede consultar la historia clínica (ver HU-0017)").toBe(200)
  })
})
