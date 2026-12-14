#!/usr/bin/env node
/**
 * Actualiza los catálogos de pruebas (docs/catalogos/*.md) con el resultado REAL de la
 * última ejecución automatizada:
 *   - reports/unit/results.json  (Vitest, reporter "json")
 *   - reports/e2e/results.json   (Playwright, reporter "json")
 *
 * Cada prueba lleva en su título el ID del catálogo (TCN-PE-XXX-YYY-NNN o CPF-HUnn-XXX-NNN). Por ID se consolida:
 *   ❌ Fallido       si alguna prueba de ese ID falló (se copia el motivo)
 *   ✅ Aprobado      si todas las que corrieron pasaron
 *   🔴 No construido si solo hay pruebas omitidas por "NO CONSTRUIDO"
 *   ⚠️ Pendiente     si solo hay pendientes (todo / fixme)
 *
 * Solo toca las columnas "Resultado Actual" y "Estado" de filas cuyo ID tenga pruebas, y la
 * línea "Última ejecución automatizada" de cada catálogo. Además informa:
 *   - casos del catálogo SIN prueba automatizada;
 *   - pruebas cuyo ID NO existe en ningún catálogo.
 *
 * Uso:  node scripts/update-catalogs.mjs
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const TESTING = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const CATALOGS = path.join(TESTING, "docs", "catalogos")
const UNIT_JSON = path.join(TESTING, "reports", "unit", "results.json")
const E2E_JSON = path.join(TESTING, "reports", "e2e", "results.json")
const ID_RE = /TCN-PE-[A-Z]{3}-[A-Z]{3}-\d{3}|CPF-HU\d{2}-[A-Z]+-\d{3}/g

const stripAnsi = (s = "") => s.replace(/\u001b\[[0-9;]*m/g, "")
const firstUsefulLine = (message = "") => {
  const lines = stripAnsi(message)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^at |^❯|^\d+ \||^>|^[-+] /.test(l))
  return (lines.find((l) => /Error|expect|Expected|→/.test(l)) ?? lines[0] ?? "").replace(/^Error:\s*/, "")
}
const cellText = (text) => text.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim().slice(0, 220)

/** @type {Map<string, {status:string, message:string, title:string, source:string}[]>} */
const results = new Map()
const add = (title, status, message, source) => {
  for (const id of new Set(title.match(ID_RE) ?? [])) {
    if (!results.has(id)) results.set(id, [])
    results.get(id).push({ status, message, title, source })
  }
}

// --- Vitest -----------------------------------------------------------------------------
if (fs.existsSync(UNIT_JSON)) {
  const unit = JSON.parse(fs.readFileSync(UNIT_JSON, "utf8"))
  for (const file of unit.testResults ?? []) {
    for (const t of file.assertionResults ?? []) {
      const status = t.status === "passed" ? "passed" : t.status === "failed" ? "failed" : t.status === "todo" ? "todo" : "skipped"
      add(t.fullName ?? t.title, status, firstUsefulLine((t.failureMessages ?? []).join("\n")), "unit")
    }
  }
} else console.warn(`(!) No existe ${path.relative(TESTING, UNIT_JSON)}: ejecuta "npm test"`)

// --- Playwright --------------------------------------------------------------------------
if (fs.existsSync(E2E_JSON)) {
  const e2e = JSON.parse(fs.readFileSync(E2E_JSON, "utf8"))
  const walk = (suite, prefix = "") => {
    const title = [prefix, suite.title].filter(Boolean).join(" › ")
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        const last = t.results?.at(-1)
        const skipReason = (t.annotations ?? []).find((a) => a.type === "skip" || a.type === "fixme")?.description ?? ""
        let status
        if (t.status === "skipped") status = /NO CONSTRUIDO/i.test(skipReason) ? "not-built" : "todo"
        else status = last?.status === "passed" ? "passed" : "failed"
        const message = status === "not-built" || status === "todo" ? skipReason : firstUsefulLine(last?.error?.message ?? "")
        add(`${title} › ${spec.title}`, status, message, `e2e:${t.projectName}`)
      }
    }
    for (const child of suite.suites ?? []) walk(child, title)
  }
  for (const suite of e2e.suites ?? []) walk(suite)
} else console.warn(`(!) No existe ${path.relative(TESTING, E2E_JSON)}: ejecuta "npm run e2e"`)

