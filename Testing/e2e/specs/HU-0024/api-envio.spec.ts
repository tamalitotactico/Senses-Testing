import { test, expect } from "@playwright/test"
import { userIdByEmail } from "../../support/data"
import { buzon, detalle, enviar, filaSugerencia, formulario, historial, token } from "../../support/buzon"

/**
 * Catálogo de Pruebas — HU-0024 (Buzón de sugerencias del personal, gestionado por RR. HH.)
 * Módulos A (acceso), B (formulario), C (anonimato y contacto) y D (ficha física). Backend real.
 * El anonimato se verifica en la BASE, no solo en la respuesta.
 */

test.describe("HU-0024 — Acceso por rol (A)", () => {
  for (const role of ["admission", "cashier", "psychologist"] as const) {
    test(`TCN-PE-BUZ-RRH-001 — el personal (${role}) envía una sugerencia y consulta los catálogos del formulario (CA1)`, async () => {
      expect((await buzon(role, "get", "/catalogs")).status, "catálogos").toBe(200)
      const r = await buzon(role, "post", "", { data: formulario() })
      expect(r.status, r.text.slice(0, 200)).toBe(201)
    })
  }

  test("TCN-PE-BUZ-RRH-002 — RR. HH. registra como ficha física (canal PHYSICAL_FORM)", async () => {
    const receipt = await enviar("hr")
    expect((await filaSugerencia(receipt.id)).channel).toBe("PHYSICAL_FORM")
  })

  test("TCN-PE-BUZ-RRH-003 — Gerencia no envía ni gestiona el buzón (gestión exclusiva de RR. HH.)", async () => {
    const receipt = await enviar("admission")
    expect((await buzon("admin", "post", "", { data: formulario() })).status, "envío").toBe(403)
    expect((await buzon("admin", "get", "")).status, "bandeja").toBe(403)
    expect((await buzon("admin", "get", `/${receipt.id}`)).status, "detalle").toBe(403)
    expect((await buzon("admin", "get", "/report")).status, "reporte").toBe(403)
  })

  test("TCN-PE-BUZ-RRH-004 — un psicólogo en formación (rol Interno) puede enviar su sugerencia (CA1)", async () => {
    const r = await buzon("internal", "post", "", { data: formulario({ respondentType: "PSYCHOLOGIST_IN_TRAINING" }) })
    expect(
      r.status,
      `respondió ${r.status} "${r.body?.message}": el formulario ofrece "Psicólogo(a) en formación" y el frontend habilita /suggestions/new para INTERNAL, pero el backend no lo incluye en SUGGESTION_SENDERS`
    ).toBe(201)
  })

  test("TCN-PE-BUZ-RRH-005 — solo RR. HH. accede a bandeja, detalle, gestión, acciones y reporte (CA4)", async () => {
    const receipt = await enviar("cashier")
    for (const role of ["admission", "cashier", "psychologist", "internal", "admin"] as const) {
      expect((await buzon(role, "get", "")).status, `${role} bandeja`).toBe(403)
      expect((await buzon(role, "get", `/${receipt.id}`)).status, `${role} detalle`).toBe(403)
      expect((await buzon(role, "patch", `/${receipt.id}`, { data: { expectedVersion: 1, priority: "HIGH" } })).status, `${role} gestión`).toBe(403)
      expect((await buzon(role, "post", `/${receipt.id}/actions`, { data: { expectedVersion: 1, action: "x" } })).status, `${role} acción`).toBe(403)
      expect((await buzon(role, "get", "/report")).status, `${role} reporte`).toBe(403)
    }
  })

  test("TCN-PE-BUZ-RRH-006 — sin sesión todos los endpoints responden 401", async () => {
    for (const [method, path] of [["get", "/catalogs"], ["post", ""], ["get", ""], ["get", "/report"], ["post", "/public"]] as const) {
      expect((await buzon(null, method, path, method === "post" ? { data: formulario() } : {})).status, `${method} ${path}`).toBe(401)
    }
  })
})

