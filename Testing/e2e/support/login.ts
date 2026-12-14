import { randomUUID } from "node:crypto"
import { sql } from "./db"

/** Apoyo de HU-0028: usuarios de prueba con la contraseña de los sembrados ("sensespass"). */
export const PREFIJO_LOGIN = "QA-E2E-LOG"

export async function crearUsuario(opts: { activo?: boolean; roles?: string[] } = {}) {
  const [admin] = await sql<{ password: string }>(`SELECT password FROM "User" WHERE email = 'admin@gmail.com'`)
  const id = randomUUID()
  const dni = "5" + String(Math.floor(Math.random() * 1e7)).padStart(7, "0")
  const email = `qa-e2e-log-${dni}@senses.test`
  await sql(
    `INSERT INTO "User" (id, "firstName", "lastName", dni, email, password, "isActive", "isEmailVerified", "createdAt", "updatedAt")
     VALUES ($1, $2, 'Prueba', $3, $4, $5, $6, true, now(), now())`,
    [id, `${PREFIJO_LOGIN}-${dni.slice(-4)}`, dni, email, admin.password, opts.activo ?? true]
  )
  for (const role of opts.roles ?? []) {
    await sql(`INSERT INTO "UserRole" ("userId", "roleId") SELECT $1, id FROM "Role" WHERE name = $2`, [id, role])
  }
  return { id, email, password: "sensespass" }
}

export async function limpiarLogin() {
  const users = `SELECT id FROM "User" WHERE "firstName" LIKE '${PREFIJO_LOGIN}-%'`
  await sql(`DELETE FROM "UserRole" WHERE "userId" IN (${users})`)
  await sql(`DELETE FROM "RefreshToken" WHERE "userId" IN (${users})`).catch(() => undefined)
  await sql(`DELETE FROM "User" WHERE "firstName" LIKE '${PREFIJO_LOGIN}-%'`)
}
