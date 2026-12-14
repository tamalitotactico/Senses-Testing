import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { apiAs } from "../../support/api"
import { createPatient, type CreatedPatient } from "../../support/data"
import { jpeg, MINIMAL_PDF, padTo } from "../../support/images"
import { driveReset, driveState, expectTestBackend } from "../../support/testBackend"
import { FRONT_FEATURES } from "../../../support/frontSource"
import { BACK_URL } from "../../../paths"

/**
 * Catálogo de Pruebas — HU-0019 (Captura y visualización de fotografía del paciente)
 * Módulos D y E: captura/carga en la ficha del paciente y foto en la cabecera de la HC.
 *
 * Implementación probada (Front main @ e27bc77): PatientPhotoField ("Subir imagen", "Usar cámara",
 * "Quitar") dentro de PatientForm; la foto se SUBE AL GUARDAR y luego se envía `imageUrl`.
 * Se activa solo si el frontend maneja la foto (support/frontSource.ts).
 */
const NOT_BUILT =
  "NO CONSTRUIDO: el frontend no maneja la foto del paciente (no hay 'imageUrl' en features/patients ni clinical-histories)"

const photoInput = (page: Page) => page.locator('input[type="file"][accept="image/*"]')
const preview = (page: Page) => page.getByAltText("Vista previa de la fotografía del paciente")
const headerPhoto = (page: Page) => page.getByAltText(/^Fotografía de /)
const brokenImages = (page: Page) => page.$$eval("img", (imgs) => imgs.filter((i) => i.complete && i.naturalWidth === 0).length)
const isLoaded = (locator: ReturnType<Page["locator"]>) =>
  locator.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)

/** Sube una foto real por la API (Drive simulado) y devuelve una URL que el navegador puede cargar. */
const servedPhotoUrl = async () => {
  await driveReset()
  const api = await apiAs("admission")
  await api.post("/api/v1/patients/upload-image", {
    multipart: { image: { name: "foto.jpg", mimeType: "image/jpeg", buffer: await jpeg({ width: 600, height: 800 }) } },
  })
  const [file] = (await driveState()).files
  return `${BACK_URL}/__test__/drive-mock/files/${file.id}`
}

/** Oculta React Query Devtools (solo existe en modo desarrollo y tapa los botones de la esquina). */
const hideDevtools = (page: Page) =>
  page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style")
      style.textContent = ".tsqd-parent-container, .tsqd-open-btn-container { display: none !important; }"
      document.head.appendChild(style)
    })
  })

const openEdit = async (page: Page, patient: CreatedPatient) => {
  await hideDevtools(page)
  await page.goto(`/patient/${patient.id}`)
  await page.getByRole("button", { name: /editar/i }).click()
  await expect(page.getByRole("button", { name: /subir imagen/i })).toBeVisible()
}

/**
 * Paciente editable desde la ficha: registrado con religión y SIN encuesta (como quien se registra sin
 * abrir la información opcional). Otros perfiles son defectos propios: sin religión (045), segunda
 * edición / con encuesta (048).
 */
const editablePatient = (extra: Record<string, unknown> = {}) => createPatient({ body: { religion: "Católica", ...extra } })

/**
 * Pulsa "Guardar" como un usuario real: si el formulario exige el consentimiento de datos (ver 047),
 * lo marca y vuelve a guardar.
 */
const saveEdit = async (page: Page) => {
  const save = page.getByRole("button", { name: /^guardar$/i })
  await save.click()
  const consent = page.getByRole("checkbox", { name: /tratamiento de mis datos/i })
  const asked = await consent.waitFor({ state: "visible", timeout: 2000 }).then(() => true, () => false)
  // Si el guardado ya cerró el diálogo, el checkbox desaparece: no hay que esperar por él.
  const unchecked = asked && (await consent.isChecked({ timeout: 2000 }).then((v) => !v, () => false))
  if (unchecked) {
    await consent.check()
    await save.click()
  }
}

const waitPut = (page: Page, patient: CreatedPatient, timeout = 30_000) =>
  page.waitForResponse((r) => r.request().method() === "PUT" && r.url().includes(`/patients/${patient.id}`), { timeout })

const patientFromApi = async (id: string) => {
  const api = await apiAs("admission")
  return (await api.get(`/api/v1/patients/${id}`)).json()
}

