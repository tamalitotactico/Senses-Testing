// Lista las pruebas que no terminaron como se esperaba en un results.json de Playwright, con el estado
// que tenía el caso en su catálogo y la primera línea del error. Sirve para separar regresiones de
// defectos ya conocidos.  Uso: node scripts/fallos.mjs [ruta/results.json]
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const TESTING = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const file = process.argv[2] ?? path.join(TESTING, "reports", "e2e", "results.json")
const results = JSON.parse(fs.readFileSync(file, "utf8"))
const catalogs = fs
  .readdirSync(path.join(TESTING, "docs", "catalogos"))
  .filter((f) => f.endsWith(".md"))
  .map((f) => fs.readFileSync(path.join(TESTING, "docs", "catalogos", f), "utf8"))
  .join("\n")

const ID = /(TCN-PE-[A-Z]{3}-[A-Z]{3}-\d{3}|CPF-HU\d{2}-[A-Z]+-\d{3}|BUG-[A-Z]{3}-\d{3})/
const rows = []
const walk = (suite, specFile) => {
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests) {
      if (t.status === "expected" || t.status === "flaky" || t.status === "skipped") continue
      const res = t.results.at(-1)
      const id = spec.title.match(ID)?.[0] ?? ""
      let prev = ""
      if (id && !id.startsWith("BUG")) {
        const line = catalogs.match(new RegExp(`^\\| ${id} \\|.*$`, "m"))?.[0]
        prev = line ? (line.match(/✅ Aprobado|❌ Fallido|🔴 [^|]*|⚠️ [^|]*/)?.[0] ?? "?").trim() : "(sin fila)"
      }
      const err = (res?.errors?.[0]?.message ?? "").replace(/\u001b\[[0-9;]*m/g, "").split("\n").find((l) => l.trim()) ?? ""
      rows.push([t.projectName, (specFile ?? "").replace(/\\/g, "/"), id || spec.title.slice(0, 60), prev, err.slice(0, 160)].join(" | "))
    }
  }
  for (const child of suite.suites ?? []) walk(child, suite.file ?? specFile)
}
for (const suite of results.suites) walk(suite, suite.file)
console.log(rows.join("\n"))