test.describe("HU-0024 — Formulario: validaciones (B)", () => {
  const rechaza = async (overrides: Record<string, unknown>, path: string) => {
    const r = await buzon("admission", "post", "", { data: formulario(overrides) })
    expect(r.status, JSON.stringify(overrides).slice(0, 80)).toBe(400)
    expect(r.body.errors.map((e: { path: string }) => e.path), JSON.stringify(r.body.errors)).toContain(path)
  }

  test("TCN-PE-BUZ-RRH-007 — campos obligatorios: procedencia, tipo, área, descripción, contacto e importancia (CA1)", async () => {
    for (const field of ["respondentType", "recordType", "area", "message", "contactConsent", "perceivedImportance"]) {
      await rechaza({ [field]: undefined }, field)
    }
  })

  test("TCN-PE-BUZ-RRH-008 — límites de longitud y descripción en blanco (valores límite)", async () => {
    expect((await buzon("admission", "post", "", { data: formulario({ message: `${token()} ${"x".repeat(1987)}`.slice(0, 2000) }) })).status, "2000").toBe(201)
    await rechaza({ message: "x".repeat(2001) }, "message")
    await rechaza({ message: "   " }, "message")
    expect((await buzon("admission", "post", "", { data: formulario({ improvementProposal: "p".repeat(1000) }) })).status, "propuesta 1000").toBe(201)
    await rechaza({ improvementProposal: "p".repeat(1001) }, "improvementProposal")
    await rechaza({ area: "OTHER", areaOther: "a".repeat(201) }, "areaOther")
  })

  test("TCN-PE-BUZ-RRH-009 — 'Otro' exige especificar; especificar sin elegir 'Otro' se rechaza", async () => {
    await rechaza({ respondentType: "OTHER" }, "respondentTypeOther")
    await rechaza({ area: "OTHER", areaOther: "   " }, "areaOther")
    await rechaza({ areaOther: "Cafetería" }, "areaOther")
    const ok = await buzon("admission", "post", "", { data: formulario({ respondentType: "OTHER", respondentTypeOther: "Practicante de admisión", area: "OTHER", areaOther: "Cafetería" }) })
    expect(ok.status).toBe(201)
  })

  test("TCN-PE-BUZ-RRH-010 — desde el sistema solo se aceptan procedencias del personal (paciente o familiar no)", async () => {
    await rechaza({ respondentType: "PATIENT" }, "respondentType")
    await rechaza({ respondentType: "COMPANION" }, "respondentType")
  })

  test("TCN-PE-BUZ-RRH-011 — el remitente no puede fijar autor, canal, estado ni código (anti-suplantación)", async () => {
    for (const extra of [{ authorId: await userIdByEmail("admin@gmail.com") }, { channel: "PHYSICAL_FORM" }, { status: "CLOSED" }, { code: "SUG-2026-999" }, { isAnonymous: false }]) {
      const r = await buzon("admission", "post", "", { data: { ...formulario(), ...extra } })
      expect(r.status, JSON.stringify(extra)).toBe(400)
    }
  })

  test("TCN-PE-BUZ-RRH-012 — código correlativo con prefijo por tipo y año (SUG, OBS, REC, SIT)", async () => {
    const year = new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "America/Lima" }).format(new Date())
    const codes: string[] = []
    for (const [recordType, prefix] of [["SUGGESTION", "SUG"], ["OBSERVATION", "OBS"], ["RECOGNITION", "REC"], ["IMPROVEMENT_NEEDED", "SIT"]]) {
      const receipt = await enviar("psychologist", { recordType })
      expect(receipt.code).toMatch(new RegExp(`^${prefix}-${year}-\\d{3,}$`))
      codes.push(receipt.code)
    }
    const numbers = codes.map((c) => Number(c.split("-")[2]))
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b))
    expect(new Set(numbers).size).toBe(4)
  })

  test("TCN-PE-BUZ-RRH-013 — el recibo solo devuelve id, código, estado y fecha (no reenvía el contenido)", async () => {
    const r = await buzon("admission", "post", "", { data: formulario({ contactConsent: true, contactName: "Rosa QA" }) })
    expect(Object.keys(r.body).sort()).toEqual(["code", "createdAt", "id", "status"])
    expect(r.body.status).toBe("NEW")
  })
})