test.describe("HU-0019 — Captura y carga de la foto (Admisión)", () => {
  test.skip(!FRONT_FEATURES.patientPhoto, NOT_BUILT)
  test.use({ storageState: storageStateFor("admission") })

  test("TCN-PE-FOT-ADM-023 — subir una foto desde archivo muestra la vista previa (CA1)", async ({ page }, testInfo) => {
    await page.goto("/patients/create")
    await expect(page.getByText("Sin foto")).toBeVisible()
    await photoInput(page).setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: await jpeg({ width: 800, height: 800 }) })
    await expect(preview(page)).toBeVisible()
    expect(await preview(page).getAttribute("src")).toMatch(/^blob:/)
    await evidence(page, testInfo, "vista-previa-foto")
  })

  test("TCN-PE-FOT-ADM-027 — un PDF se rechaza en el cliente con mensaje", async ({ page }, testInfo) => {
    await page.goto("/patients/create")
    await photoInput(page).setInputFiles({ name: "documento.pdf", mimeType: "application/pdf", buffer: MINIMAL_PDF })
    await expect(page.getByText(/archivo de imagen v[aá]lido|formato|tipo de archivo/i)).toBeVisible()
    await expect(preview(page)).toHaveCount(0)
    await evidence(page, testInfo, "pdf-rechazado")
  })

  test("TCN-PE-FOT-ADM-028 — una imagen de más de 10 MB se rechaza en el cliente", async ({ page }, testInfo) => {
    await page.goto("/patients/create")
    const big = padTo(await jpeg({ width: 800, height: 800 }), 15 * 1024 * 1024)
    await photoInput(page).setInputFiles({ name: "grande.jpg", mimeType: "image/jpeg", buffer: big })
    await expect(page.getByText("La imagen no debe superar los 10 MB.")).toBeVisible()
    await expect(preview(page)).toHaveCount(0)
    await evidence(page, testInfo, "imagen-grande-rechazada")
  })

  test("TCN-PE-FOT-ADM-029 — 'Quitar' descarta la foto elegida antes de guardar", async ({ page }) => {
    await page.goto("/patients/create")
    await photoInput(page).setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: await jpeg({ width: 400, height: 400 }) })
    await expect(preview(page)).toBeVisible()
    await page.getByRole("button", { name: /quitar/i }).click()
    await expect(preview(page)).toHaveCount(0)
    await expect(page.getByText("Sin foto")).toBeVisible()
  })

  test("TCN-PE-FOT-ADM-030 — cambiar la foto al editar la sube (comprimida) y la guarda (CA1)", async ({ page }, testInfo) => {
    await expectTestBackend()
    await driveReset()
    const patient = await editablePatient()
    await openEdit(page, patient)
    await photoInput(page).setInputFiles({ name: "nueva.jpg", mimeType: "image/jpeg", buffer: await jpeg({ width: 2400, height: 1800 }) })
    await expect(preview(page)).toBeVisible()
    await evidence(page, testInfo, "edicion-foto-elegida")
    const put = waitPut(page, patient)
    await saveEdit(page)
    const response = await put
    const sent = response.request().postDataJSON() ?? {}
    await testInfo.attach("put-enviado", { body: JSON.stringify(sent, null, 2), contentType: "application/json" })
    expect(sent.imageUrl, "El PUT no envía la foto subida").toBeTruthy()
    expect(response.status(), `El backend rechazó la edición: ${(await response.text()).slice(0, 200)}`).toBe(200)
    const [stored] = (await driveState()).files
    expect(stored?.mimeType, "La foto no pasó por la subida al backend").toBe("image/webp")
    await expect.poll(async () => (await patientFromApi(patient.id)).imageUrl).toBe(sent.imageUrl)
  })

  test("TCN-PE-FOT-ADM-019 — quitar la foto al editar la elimina del paciente (CA1)", async ({ page }, testInfo) => {
    await expectTestBackend()
    const patient = await editablePatient({ imageUrl: await servedPhotoUrl() })
    await openEdit(page, patient)
    await expect(preview(page)).toBeVisible()
    await page.getByRole("button", { name: /quitar/i }).click()
    await expect(page.getByText("Sin foto")).toBeVisible()
    const put = waitPut(page, patient)
    await saveEdit(page)
    const response = await put
    expect(response.request().postDataJSON()).toHaveProperty("imageUrl", null)
    expect(response.status(), `El backend rechazó la edición: ${(await response.text()).slice(0, 200)}`).toBe(200)
    await expect.poll(async () => (await patientFromApi(patient.id)).imageUrl).toBeNull()
    await evidence(page, testInfo, "foto-quitada")
  })

  test("TCN-PE-FOT-ADM-048 — un paciente ya editado (o con encuesta) se puede volver a editar y cambiar su foto (CA1)", async ({ page }, testInfo) => {
    const patient = await editablePatient()
    // Primera edición: funciona y deja registrada la encuesta (consentimiento).
    await openEdit(page, patient)
    const first = waitPut(page, patient)
    await saveEdit(page)
    expect((await first).status(), "Precondición: la primera edición debe guardarse").toBe(200)
    // Segunda edición: cambiar la foto.
    await openEdit(page, patient)
    await photoInput(page).setInputFiles({ name: "segunda.jpg", mimeType: "image/jpeg", buffer: await jpeg({ width: 400, height: 400 }) })
    const second = waitPut(page, patient)
    await saveEdit(page)
    const response = await second
    const body = await response.text()
    await page.waitForTimeout(500)
    await evidence(page, testInfo, "segunda-edicion-rechazada")
    await testInfo.attach("respuesta-segunda-edicion", { body, contentType: "application/json" })
    expect(
      response.status(),
      `La segunda edición falla: el frontend reenvía intakeInfo con nulls y el backend responde "${JSON.parse(body).message}"`
    ).toBe(200)
  })

  test("TCN-PE-FOT-ADM-045 — se puede editar (y cambiar la foto) de un paciente registrado sin religión (CA1)", async ({ page }, testInfo) => {
    const patient = await createPatient() // religión es opcional: queda null, como en la mayoría de pacientes
    await openEdit(page, patient)
    await photoInput(page).setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: await jpeg({ width: 400, height: 400 }) })
    const put = waitPut(page, patient, 5000).catch(() => null)
    await page.getByRole("button", { name: /^guardar$/i }).click()
    const response = await put
    await evidence(page, testInfo, "editar-paciente-sin-religion")
    await expect(
      page.getByText(/Expected string, received null/i),
      'El formulario bloquea el guardado: "Religión: Expected string, received null"'
    ).toHaveCount(0)
    expect(response, "No se envió el PUT: el formulario no deja guardar").not.toBeNull()
  })

  test("TCN-PE-FOT-ADM-047 — cambiar la foto de un paciente sin consentimiento registrado no obliga a marcarlo", async ({ page }, testInfo) => {
    const patient = await editablePatient() // registrado sin abrir la información opcional
    await openEdit(page, patient)
    await photoInput(page).setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: await jpeg({ width: 400, height: 400 }) })
    const put = waitPut(page, patient, 5000).catch(() => null)
    await page.getByRole("button", { name: /^guardar$/i }).click() // SIN marcar el consentimiento
    const response = await put
    await evidence(page, testInfo, "editar-foto-sin-consentimiento")
    expect(
      response,
      "Para cambiar la foto se exige marcar 'Acepto el tratamiento de mis datos personales' (mensaje: 'obligatorio para registrar')"
    ).not.toBeNull()
  })

  test('TCN-PE-FOT-ADM-046 — editar no convierte campos vacíos del apoderado en el texto "null"', async ({ page }) => {
    const patient = await editablePatient()
    await openEdit(page, patient)
    const put = waitPut(page, patient)
    await saveEdit(page)
    const sent = (await put).request().postDataJSON() ?? {}
    for (const field of ["parentFullName", "parentDni", "parentPhoneNumber"]) {
      expect(sent[field], `Se envía ${field} = "${sent[field]}"`).not.toBe("null")
    }
  })

  test("TCN-PE-FOT-ADM-049 — la URL escrita a mano no admite imágenes de dominios externos", async ({ page }, testInfo) => {
    const patient = await editablePatient()
    await openEdit(page, patient)
    const urlField = page.getByPlaceholder("https://ejemplo.com/foto.jpg")
    await expect(urlField, "La ficha no tiene el campo de URL de la foto").toBeVisible()
    await urlField.fill("https://tracker.example.com/pixel.png")
    await urlField.blur()
    const put = waitPut(page, patient, 10_000).catch(() => null)
    await saveEdit(page)
    const response = await put
    await evidence(page, testInfo, "url-externa-en-la-foto")
    const saved = (await patientFromApi(patient.id)).imageUrl
    expect(saved, `Se guardó una foto alojada en un dominio externo (PUT ${response?.status()})`).not.toBe(
      "https://tracker.example.com/pixel.png"
    )
  })

  test("TCN-PE-FOT-ADM-032 — si la subida falla se avisa, no se guarda y se puede reintentar", async ({ page }, testInfo) => {
    const patient = await editablePatient()
    const writes: string[] = []
    page.on("request", (r) => r.method() === "PUT" && r.url().includes("/patients/") && writes.push(r.url()))
    await page.route("**/upload-image", (route) => route.fulfill({ status: 500, contentType: "application/json", body: '{"message":"falla"}' }))
    await openEdit(page, patient)
    await photoInput(page).setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: await jpeg({ width: 400, height: 400 }) })
    await saveEdit(page)
    await expect(page.locator("[data-sonner-toast]").first(), "No se avisa el error de subida").toBeVisible()
    await evidence(page, testInfo, "error-subida-foto")
    expect(writes, "Se guardó el paciente aunque la foto falló").toEqual([])
    await expect(page.getByRole("button", { name: /^guardar$/i }), "Se perdió el modo edición").toBeVisible()
  })

  test("TCN-PE-FOT-ADM-041 — tras un error de subida, la vista previa conserva la foto elegida", async ({ page }, testInfo) => {
    const patient = await editablePatient()
    await page.route("**/upload-image", (route) => route.fulfill({ status: 500, contentType: "application/json", body: '{"message":"falla"}' }))
    await openEdit(page, patient)
    await photoInput(page).setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: await jpeg({ width: 400, height: 400 }) })
    await saveEdit(page)
    await expect(page.locator("[data-sonner-toast]").first(), "No se avisa el error de subida").toBeVisible()
    await evidence(page, testInfo, "vista-previa-tras-error")
    await expect(
      preview(page),
      "La vista previa vuelve a 'Sin foto' pero el formulario reintentará subir la foto elegida"
    ).toBeVisible({ timeout: 3000 })
  })
})

