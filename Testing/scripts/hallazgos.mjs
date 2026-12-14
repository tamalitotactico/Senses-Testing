#!/usr/bin/env node
/**
 * Consolida la corrida del proyecto Playwright "hallazgos" (búsqueda de errores Admin y Admisión):
 *
 *   1. Clasifica cada defecto según su prueba (ver e2e/support/hallazgos.ts):
 *        🔴 Reproducido     -> la afirmación del defecto falló (su mensaje contiene el ID)
 *        ⚠️ Revisar         -> la prueba falló antes de llegar a esa afirmación (precondición)
 *        🟢 No se reproduce -> la prueba pasó: el defecto parece corregido (verificar y quitar reproduce())
 *        ✅ Corregido       -> ya verificado: la prueba no tiene reproduce() y pasa (regresión)
 *   2. Copia la evidencia a docs/defectos/evidencia/<ID>/ (video, trace, capturas, peticiones HTTP).
 *   3. Actualiza las columnas "Estado" y "Última verificación" del resumen del catálogo.
 *
 * Uso:  npm run hallazgos         (corre las pruebas y luego este script)
 *       node scripts/hallazgos.mjs  (solo consolida la última corrida)
 */
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const TESTING = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

// --run: corre antes las pruebas (los argumentos extra se pasan a Playwright, p. ej. -g BUG-ADS-005).
const args = process.argv.slice(2)
if (args[0] === "--run") {
  spawnSync("npx", ["playwright", "test", "-c", "e2e", "--project=hallazgos", ...args.slice(1)], { cwd: TESTING, stdio: "inherit", shell: true })
}
const RESULTS = path.join(TESTING, "reports", "e2e", "results.json")
const CATALOG = path.join(TESTING, "docs", "defectos", "Catalogo_Defectos_Admin_Admision.md")
const EVIDENCE = path.join(TESTING, "docs", "defectos", "evidencia")
const PROJECT = "hallazgos"

if (!fs.existsSync(RESULTS)) {
  console.error(`No existe ${RESULTS}. Corre primero: npm run hallazgos`)
  process.exit(1)
}
const report = JSON.parse(fs.readFileSync(RESULTS, "utf8"))
const stripAnsi = (text) => (text ?? "").replace(/\x1b\[[0-9;]*m/g, "")

/** @type {Map<string, {estado: string, detalle: string, archivos: string[]}>} */
const defects = new Map()
const walk = (suite) => {
  for (const child of suite.suites ?? []) walk(child)
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests) {
      if (test.projectName !== PROJECT) continue
      const marked = test.annotations?.find((a) => a.type === "defecto")?.description
      const id = marked ?? spec.title.match(/BUG-[A-Z]{3}-\d{3}/)?.[0]
      if (!id) continue
      const result = test.results.at(-1)
      if (!result) continue
      const message = stripAnsi(result.errors?.map((e) => e.message).join("\n") || result.error?.message)

      let estado
      let detalle
      if (result.status === "passed" && !marked) {
        // Sin reproduce(): el defecto ya se verificó como corregido y la prueba es de regresión.
        estado = "✅ Corregido"
        detalle = "Prueba de regresión: el comportamiento correcto se mantiene."
      } else if (!marked && result.status !== "passed") {
        estado = "⚠️ Revisar"
        detalle = `Regresión: un defecto ya corregido volvió a aparecer. ${message.split("\n")[0]}`
      } else if (result.status === "passed") {
        estado = "🟢 No se reproduce"
        detalle = "La prueba pasó: el defecto parece corregido. Verificar y quitar reproduce()."
      } else if (message.includes(id)) {
        estado = "🔴 Reproducido"
        detalle = message.split("\n").find((line) => line.includes(id))?.trim() ?? ""
      } else {
        estado = "⚠️ Revisar"
        detalle = `Falló una precondición, no la afirmación del defecto: ${message.split("\n")[0]}`
      }

      // Evidencia
      const dir = path.join(EVIDENCE, id)
      fs.rmSync(dir, { recursive: true, force: true })
      fs.mkdirSync(dir, { recursive: true })
      const archivos = []
      const http = []
      let shot = 0
      for (const attachment of result.attachments ?? []) {
        if (attachment.name === "http" && attachment.body) {
          http.push(JSON.parse(Buffer.from(attachment.body, "base64").toString("utf8")))
          continue
        }
        if (!attachment.path || !fs.existsSync(attachment.path)) continue
        const ext = path.extname(attachment.path)
        const name =
          attachment.name === "video" ? `video${ext}` :
          attachment.name === "trace" ? `trace${ext}` :
          attachment.contentType?.startsWith("image/") ? `captura-${++shot}${ext}` :
          path.basename(attachment.path)
        fs.copyFileSync(attachment.path, path.join(dir, name))
        archivos.push(name)
      }
      if (http.length) {
        fs.writeFileSync(path.join(dir, "http.json"), JSON.stringify(http, null, 2))
        archivos.push("http.json")
      }
      fs.writeFileSync(path.join(dir, "resultado.txt"), `${id}\nEstado: ${estado}\nPrueba: ${spec.title}\nArchivo: ${spec.file}:${spec.line}\n\n${detalle}\n\n${message}\n`)
      archivos.push("resultado.txt")
      defects.set(id, { estado, detalle, archivos: archivos.sort() })
    }
  }
}
for (const suite of report.suites ?? []) walk(suite)

if (defects.size === 0) {
  console.error(`La corrida no incluye pruebas del proyecto "${PROJECT}".`)
  process.exit(1)
}

// Catálogo: columnas "Estado" y "Última verificación" de la tabla resumen (filas con ID BUG-XXX-NNN).
const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Lima" })
const lines = fs.readFileSync(CATALOG, "utf8").split("\n")
let estadoCol = -1
let fechaCol = -1
let updated = 0
for (let i = 0; i < lines.length; i++) {
  if (!lines[i].startsWith("|")) {
    estadoCol = fechaCol = -1
    continue
  }
  const cells = lines[i].split("|").slice(1, -1).map((c) => c.trim())
  if (cells.includes("Estado") && cells.includes("Última verificación")) {
    estadoCol = cells.indexOf("Estado")
    fechaCol = cells.indexOf("Última verificación")
    continue
  }
  const id = cells[0]?.match(/BUG-[A-Z]{3}-\d{3}/)?.[0]
  if (estadoCol < 0 || !id || !defects.has(id)) continue
  cells[estadoCol] = defects.get(id).estado
  cells[fechaCol] = today
  lines[i] = `| ${cells.join(" | ")} |`
  updated++
}
fs.writeFileSync(CATALOG, lines.join("\n"))

const counts = {}
for (const [id, d] of [...defects].sort()) {
  counts[d.estado] = (counts[d.estado] ?? 0) + 1
  console.log(`${d.estado.padEnd(18)} ${id}  ${d.detalle.slice(0, 140)}`)
}
console.log(`\n${Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join(" · ")}`)
console.log(`Catálogo actualizado (${updated} filas): ${path.relative(TESTING, CATALOG)}`)
console.log(`Evidencia: ${path.relative(TESTING, EVIDENCE)}${path.sep}<ID>${path.sep}`)
if (counts["⚠️ Revisar"]) process.exitCode = 1
