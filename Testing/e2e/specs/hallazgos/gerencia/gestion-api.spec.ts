import { test, expect } from "@playwright/test"
import { apiAs } from "../../../support/api"
import { activeOfficeId, cashierId, defecto, isoDays, psychologistId, reproduce, expectRejected } from "../../../support/hallazgos"
import { sql } from "../../../support/db"
import { userIdByEmail } from "../../../support/data"

/**
 * Catálogo de Defectos — Admin y Admisión · Módulos de gestión del Gerente · API
 * Horarios, permisos, comisiones y consultorios: reglas que el backend no hace cumplir.
 * (Los formularios de permisos sí validan fechas; la API, que es la fuente de verdad, no.)
 */
const time = (hour: number) => `1970-01-01T${String(hour).padStart(2, "0")}:00:00.000Z`

test.describe("Gerente — Horarios de trabajo (API)", () => {
  test("BUG-GER-005 — un horario de trabajo debe terminar después de iniciar", async () => {
    reproduce("BUG-GER-005", "POST /work-schedules acepta 18:00 a 09:00")
    const api = await apiAs("admin")
    const response = await api.post("/api/v1/work-schedules", {
      data: { day: "FRIDAY", startTime: time(18), endTime: time(9), userId: await psychologistId(), officeId: await activeOfficeId() },
    })
    expectRejected("BUG-GER-005", response.status(), `respondió ${response.status()}`)
  })

  test("BUG-GER-006 — no se pueden solapar dos horarios del mismo psicólogo el mismo día", async () => {
    reproduce("BUG-GER-006", "POST /work-schedules acepta horarios superpuestos")
    const api = await apiAs("admin")
    const psychologist = await psychologistId()
    const office = await activeOfficeId()

    await test.step("1. Registrar el horario JUEVES 09:00-12:00", async () => {
      const response = await api.post("/api/v1/work-schedules", {
        data: { day: "THURSDAY", startTime: time(9), endTime: time(12), userId: psychologist, officeId: office },
      })
      expect(response.status()).toBe(201)
    })
    await test.step("2. Registrar el horario JUEVES 10:00-13:00 para el mismo psicólogo", async () => {
      const response = await api.post("/api/v1/work-schedules", {
        data: { day: "THURSDAY", startTime: time(10), endTime: time(13), userId: psychologist, officeId: office },
      })
      expect(response.status(), defecto("BUG-GER-006", `respondió ${response.status()}: quedan dos horarios superpuestos`)).toBe(409)
    })
  })

  test("BUG-GER-007 — solo se asignan horarios de atención a psicólogos o internos", async () => {
    reproduce("BUG-GER-007", "POST /work-schedules acepta un usuario de Caja")
    const api = await apiAs("admin")
    const response = await api.post("/api/v1/work-schedules", {
      data: { day: "MONDAY", startTime: time(9), endTime: time(10), userId: await cashierId(), officeId: await activeOfficeId() },
    })
    expectRejected("BUG-GER-007", response.status(), `respondió ${response.status()}`)
  })
})

test.describe("Gerente — Permisos del personal (API)", () => {
  test("BUG-GER-008 — un permiso debe terminar después de iniciar", async () => {
    reproduce("BUG-GER-008", "POST /employee-leaves acepta fin anterior al inicio")
    const api = await apiAs("admin")
    // Fechas al azar (2 a 6 años adelante) para no chocar con permisos de corridas anteriores (409).
    // Usuario INTERNAL: el permiso invertido que se crea no debe bloquear las citas del psicólogo
    // que usan las pruebas de Admisión.
    const start = 800 + Math.floor(Math.random() * 1400)
    const response = await api.post("/api/v1/employee-leaves", {
      data: { startDate: isoDays(start, 12), endDate: isoDays(start - 10, 12), userId: await userIdByEmail("internal@gmail.com"), reason: "QA búsqueda de errores" },
    })
    expectRejected("BUG-GER-008", response.status(), `respondió ${response.status()}`)
  })
})

test.describe("Gerente — Comisiones (API)", () => {
  // Corregido y verificado el 26/10/2026 (Back 90c64ac): queda como prueba de regresión.
  test("BUG-GER-009 — la tasa de comisión solo se asigna a psicólogos", async () => {
    const api = await apiAs("admin")
    const response = await api.post("/api/v1/accounting/commissions/rates", { data: { psychologistId: await cashierId(), percentage: 30 } })
    expectRejected("BUG-GER-009", response.status(), `respondió ${response.status()}`)
  })
})

test.describe("Gerente — Consultorios (API)", () => {
  test("BUG-GER-010 — un consultorio no puede llamarse '   ' ni tener capacidad decimal", async () => {
    reproduce("BUG-GER-010", "POST /offices acepta nombre en blanco y trunca la capacidad 1.5 a 1")
    const api = await apiAs("admin")
    const [location] = await sql<{ id: string }>(`SELECT id FROM "Location" WHERE "isActive" = true LIMIT 1`)

    // Cantidad de espacios al azar: el backend sí rechaza nombres repetidos, y eso ocultaría el defecto.
    const blank = " ".repeat(4 + Math.floor(Math.random() * 60))
    await test.step("1. Registrar un consultorio con Nombre = solo espacios", async () => {
      const response = await api.post("/api/v1/offices", { data: { name: blank, type: "Terapia", capacity: 2, locationId: location.id } })
      expectRejected("BUG-GER-010", response.status(), `nombre en blanco respondió ${response.status()}`)
    })
    await test.step("2. Registrar un consultorio con capacidad 1.5", async () => {
      const response = await api.post("/api/v1/offices", {
        data: { name: `QA capacidad ${Date.now()}`, type: "Terapia", capacity: 1.5, locationId: location.id },
      })
      expectRejected("BUG-GER-010", response.status(), `capacidad 1.5 respondió ${response.status()}`)
    })
  })
})
