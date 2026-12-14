#!/usr/bin/env node
/**
 * Genera EVIDENCIA EN IMAGEN de cada prueba fallida de la última ejecución:
 *   reports/evidencia/<HU>/<ID>__<titulo>.png   +   reports/evidencia/INDICE.md
 *
 *  - Pruebas de navegador: copia la captura del momento de la falla (Playwright).
 *  - Pruebas de API y unitarias (no tienen pantalla): dibuja una "tarjeta de evidencia"
 *    con el caso, el motivo de la falla y los intercambios HTTP reales (petición → respuesta)
 *    registrados por e2e/support/api.ts, y la fotografía con Chromium.
 *
 * Uso:  node scripts/evidencia.mjs      (lo ejecuta npm run qa después de las pruebas)
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "@playwright/test"

const TESTING = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const OUT = path.join(TESTING, "reports", "evidencia")
const UNIT_JSON = path.join(TESTING, "reports", "unit", "results.json")
const E2E_JSON = path.join(TESTING, "reports", "e2e", "results.json")
const ID_RE = /TCN-PE-[A-Z]{3}-[A-Z]{3}-\d{3}|CPF-HU\d{2}-[A-Z]+-\d{3}/
const HU_OF = { HCL: "HU-0017", MKT: "HU-0018", FOT: "HU-0019", DEP: "Despliegue" }

const stripAnsi = (s = "") => s.replace(/\u001b\[[0-9;]*m/g, "")
const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const slug = (s) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70).toLowerCase()
const cleanError = (msg = "") =>
  stripAnsi(msg)
    .split(/\r?\n/)
    .filter((l) => !/^\s+at |node_modules|^\s*$/.test(l))
    .slice(0, 18)
    .join("\n")

/** @type {{id:string, hu:string, title:string, source:string, error:string, screenshot?:string, http:any[]}[]} */
const failures = []

if (fs.existsSync(E2E_JSON)) {
  const e2e = JSON.parse(fs.readFileSync(E2E_JSON, "utf8"))
  const walk = (suite, prefix = "") => {
    const title = [prefix, suite.title].filter(Boolean).join(" › ")
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        const last = t.results?.at(-1)
        if (t.status === "skipped" || !last || last.status === "passed") continue
        const id = spec.title.match(ID_RE)?.[0]
        if (!id) continue
        const shot = (last.attachments ?? []).find((a) => a.contentType === "image/png" && a.path && /failed|screenshot/i.test(a.name + a.path))
        const http = (last.attachments ?? [])
          .filter((a) => a.name === "http" && a.body)
          .map((a) => JSON.parse(Buffer.from(a.body, "base64").toString("utf8")))
        failures.push({
          id,
          hu: HU_OF[id.split("-")[2]] ?? "Otros",
          title: spec.title,
          source: `Playwright · ${t.projectName}`,
          error: cleanError(last.error?.message ?? ""),
          screenshot: shot?.path,
          http,
        })
      }
    }
    for (const child of suite.suites ?? []) walk(child, title)
  }
  for (const suite of e2e.suites ?? []) walk(suite)
}

if (fs.existsSync(UNIT_JSON)) {
  const unit = JSON.parse(fs.readFileSync(UNIT_JSON, "utf8"))
  for (const file of unit.testResults ?? []) {
    for (const t of file.assertionResults ?? []) {
      if (t.status !== "failed") continue
      const id = (t.fullName ?? t.title).match(ID_RE)?.[0]
      if (!id || !HU_OF[id.split("-")[2]]) continue
      failures.push({
        id,
        hu: HU_OF[id.split("-")[2]],
        title: t.title,
        source: `Vitest · ${path.relative(TESTING, file.name).replace(/\\/g, "/")}`,
        error: cleanError((t.failureMessages ?? []).join("\n")),
        http: [],
      })
    }
  }
}