const verdict = (entries) => {
  const failed = entries.filter((e) => e.status === "failed")
  if (failed.length) {
    const reason = failed.find((f) => f.message)?.message || "Falló"
    return { estado: "❌ Fallido", actual: `${reason} (${failed.length}/${entries.length} pruebas fallan)` }
  }
  const passed = entries.filter((e) => e.status === "passed")
  if (passed.length) return { estado: "✅ Aprobado", actual: `Igual al esperado (${passed.length} prueba${passed.length > 1 ? "s" : ""})` }
  const notBuilt = entries.find((e) => e.status === "not-built")
  if (notBuilt) return { estado: "🔴 No construido", actual: notBuilt.message.replace(/^NO CONSTRUIDO:\s*/i, "") }
  return { estado: "⚠️ Pendiente", actual: entries.find((e) => e.message)?.message || "Prueba pendiente de implementar" }
}

// --- Catálogos -----------------------------------------------------------------------------
const splitRow = (line) => line.split(/(?<!\\)\|/).slice(1, -1)
const today = new Date().toLocaleDateString("es-PE", { day: "2-digit", month: "2-digit", year: "numeric" })
const catalogIds = new Set()
const report = []

// Solo se actualizan los catálogos que lo declaran (texto "las completa `npm run catalogos`").
// Los catálogos manuales se respetan: una prueba propia desactualizada no debe aparecer
// en ellos como "defecto" del producto.
const OPT_IN = "npm run catalogos"

for (const name of fs.readdirSync(CATALOGS).filter((f) => /^Catalogo_Pruebas_.*\.md$/.test(f)).sort()) {
  const file = path.join(CATALOGS, name)
  const content = fs.readFileSync(file, "utf8")
  // Los IDs de catálogos manuales cuentan para detectar pruebas "huérfanas", aunque no se editen.
  for (const match of content.matchAll(/^\|\s*(TCN-PE-[A-Z]{3}-[A-Z]{3}-\d{3}|CPF-HU\d{2}-[A-Z]+-\d{3})\s*\|/gm)) catalogIds.add(match[1])
  if (!content.includes(OPT_IN)) continue
  const lines = content.split(/\r?\n/)
  let actualCol = -1
  let estadoCol = -1
  const counts = { "✅": 0, "❌": 0, "🔴": 0, "⚠️": 0 }
  const withoutTests = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.startsWith("|")) {
      actualCol = estadoCol = -1
      continue
    }
    const cells = splitRow(line).map((c) => c.trim())
    if (cells.includes("Resultado Actual") && cells.includes("Estado")) {
      actualCol = cells.indexOf("Resultado Actual")
      estadoCol = cells.indexOf("Estado")
      continue
    }
    const id = cells[0]?.match(/^(TCN-PE-[A-Z]{3}-[A-Z]{3}-\d{3}|CPF-HU\d{2}-[A-Z]+-\d{3})$/)?.[0]
    if (!id || actualCol < 0) continue
    catalogIds.add(id)
    const entries = results.get(id)
    if (!entries) {
      withoutTests.push(id)
      continue
    }
    const { estado, actual } = verdict(entries)
    counts[estado.split(" ")[0]]++
    const raw = splitRow(line)
    raw[actualCol] = ` ${cellText(actual)} `
    raw[estadoCol] = ` ${estado} `
    lines[i] = `|${raw.join("|")}|`
  }

  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  if (total > 0) {
    const summary =
      `> **Última ejecución automatizada (${today}):** ${counts["✅"]} ✅ aprobados · ${counts["❌"]} ❌ fallidos · ` +
      `${counts["🔴"]} 🔴 no construidos · ${counts["⚠️"]} ⚠️ pendientes — de ${total} casos con prueba automatizada.`
    const existing = lines.findIndex((l) => l.startsWith("> **Última ejecución automatizada"))
    if (existing >= 0) lines[existing] = summary
    else {
      const firstRule = lines.findIndex((l) => l.trim() === "---")
      lines.splice(firstRule >= 0 ? firstRule : lines.length, 0, summary, "")
    }
    fs.writeFileSync(file, lines.join("\n"))
  }
  report.push({ name, counts, total, withoutTests })
}

// --- Informe en consola ----------------------------------------------------------------------
console.log("\nCatálogos actualizados:")
for (const { name, counts, total, withoutTests } of report) {
  if (!total && !withoutTests.length) continue
  console.log(`  ${name}: ✅ ${counts["✅"]}  ❌ ${counts["❌"]}  🔴 ${counts["🔴"]}  ⚠️ ${counts["⚠️"]}  (de ${total})`)
  if (withoutTests.length) console.log(`     sin prueba automatizada: ${withoutTests.join(", ")}`)
}
const orphan = [...results.keys()].filter((id) => !catalogIds.has(id)).sort()
if (orphan.length) console.log(`\n(!) Pruebas con ID que no existe en ningún catálogo: ${orphan.join(", ")}`)