test.describe("HU-0024 — Anonimato y datos de contacto (C)", () => {
  test("TCN-PE-BUZ-RRH-014 — un envío anónimo no guarda al usuario, ni contacto, ni lo registra en el historial (CA2)", async () => {
    const receipt = await enviar("admission", { contactConsent: false })
    const row = await filaSugerencia(receipt.id)
    expect(row).toMatchObject({ isAnonymous: true, authorId: null, contactConsent: false, contactName: null, contactPhone: null, contactConsentAt: null, channel: "SYSTEM" })
    const events = await historial(receipt.id)
    expect(events.map((e) => [e.event, e.changedById])).toEqual([["RECEIVED", null]])
    const view = await detalle(receipt.id)
    expect(view.author).toBeNull()
  })

  test("TCN-PE-BUZ-RRH-015 — anónimo con nombre o celular se rechaza (no se guardan datos sin consentimiento)", async () => {
    for (const extra of [{ contactName: "Ana" }, { contactPhone: "987654321" }]) {
      const r = await buzon("admission", "post", "", { data: formulario({ contactConsent: false, ...extra }) })
      expect(r.status, JSON.stringify(extra)).toBe(400)
    }
  })

  test("TCN-PE-BUZ-RRH-016 — identificado: guarda al autor, el contacto y la fecha del consentimiento (CA2)", async () => {
    const receipt = await enviar("cashier", { contactConsent: true, contactName: "Carla QA", contactPhone: "987 654 321" })
    const row = await filaSugerencia(receipt.id)
    expect(row).toMatchObject({ isAnonymous: false, authorId: await userIdByEmail("cashier@gmail.com"), contactName: "Carla QA", contactPhone: "+51987654321" })
    expect(row.contactConsentAt).not.toBeNull()
    const view = await detalle(receipt.id)
    expect(view.author).toMatchObject({ firstName: expect.any(String) })
    expect(Object.keys(view.author).sort(), "solo id y nombres del autor").toEqual(["firstName", "id", "lastName"])
  })

  test("TCN-PE-BUZ-RRH-017 — el celular se normaliza a E.164; inválido o con extensión se rechaza", async () => {
    for (const [input, stored] of [["987654321", "+51987654321"], ["+51 987-654-321", "+51987654321"], ["+44 7400 123456", "+447400123456"]]) {
      const receipt = await enviar("admission", { contactConsent: true, contactPhone: input })
      expect((await filaSugerencia(receipt.id)).contactPhone, input).toBe(stored)
    }
    for (const input of ["12345", "abcdefghi", "987654321 ext. 12"]) {
      expect((await buzon("admission", "post", "", { data: formulario({ contactConsent: true, contactPhone: input }) })).status, input).toBe(400)
    }
  })

  test("TCN-PE-BUZ-RRH-018 — con consentimiento, nombre y celular son opcionales", async () => {
    const receipt = await enviar("psychologist", { contactConsent: true })
    expect(await filaSugerencia(receipt.id)).toMatchObject({ isAnonymous: false, contactName: null, contactPhone: null })
  })

  test("TCN-PE-BUZ-RRH-019 — la bandeja no muestra contacto ni autor; el detalle solo a RR. HH.", async () => {
    const tag = token()
    await enviar("admission", { message: `Con contacto ${tag}`, contactConsent: true, contactName: `Nombre ${tag}`, contactPhone: "987654321" })
    const list = await buzon("hr", "get", "", { params: { q: tag } })
    expect(list.body.data).toHaveLength(1)
    for (const key of ["contactName", "contactPhone", "authorId", "author", "contactConsent"]) {
      expect(Object.keys(list.body.data[0]), key).not.toContain(key)
    }
    expect(list.text).not.toContain(`Nombre ${tag}`)
  })
})

test.describe("HU-0024 — Ficha física registrada por RR. HH. (D)", () => {
  test("TCN-PE-BUZ-RRH-020 — ficha física: importancia opcional, sin autor aunque haya consentimiento, historial con el transcriptor", async () => {
    const receipt = await enviar("hr", { perceivedImportance: null, contactConsent: true, contactName: "Firmante de la ficha", contactPhone: "987111222" })
    const row = await filaSugerencia(receipt.id)
    expect(row).toMatchObject({ channel: "PHYSICAL_FORM", perceivedImportance: null, authorId: null, contactName: "Firmante de la ficha", isAnonymous: false })
    const [received] = await historial(receipt.id)
    expect(received.changedById, "RR. HH. que transcribe").toBe(await userIdByEmail("hr@gmail.com"))
  })
})