test.describe("HU-0019 — Cámara no disponible", () => {
  test.skip(!FRONT_FEATURES.camera, "NO CONSTRUIDO: el frontend no usa la cámara web (no hay getUserMedia)")
  test.use({ storageState: storageStateFor("admission"), permissions: [] })

  test("TCN-PE-FOT-ADM-025 — permiso de cámara denegado: aviso y 'Subir imagen' sigue disponible", async ({ page }, testInfo) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"))
    })
    await page.goto("/patients/create")
    await page.getByRole("button", { name: /usar c[aá]mara/i }).click()
    await expect(page.getByRole("dialog").getByText(/c[aá]mara/i)).toBeVisible()
    await expect(page.getByRole("button", { name: /capturar/i })).toBeDisabled()
    await evidence(page, testInfo, "camara-permiso-denegado")
    await page.getByRole("button", { name: /cancelar/i }).click()
    await expect(page.getByRole("button", { name: /subir imagen/i })).toBeEnabled()
  })

  test("TCN-PE-FOT-ADM-026 — equipo sin cámara: se avisa y no se puede capturar", async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Requested device not found", "NotFoundError"))
    })
    await page.goto("/patients/create")
    await page.getByRole("button", { name: /usar c[aá]mara/i }).click()
    await expect(page.getByRole("dialog").getByText(/c[aá]mara/i)).toBeVisible()
    await expect(page.getByRole("button", { name: /capturar/i })).toBeDisabled()
  })
})