const card = (f) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
  body{margin:0;font:15px/1.45 "Segoe UI",system-ui,sans-serif;background:#f1f5f9;color:#0f172a}
  .wrap{width:1100px;padding:28px}
  .head{background:#0b2035;color:#fff;border-radius:12px 12px 0 0;padding:18px 22px}
  .id{font:600 13px/1 ui-monospace,Consolas,monospace;color:#fca5a5;letter-spacing:.5px}
  h1{font-size:20px;margin:8px 0 4px} .src{font-size:12px;color:#cbd5e1}
  .body{background:#fff;border:1px solid #e2e8f0;border-top:0;border-radius:0 0 12px 12px;padding:18px 22px}
  .tag{display:inline-block;background:#fee2e2;color:#991b1b;font-weight:700;font-size:12px;padding:3px 9px;border-radius:99px}
  h2{font-size:13px;text-transform:uppercase;color:#475569;letter-spacing:.6px;margin:18px 0 6px}
  pre{background:#0f172a;color:#e2e8f0;border-radius:8px;padding:12px 14px;white-space:pre-wrap;word-break:break-word;font:12.5px/1.5 ui-monospace,Consolas,monospace;margin:0}
  .ex{border:1px solid #e2e8f0;border-radius:8px;margin-bottom:10px;overflow:hidden}
  .req{background:#f8fafc;padding:8px 12px;font:600 13px ui-monospace,Consolas,monospace}
  .st{float:right;padding:1px 8px;border-radius:6px;background:#e2e8f0} .st.bad{background:#fee2e2;color:#991b1b}
  .foot{margin-top:14px;font-size:11px;color:#64748b}
</style></head><body><div class="wrap">
  <div class="head"><div class="id">${esc(f.id)} · ${esc(f.hu)}</div><h1>${esc(f.title.replace(f.id, "").replace(/^\s*—\s*/, ""))}</h1><div class="src">${esc(f.source)}</div></div>
  <div class="body"><span class="tag">❌ FALLA DETECTADA</span>
    <h2>Resultado vs. esperado</h2><pre>${esc(f.error || "Sin mensaje")}</pre>
    ${f.http.length ? `<h2>Intercambio HTTP real con el backend (últimos ${Math.min(4, f.http.length)})</h2>${f.http.slice(-4)
      .map(
        (h) => `<div class="ex"><div class="req">${esc(h.method)} ${esc(h.path)} <span class="st">HTTP ${h.status}</span>
        <div style="font-weight:400;color:#64748b;font-size:12px">rol: ${esc(h.role ?? "sin sesión")}${h.requestBody ? ` · cuerpo: ${esc(h.requestBody)}` : ""}</div></div>
        <pre>${esc(h.responseBody)}</pre></div>`
      )
      .join("")}` : ""}
    <div class="foot">Generado por Testing/scripts/evidencia.mjs · ${new Date().toLocaleString("es-PE")}</div>
  </div></div></body></html>`

fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
const browser = failures.some((f) => !f.screenshot) ? await chromium.launch() : null
const page = browser ? await browser.newPage({ viewport: { width: 1100, height: 600 }, deviceScaleFactor: 1 }) : null
const index = []

for (const f of failures) {
  const dir = path.join(OUT, f.hu)
  fs.mkdirSync(dir, { recursive: true })
  let name = `${f.id}__${slug(f.title.replace(f.id, ""))}.png`
  while (fs.existsSync(path.join(dir, name))) name = name.replace(/(\d*)\.png$/, (_, n) => `${Number(n || 1) + 1}.png`)
  const file = path.join(dir, name)
  if (f.screenshot && fs.existsSync(f.screenshot)) {
    fs.copyFileSync(f.screenshot, file)
  } else {
    await page.setContent(card(f))
    await page.locator(".wrap").screenshot({ path: file })
  }
  index.push({ ...f, file: path.relative(OUT, file).replace(/\\/g, "/"), kind: f.screenshot ? "captura de pantalla" : "tarjeta (API/unitaria)" })
}
await browser?.close()

const byHu = Object.groupBy ? Object.groupBy(index, (i) => i.hu) : index.reduce((a, i) => ((a[i.hu] ??= []).push(i), a), {})
const md = [
  `# Evidencia de fallas — ${new Date().toLocaleString("es-PE")}`,
  "",
  `${index.length} evidencias. Navegador: captura del momento de la falla. API/unitarias: tarjeta con el resultado real y el intercambio HTTP.`,
  "",
  ...Object.entries(byHu).flatMap(([hu, items]) => [
    `## ${hu}`,
    "",
    "| Caso | Prueba | Tipo | Evidencia |",
    "|---|---|---|---|",
    ...items.map((i) => `| ${i.id} | ${i.title.replace(i.id, "").replace(/^\s*—\s*/, "").replace(/\|/g, "\\|")} | ${i.kind} | [${path.basename(i.file)}](${encodeURI(i.file)}) |`),
    "",
  ]),
].join("\n")
fs.writeFileSync(path.join(OUT, "INDICE.md"), md)
console.log(`Evidencia: ${index.length} imágenes en ${path.relative(TESTING, OUT)} (índice: INDICE.md)`)
