#!/usr/bin/env node
/**
 * Corrida completa previa al deploy:
 *   1. Unitarias (Vitest: frontend + backend)
 *   2. Playwright: API, E2E en navegador y guardas de despliegue
 *   3. Actualiza los catálogos con el resultado real (npm run catalogos)
 *
 * Cada etapa corre aunque la anterior falle (un fallo no debe ocultar los demás).
 * El código de salida es distinto de 0 si alguna etapa tuvo fallos: sirve como compuerta de deploy.
 *
 * Uso:  npm run qa        (requiere: npm run sync  y  npm run stack)
 */
import { spawnSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

const TESTING = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const stages = [
  ["Unitarias (Vitest)", "npx", ["vitest", "run"]],
  ["Playwright (API, E2E, despliegue)", "npx", ["playwright", "test", "-c", "e2e"]],
  ["Catálogos", "node", ["scripts/update-catalogs.mjs"]],
  ["Catálogo de defectos (Admin y Admisión)", "node", ["scripts/hallazgos.mjs"]],
  ["Evidencia de fallas (imágenes)", "node", ["scripts/evidencia.mjs"]],
]

const failed = []
for (const [name, command, args] of stages) {
  console.log(`\n==================== ${name} ====================`)
  const result = spawnSync(command, args, { cwd: TESTING, stdio: "inherit", shell: true })
  if (result.status !== 0) failed.push(name)
}

console.log("\n==================== Resultado ====================")
if (failed.length) {
  console.log(`Etapas con fallos: ${failed.join(", ")}`)
  console.log("Detalle: npm run e2e:report  ·  docs/catalogos/  ·  reports/")
  process.exit(1)
}
console.log("Todas las etapas pasaron.")