test.describe("HU-0019 — Foto en la cabecera de la Historia Clínica (CA2)", () => {
  test.skip(!FRONT_FEATURES.patientPhoto, NOT_BUILT)
  let withPhoto: CreatedPatient
  let withoutPhoto: CreatedPatient
  let brokenPhoto: CreatedPatient

  test.beforeAll(async () => {
    await expectTestBackend()
    const url = await servedPhotoUrl()
    withPhoto = await createPatient({ psychologist: true, body: { imageUrl: url } })
    withoutPhoto = await createPatient({ psychologist: true })
    brokenPhoto = await createPatient({ body: { imageUrl: `${BACK_URL}/__test__/drive-mock/files/noexiste` } })
  })

  test.describe("Gerente", () => {
    test.use({ storageState: storageStateFor("admin") })

    test("TCN-PE-FOT-ADM-033 — el Gerente ve la foto en la cabecera", async ({ page }, testInfo) => {
      await page.goto(`/clinical-histories/${withPhoto.clinicalHistoryId}`)
      await expect(headerPhoto(page)).toBeVisible()
      await expect.poll(() => isLoaded(headerPhoto(page))).toBe(true)
      await evidence(page, testInfo, "cabecera-gerente")
    })

    test("TCN-PE-FOT-ADM-036 — paciente sin foto: iniciales, sin imagen rota", async ({ page }, testInfo) => {
      await page.goto(`/clinical-histories/${withoutPhoto.clinicalHistoryId}`)
      await expect(page.getByText(withoutPhoto.dni).first()).toBeVisible()
      await expect(headerPhoto(page)).toHaveCount(0)
      await expect(page.getByText("QP", { exact: true })).toBeVisible()
      expect(await brokenImages(page)).toBe(0)
      await evidence(page, testInfo, "cabecera-sin-foto")
    })

    test("TCN-PE-FOT-ADM-037 — URL de la foto rota: vuelve a las iniciales, sin imagen rota", async ({ page }, testInfo) => {
      await page.goto(`/clinical-histories/${brokenPhoto.clinicalHistoryId}`)
      await expect(page.getByText(brokenPhoto.dni).first()).toBeVisible()
      await page.waitForLoadState("networkidle")
      await evidence(page, testInfo, "cabecera-foto-rota")
      expect(await brokenImages(page), "La cabecera muestra una imagen rota (no hay fallback onError)").toBe(0)
    })

    test("TCN-PE-FOT-ADM-038 — foto vertical recortada en marco fijo, sin deformarse", async ({ page }) => {
      await page.goto(`/clinical-histories/${withPhoto.clinicalHistoryId}`)
      await expect(headerPhoto(page)).toBeVisible()
      expect(await headerPhoto(page).evaluate((img) => getComputedStyle(img).objectFit)).toBe("cover")
      const box = await headerPhoto(page).boundingBox()
      expect(Math.round(box!.width)).toBe(Math.round(box!.height))
    })
  })

  test.describe("Psicólogo", () => {
    test.use({ storageState: storageStateFor("psychologist") })

    test("TCN-PE-FOT-ADM-034 — el Psicólogo ve la foto en la cabecera", async ({ page }, testInfo) => {
      await page.goto(`/clinical-history/${withPhoto.clinicalHistoryId}`)
      await expect(headerPhoto(page)).toBeVisible()
      await expect.poll(() => isLoaded(headerPhoto(page))).toBe(true)
      await evidence(page, testInfo, "cabecera-psicologo")
    })

    test("TCN-PE-FOT-ADM-031 — el Psicólogo puede subir o tomar la foto de su paciente (actor CA1)", async ({ page }, testInfo) => {
      await page.goto(`/clinical-history/${withoutPhoto.clinicalHistoryId}`)
      await expect(page.getByText(withoutPhoto.dni).first()).toBeVisible()
      await evidence(page, testInfo, "psicologo-sin-opcion-de-foto")
      await expect(
        page.getByRole("button", { name: /subir imagen|usar c[aá]mara/i }).first(),
        "El Psicólogo no tiene ninguna pantalla para subir o tomar la foto"
      ).toBeVisible({ timeout: 3000 })
    })
  })

  test.describe("Admisión", () => {
    test.use({ storageState: storageStateFor("admission") })

    test("TCN-PE-FOT-ADM-035 — Admisión ve la foto en la cabecera de la Historia Clínica", async ({ page }, testInfo) => {
      await page.goto(`/clinical-histories/${withPhoto.clinicalHistoryId}`)
      await evidence(page, testInfo, "cabecera-admision")
      await expect(headerPhoto(page), "Admisión no tiene acceso a la Historia Clínica").toBeVisible({ timeout: 5000 })
    })
  })
})
