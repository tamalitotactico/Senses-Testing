import path from "node:path"
import { spawn } from "node:child_process"
import { test, expect } from "@playwright/test"
import { sql, DATABASE_URL, withDatabase } from "../../support/db"
import { BACK_APP, FRONT_APP, TESTING } from "../../../paths"

/**
 * Catálogo de Pruebas — Guardas de despliegue (transversal a las HU).
 * Verifican lo que rompe un deploy aunque las pruebas funcionales pasen:
 * migraciones incompletas, errores de tipos y build de producción.
 */
// Guardas independientes: una falla no debe ocultar las demás (sin modo "serial").
test.setTimeout(10 * 60_000)

interface RunResult {
  code: number | null
  stdout: string
  output: string
}

const run = (command: string, args: string[], cwd: string, env: Record<string, string> = {}): Promise<RunResult> =>
  new Promise((resolve) => {
    const child = spawn(command, args, { cwd, shell: true, env: { ...process.env, ...env } })
    let stdout = ""
    let output = ""
    child.stdout.on("data", (chunk) => {
      stdout += chunk
      output += chunk
    })
    child.stderr.on("data", (chunk) => (output += chunk))
    child.on("close", (code) => resolve({ code, stdout, output }))
  })

const tail = (text: string, lines = 40) => text.split(/\r?\n/).slice(-lines).join("\n")

test("TCN-PE-DEP-SIS-001 / TCN-PE-FOT-ADM-020 — las migraciones reproducen schema.prisma (base limpia)", async ({}, testInfo) => {
  const database = `senses_migcheck_${Date.now()}`
  await sql(`CREATE DATABASE "${database}"`)
  try {
    const url = withDatabase(DATABASE_URL, database)
    const deploy = await run("npx", ["prisma", "migrate", "deploy"], BACK_APP, { DATABASE_URL: url })
    expect(deploy.code, `prisma migrate deploy falló:\n${tail(deploy.output)}`).toBe(0)

    const diff = await run(
      "npx",
      ["prisma", "migrate", "diff", "--from-url", `"${url}"`, "--to-schema-datamodel", "prisma/schema.prisma", "--script"],
      BACK_APP
    )
    expect(diff.code, tail(diff.output)).toBe(0)
    await testInfo.attach("diferencias-schema-vs-migraciones.sql", { body: diff.stdout, contentType: "text/plain" })
    const missing = diff.stdout.split(/\r?\n/).filter((line) => /^\s*(ALTER|CREATE|DROP)\b/.test(line))
    expect(missing, "schema.prisma tiene cambios SIN migración: el deploy con 'migrate deploy' deja la base desfasada").toEqual([])
  } finally {
    await sql(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`)
  }
})

test("TCN-PE-DEP-SIS-002 — el backend pasa su verificación (prisma validate + tsc --noEmit)", async () => {
  const verify = await run("npm", ["run", "verify"], BACK_APP)
  expect(verify.code, tail(verify.output)).toBe(0)
})

test("TCN-PE-DEP-SIS-003 — el frontend pasa el chequeo de tipos (tsc -b)", async () => {
  const tsc = await run("npx", ["tsc", "-b"], FRONT_APP)
  expect(tsc.code, tail(tsc.output)).toBe(0)
})

test("TCN-PE-DEP-SIS-004 — el frontend genera el build de producción", async () => {
  const outDir = path.join(TESTING, "reports", "build", "frontend")
  const build = await run("npx", ["vite", "build", "--outDir", `"${outDir}"`, "--emptyOutDir"], FRONT_APP)
  expect(build.code, tail(build.output)).toBe(0)
})
