import { randomInt } from "node:crypto"
import { test, expect, request } from "@playwright/test"
import { BACK_URL } from "../../../paths"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { userIdByEmail } from "../../support/data"
import { purgar } from "../../support/limpieza"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0016 (Rol Recursos Humanos) · usuarios, activación, permisos y búsqueda por API.
 * El correo de activación se lee del buzón simulado del backend de pruebas (/__test__/mail/outbox).
 * Usuarios qa-e2e-rh.* y sus permisos se borran al terminar.
 */
const PREFIJO = "qa-e2e-rh"
test.afterAll(async () => {
  const ids = (await sql<{ id: string }>(`SELECT id FROM "User" WHERE email LIKE '${PREFIJO}.%'`)).map((r) => r.id)
  await purgar("User", ids)
})

async function pedir(role: RoleKey | null, method: "get" | "post" | "put" | "patch", path: string, data?: unknown, params?: Record<string, string>) {
  const api = await apiAs(role)
  const r = await api[method](path, { data, params } as never)
  const body = await r.json().catch(() => null)
  await api.dispose()
  return { status: r.status(), body, mensaje: String(body?.message ?? "") }
}
const rol = async (nombre: string) => ({ roleId: (await sql<{ id: string }>(`SELECT id FROM "Role" WHERE name = $1`, [nombre]))[0].id })
const dniLibre = async () => {
  for (;;) {
    const dni = "2" + String(randomInt(0, 10_000_000)).padStart(7, "0")
    if (!(await sql(`SELECT 1 FROM "User" WHERE dni = $1`, [dni])).length) return dni
  }
}
async function datosUsuario(roles: string[] = ["PSYCHOLOGIST"], extra: Record<string, unknown> = {}) {
  const dni = await dniLibre()
  return { firstName: "Ana", lastName: "Nazco QA", email: `${PREFIJO}.${dni}@qa.test`, dni, roles: await Promise.all(roles.map(rol)), ...extra }
}
async function correoA(email: string) {
  const ctx = await request.newContext({ baseURL: BACK_URL })
  const bandeja = (await (await ctx.get("/__test__/mail/outbox")).json()) as { to: string; html: string | null; text: string | null }[]
  await ctx.dispose()
  return bandeja.filter((m) => m.to === email).at(-1)
}
const tokenDe = (correo?: { html: string | null; text: string | null }) => (correo?.html ?? correo?.text ?? "").match(/activate[^"'\s]*?\/([A-Za-z0-9_-]{16,})/)?.[1] ?? (correo?.html ?? "").match(/token=([A-Za-z0-9_-]{16,})/)?.[1]

test.describe("HU-0016 — Usuarios del sistema (USR)", () => {
  test("CPF-HU16-USR-001 — RR. HH. crea un usuario y se le envía la activación (CA2)", async () => {
    const datos = await datosUsuario()
    const r = await pedir("hr", "post", "/api/v1/users", datos)
    expect([200, 201], r.mensaje).toContain(r.status)
    expect(await correoA(datos.email), "no se envió el correo de activación").toBeTruthy()
  })

  test("CPF-HU16-USR-002 — nombres con caracteres especiales o demasiado largos se rechazan (CA2)", async () => {
    const r = await pedir("hr", "post", "/api/v1/users", await datosUsuario(["PSYCHOLOGIST"], { firstName: `asd${"?".repeat(60)}` }))
    expect(r.status, "se creó un usuario con nombre 'asd????…'").toBe(400)
  })

  test("CPF-HU16-USR-003 — correo con formato inválido se rechaza (CA2)", async () => {
    expect((await pedir("hr", "post", "/api/v1/users", await datosUsuario(["PSYCHOLOGIST"], { email: "aanazcoh@" }))).status).toBe(400)
  })

  test("CPF-HU16-USR-004 — correo duplicado se rechaza con 400 (CA2)", async () => {
    const r = await pedir("hr", "post", "/api/v1/users", await datosUsuario(["PSYCHOLOGIST"], { email: "hr@gmail.com" }))
    expect([400, 409]).toContain(r.status)
  })

  test("CPF-HU16-USR-005 — DNI duplicado se rechaza con 400 (CA2)", async () => {
    const [{ dni }] = await sql<{ dni: string }>(`SELECT dni FROM "User" WHERE email = 'hr@gmail.com'`)
    const r = await pedir("hr", "post", "/api/v1/users", await datosUsuario(["PSYCHOLOGIST"], { dni }))
    expect([400, 409]).toContain(r.status)
  })

  test("CPF-HU16-USR-006 — DNI de 7 dígitos se rechaza (CA2)", async () => {
    expect((await pedir("hr", "post", "/api/v1/users", await datosUsuario(["PSYCHOLOGIST"], { dni: "1234567" }))).status).toBe(400)
  })

  test("CPF-HU16-USR-007 — sin roles se rechaza (CA2)", async () => {
    expect((await pedir("hr", "post", "/api/v1/users", await datosUsuario([]))).status).toBe(400)
  })

  test("CPF-HU16-USR-008 — se crea con varios roles (CA2)", async () => {
    const datos = await datosUsuario(["HR", "PSYCHOLOGIST"])
    expect([200, 201]).toContain((await pedir("hr", "post", "/api/v1/users", datos)).status)
    const roles = (await sql<{ name: string }>(`SELECT r.name FROM "User" u JOIN "UserRole" ur ON ur."userId" = u.id JOIN "Role" r ON r.id = ur."roleId" WHERE u.email = $1`, [datos.email])).map((r) => r.name).sort()
    expect(roles).toEqual(["HR", "PSYCHOLOGIST"])
  })

  test("CPF-HU16-USR-009 / CPF-HU16-USR-012 / CPF-HU16-USR-013 — activación por el enlace del correo: válida antes de usarse, activa la cuenta y no se reutiliza (CA2)", async () => {
    const datos = await datosUsuario()
    await pedir("hr", "post", "/api/v1/users", datos)
    const token = tokenDe(await correoA(datos.email))
    expect(token, "el correo no trae el enlace de activación").toBeTruthy()
    const valido = await pedir(null, "get", `/auth/validate-activation/${token}`)
    expect(valido.status, "el enlace sin usar sigue válido").toBe(200)
    expect((await pedir(null, "post", "/auth/activate-account", { token, password: "abc123" })).status).toBe(200)
    const [u] = await sql<{ isEmailVerified: boolean }>(`SELECT "isEmailVerified" FROM "User" WHERE email = $1`, [datos.email])
    expect(u.isEmailVerified).toBe(true)
    const reuso = await pedir(null, "post", "/auth/activate-account", { token, password: "abc123" })
    expect(reuso.status).toBe(400)
    expect(reuso.mensaje).toContain("ya ha sido utilizado")
  })

  test("CPF-HU16-USR-010 — contraseña de menos de 6 caracteres se rechaza (CA2)", async () => {
    const datos = await datosUsuario()
    await pedir("hr", "post", "/api/v1/users", datos)
    const token = tokenDe(await correoA(datos.email))
    expect((await pedir(null, "post", "/auth/activate-account", { token, password: "abc12" })).status).toBe(400)
  })

  test("CPF-HU16-USR-014 — habilitar una cuenta inactiva con rol (CA2)", async () => {
    const datos = await datosUsuario()
    await pedir("hr", "post", "/api/v1/users", datos)
    const id = await userIdByEmail(datos.email)
    await sql(`UPDATE "User" SET "isActive" = false WHERE id = $1`, [id])
    const r = await pedir("hr", "put", `/api/v1/users/${id}`, { isActive: true, roles: [await rol("PSYCHOLOGIST")] })
    expect(r.status, r.mensaje).toBe(200)
    expect((await sql<{ isActive: boolean }>(`SELECT "isActive" FROM "User" WHERE id = $1`, [id]))[0].isActive).toBe(true)
  })

  test("CPF-HU16-USR-015 — no se habilita una cuenta sin ningún rol (CA2)", async () => {
    const datos = await datosUsuario()
    await pedir("hr", "post", "/api/v1/users", datos)
    const id = await userIdByEmail(datos.email)
    await sql(`UPDATE "User" SET "isActive" = false WHERE id = $1`, [id])
    await sql(`DELETE FROM "UserRole" WHERE "userId" = $1`, [id])
    const r = await pedir("hr", "put", `/api/v1/users/${id}`, { isActive: true })
    expect(r.status, "se habilitó una cuenta sin roles").toBe(400)
  })

  test("CPF-HU16-USR-016 — RR. HH. se deshabilita a sí mismo: queda inactivo y pierde la sesión (CA2)", async () => {
    const datos = await datosUsuario(["HR"])
    await pedir("hr", "post", "/api/v1/users", datos)
    await sql(`UPDATE "User" SET "isActive" = true, "isEmailVerified" = true, password = (SELECT password FROM "User" WHERE email = 'admin@gmail.com') WHERE email = $1`, [datos.email])
    const ctx = await request.newContext({ baseURL: BACK_URL })
    const login = await (await ctx.post("/auth/login", { data: { email: datos.email, password: "sensespass" } })).json()
    const roleId = login.user.roles.find((r: { role: { name: string } }) => r.role.name === "HR").role.id
    const { accessToken } = await (await ctx.post("/auth/select-role-location", { data: { roleId } })).json()
    const yo = login.user.id as string
    const r = await ctx.put(`/api/v1/users/${yo}`, { data: { isActive: false }, headers: { Authorization: `Bearer ${accessToken}` } })
    expect(r.status()).toBe(200)
    expect((await sql<{ isActive: boolean }>(`SELECT "isActive" FROM "User" WHERE id = $1`, [yo]))[0].isActive).toBe(false)
    expect((await ctx.post("/auth/refresh-token")).status(), "la sesión sigue renovándose").toBeGreaterThanOrEqual(400)
    await ctx.dispose()
  })

  test("CPF-HU16-USR-017 — login de una cuenta inactiva: 403 (CA2)", async () => {
    const datos = await datosUsuario()
    await pedir("hr", "post", "/api/v1/users", datos)
    await sql(`UPDATE "User" SET "isActive" = false, "isEmailVerified" = true, password = (SELECT password FROM "User" WHERE email = 'admin@gmail.com') WHERE email = $1`, [datos.email])
    const r = await pedir(null, "post", "/auth/login", { email: datos.email, password: "sensespass" })
    expect(r.status).toBe(403)
    expect(r.mensaje).toBe("La cuenta no está activa o verificada")
  })

  test("CPF-HU16-USR-018 / CPF-HU16-USR-019 — la edición no cambia el correo ni permite uno repetido (CA2)", async () => {
    const datos = await datosUsuario()
    await pedir("hr", "post", "/api/v1/users", datos)
    const id = await userIdByEmail(datos.email)
    const r = await pedir("hr", "put", `/api/v1/users/${id}`, { email: "hr@gmail.com" })
    expect([200, 400, 409]).toContain(r.status)
    const [u] = await sql<{ email: string }>(`SELECT email FROM "User" WHERE id = $1`, [id])
    expect(u.email, "el correo cambió (o quedó repetido)").toBe(datos.email)
  })
})

test.describe("HU-0016 — Permisos del personal (PER)", () => {
  let psicologo: string
  test.beforeAll(async () => {
    const datos = await datosUsuario()
    await pedir("hr", "post", "/api/v1/users", datos)
    psicologo = await userIdByEmail(datos.email)
    await sql(`UPDATE "User" SET "isActive" = true, "isEmailVerified" = true WHERE id = $1`, [psicologo])
  })
  const dias = (n: number, hora = 14) => {
    const d = new Date(Date.now() + n * 86400000)
    d.setUTCHours(hora, 0, 0, 0)
    return d.toISOString()
  }
  const crearPermiso = (datos: Record<string, unknown>) => pedir("hr", "post", "/api/v1/employee-leaves", { userId: psicologo, reason: "QA-E2E vacaciones", ...datos })

  test("CPF-HU16-PER-001 — RR. HH. crea un permiso válido (CA4)", async () => {
    const r = await crearPermiso({ startDate: dias(300 + randomInt(0, 50)), endDate: dias(352) })
    expect([200, 201], r.mensaje).toContain(r.status)
  })

  test("CPF-HU16-PER-002 — sin motivo se rechaza (CA4)", async () => {
    const r = await crearPermiso({ reason: "", startDate: dias(400), endDate: dias(401) })
    expect(r.status, "se creó un permiso sin motivo").toBe(400)
  })

  test("CPF-HU16-PER-003 — un motivo de más de 500 caracteres se rechaza o recorta (CA4)", async () => {
    const r = await crearPermiso({ reason: "x".repeat(600), startDate: dias(410), endDate: dias(411) })
    if ([200, 201].includes(r.status)) {
      const [p] = await sql<{ reason: string }>(`SELECT reason FROM "EmployeeLeave" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 1`, [psicologo])
      expect(p.reason.length, "se guardó el motivo de 600 caracteres completo").toBeLessThanOrEqual(500)
    } else expect(r.status).toBe(400)
  })

  test("CPF-HU16-PER-004 — fecha de inicio en el pasado se rechaza (CA4)", async () => {
    const r = await crearPermiso({ startDate: dias(-3), endDate: dias(-2) })
    expect(r.status, "se creó un permiso que empieza en el pasado").toBe(400)
  })

  test("CPF-HU16-PER-005 — fin anterior al inicio se rechaza (CA4)", async () => {
    expect((await crearPermiso({ startDate: dias(420), endDate: dias(419) })).status).toBe(400)
  })

  test("CPF-HU16-PER-006 — sin psicólogo se rechaza (CA4)", async () => {
    expect((await pedir("hr", "post", "/api/v1/employee-leaves", { reason: "x", startDate: dias(430), endDate: dias(431) })).status).toBe(400)
  })

  test("CPF-HU16-PER-007 / CPF-HU16-PER-008 — cancelar un permiso activo; uno cancelado no se reactiva (CA4)", async () => {
    const r = await crearPermiso({ startDate: dias(440), endDate: dias(441) })
    const id = r.body?.id ?? r.body?.data?.id
    expect((await pedir("hr", "put", `/api/v1/employee-leaves/status/${id}`, { isActive: false })).status).toBe(200)
    const reactivar = await pedir("hr", "put", `/api/v1/employee-leaves/status/${id}`, { isActive: true })
    expect(reactivar.status, "un permiso cancelado se volvió a activar").toBeGreaterThanOrEqual(400)
  })

  test("CPF-HU16-PER-009 / CPF-HU16-PER-010 — editar fechas y motivo sin cambiar el psicólogo (CA4)", async () => {
    const r = await crearPermiso({ startDate: dias(450), endDate: dias(451) })
    const id = r.body?.id ?? r.body?.data?.id
    const otro = await userIdByEmail("psychologist@gmail.com")
    const e = await pedir("hr", "put", `/api/v1/employee-leaves/${id}`, { endDate: dias(452), reason: "QA-E2E motivo editado", userId: otro })
    expect([200, 400]).toContain(e.status)
    const [p] = await sql<{ userId: string; reason: string }>(`SELECT "userId", reason FROM "EmployeeLeave" WHERE id = $1`, [id])
    expect(p.userId, "el psicólogo del permiso cambió").toBe(psicologo)
    if (e.status === 200) expect(p.reason).toBe("QA-E2E motivo editado")
  })
})

test.describe("HU-0016 — Búsqueda de usuarios por DNI (BUS)", () => {
  const buscar = async (search: string) => {
    const r = await pedir("admin", "get", "/api/v1/users", undefined, { search, page: "1", take: "100" })
    // La respuesta no trae el DNI: se traduce cada id a su DNI desde la base.
    const ids = ((r.body?.users ?? []) as { id: string }[]).map((u) => u.id)
    return (await sql<{ dni: string }>(`SELECT dni FROM "User" WHERE id = ANY($1::text[])`, [ids])).map((u) => u.dni)
  }
  test("CPF-HU16-BUS-001 / CPF-HU16-BUS-015 — DNI exacto muestra ese usuario (CA2)", async () => {
    expect(await buscar("00000003")).toEqual(["00000003"])
  })
  test("CPF-HU16-BUS-002 — búsqueda vacía muestra todos (CA2)", async () => {
    expect((await buscar("")).length).toBeGreaterThan(3)
  })
  test("CPF-HU16-BUS-003 — un dígito no basta: requiere coincidencia exacta (CA2)", async () => {
    expect(await buscar("3")).toEqual([])
  })
  test("CPF-HU16-BUS-006 — 100 dígitos se aceptan sin coincidencias ni error (CA2)", async () => {
    const r = await pedir("admin", "get", "/api/v1/users", undefined, { search: "0".repeat(100) })
    expect(r.status).toBe(200)
    expect(((r.body?.users ?? []) as unknown[]).length).toBe(0)
  })
})
