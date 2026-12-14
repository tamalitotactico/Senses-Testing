import fs from "node:fs"
import path from "node:path"
import pg from "pg"
import { BACK_APP } from "../../paths"

// Acceso directo a la base de pruebas (la misma que usa Back/.env).
// Se usa para preparar datos, leer valores que la API no expone (displayInt, secuencias)
// y simular condiciones reales (p. ej. una fila actualizada que cambia de posición física).

export const readBackendEnv = (): Record<string, string> => {
  const file = path.join(BACK_APP, ".env")
  if (!fs.existsSync(file)) throw new Error(`No existe ${file}. Ejecuta: npm run sync`)
  return Object.fromEntries(
    fs
      .readFileSync(file, "utf8")
      .split(/\r?\n/)
      .filter((line) => /^\s*[A-Z0-9_]+\s*=/.test(line))
      .map((line) => {
        const [key, ...rest] = line.split("=")
        return [key.trim(), rest.join("=").trim().replace(/^"|"$/g, "")]
      })
  )
}

/** URL completa de Back/.env (con ?schema=public), para herramientas de Prisma. */
export const DATABASE_URL = process.env.SENSES_DATABASE_URL ?? readBackendEnv().DATABASE_URL

/** Misma URL sin parámetros de consulta (el cliente pg no entiende ?schema=). */
export const DATABASE_URL_PG = DATABASE_URL.split("?")[0]

let pool: pg.Pool | undefined
const getPool = () =>
  (pool ??= new pg.Pool({
    connectionString: DATABASE_URL_PG,
    max: 3,
    idleTimeoutMillis: 1000,
    allowExitOnIdle: true,
  }))

export async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const result = await getPool().query(text, params)
  return result.rows as T[]
}

export async function closeDb() {
  await pool?.end()
  pool = undefined
}

/** Reemplaza el nombre de la base en una URL de PostgreSQL (conserva ?schema=...). */
export const withDatabase = (url: string, database: string) => {
  const parsed = new URL(url)
  parsed.pathname = `/${database}`
  return parsed.toString()
}
