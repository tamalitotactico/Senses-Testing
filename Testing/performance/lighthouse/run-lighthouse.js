#!/usr/bin/env node
/**
 * Ejecuta auditorías de Lighthouse sobre las rutas PÚBLICAS del frontend Senses.
 *
 * Por qué solo rutas públicas: el store de autenticación (Zustand, en
 * `src/store/auth/auth.store.ts`) es **solo en memoria** — no usa `persist` ni
 * localStorage. El token se restaura vía cookie de refresh al bootstrapear la
 * app. Lighthouse arranca un navegador limpio, sin cookies ni estado, por lo que
 * las rutas protegidas redirigen a login/access-denied y no pueden auditarse sin
 * un flujo de login scripteado (ver README).
 *
 * Genera, por cada combinación (ruta × formato):
 *   - results/lighthouse/<slug>.json  (datos crudos, los consume generate-frontend-report.js)
 *   - results/lighthouse/<slug>.html  (informe visual nativo de Lighthouse)
 *
 * Uso:
 *   node run-lighthouse.js                       # usa http://localhost:4173
 *   node run-lighthouse.js http://localhost:5173 # otra base URL
 */
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const BASE_URL = process.argv[2] || "http://localhost:4173";
const OUT_DIR = path.join(__dirname, "..", "results", "lighthouse");

// Lighthouse requiere un navegador Chromium. En este equipo se usa Edge.
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);

const chromePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!chromePath) {
  console.error("No se encontró un navegador Chromium (Chrome/Edge). Define CHROME_PATH.");
  process.exit(1);
}

// Rutas públicas auditables + formato de dispositivo.
// desktop = representativo del uso real (sistema administrativo de clínica en PC).
// mobile  = revela el impacto del peso del bundle en dispositivos limitados.
const TARGETS = [
  { slug: "auth-desktop", route: "/auth", label: "Login", preset: "desktop" },
  { slug: "auth-mobile", route: "/auth", label: "Login", preset: "mobile" },
  { slug: "reset-desktop", route: "/auth/request-password-reset", label: "Solicitar restablecer contraseña", preset: "desktop" },
  { slug: "denied-desktop", route: "/access-denied", label: "Acceso denegado", preset: "desktop" },
];

fs.mkdirSync(OUT_DIR, { recursive: true });

console.log(`Navegador: ${chromePath}`);
console.log(`Base URL:  ${BASE_URL}\n`);

for (const t of TARGETS) {
  const url = `${BASE_URL}${t.route}`;
  const outBase = path.join(OUT_DIR, t.slug);
  console.log(`▶ Auditando ${t.label} [${t.preset}] → ${url}`);

  // El preset "mobile" es el default de Lighthouse; solo se pasa flag para desktop.
  const presetFlag = t.preset === "desktop" ? "--preset=desktop " : "";
  const cmd =
    `npx --yes lighthouse "${url}" ${presetFlag}` +
    `--output=json --output=html --output-path="${outBase}" ` +
    `--chrome-flags="--headless --no-sandbox --disable-gpu" --quiet`;

  try {
    execSync(cmd, {
      stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, CHROME_PATH: chromePath },
      timeout: 180000,
    });
  } catch (err) {
    // En Windows, chrome-launcher suele fallar al borrar su carpeta temporal
    // (EPERM) DESPUÉS de haber escrito el informe. Solo es fatal si no hay JSON.
    const stderr = String(err.stderr || "");
    if (!stderr.includes("EPERM")) {
      console.warn(`  ⚠ Lighthouse devolvió error: ${stderr.split("\n")[0]}`);
    }
  }

  const jsonPath = `${outBase}.report.json`;
  const finalJson = fs.existsSync(jsonPath) ? jsonPath : `${outBase}.json`;
  if (fs.existsSync(finalJson)) {
    const r = JSON.parse(fs.readFileSync(finalJson, "utf8"));
    const perf = r.categories?.performance?.score;
    console.log(`  ✓ Performance: ${perf === null || perf === undefined ? "n/a" : Math.round(perf * 100)}`);
  } else {
    console.error(`  ✗ No se generó el informe para ${t.slug}`);
  }
}

console.log("\nListo. Genera el informe consolidado con:\n  node ../generate-frontend-report.js");
