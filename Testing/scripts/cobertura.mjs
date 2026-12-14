// Casos de cada catálogo .md que todavía no tienen una prueba automatizada (ningún título de prueba
// en e2e/ o unit/ menciona su ID). Uso: node scripts/cobertura.mjs [HU-0009 ...]
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const TESTING = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const ID = /(TCN-PE-[A-Z]{3}-[A-Z]{3}-\d{3}|CPF-HU\d{2}-[A-Z]+-\d{3})/g
const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.name === "node_modules" ? [] : e.isDirectory() ? walk(path.join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [path.join(dir, e.name)] : []
  )
const tested = new Set()
for (const file of [...walk(path.join(TESTING, "e2e")), ...walk(path.join(TESTING, "unit"))]) {
  for (const m of fs.readFileSync(file, "utf8").matchAll(ID)) tested.add(m[1])
}
const filter = process.argv.slice(2)
const dir = path.join(TESTING, "docs", "catalogos")
let total = 0
let missing = 0
for (const name of fs.readdirSync(dir).filter((f) => /^Catalogo_Pruebas_.*\.md$/.test(f)).sort()) {
  if (filter.length && !filter.some((h) => name.includes(h))) continue
  const ids = [...fs.readFileSync(path.join(dir, name), "utf8").matchAll(/^\|\s*((?:TCN-PE-[A-Z]{3}-[A-Z]{3}|CPF-HU\d{2}-[A-Z]+)-\d{3})\s*\|/gm)].map((m) => m[1])
  const sin = ids.filter((id) => !tested.has(id))
  total += ids.length
  missing += sin.length
  console.log(`${name.padEnd(42)} ${String(ids.length - sin.length).padStart(3)}/${String(ids.length).padEnd(3)} ${sin.length ? "sin prueba: " + sin.map((s) => s.replace(/^.*-(\d{3})$/, "$1")).join(",") : ""}`)
}
console.log(`\nTotal: ${total - missing}/${total} casos con prueba automatizada`)
