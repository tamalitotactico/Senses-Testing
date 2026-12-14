#!/usr/bin/env node
/**
 * Convierte Testing/performance/results/summary.json (salida de handleSummary de k6)
 * en dos informes en la raíz del repo:
 *   - Informe_Pruebas_Rendimiento.md    (Markdown, igual formato que los demás catálogos/planes)
 *   - Informe_Pruebas_Rendimiento.html  (HTML con estilo de reporte, listo para "Imprimir > Guardar como PDF")
 */
const fs = require("fs");
const path = require("path");

const SUMMARY_PATH = path.join(__dirname, "results", "summary.json");
const MD_OUTPUT_PATH = path.join(__dirname, "..", "docs", "informes", "Informe_Pruebas_Rendimiento.md");
const HTML_OUTPUT_PATH = path.join(__dirname, "..", "docs", "informes", "Informe_Pruebas_Rendimiento.html");

if (!fs.existsSync(SUMMARY_PATH)) {
  console.error(`No existe ${SUMMARY_PATH}. Ejecuta primero: k6 run k6/api-performance.js (dentro de Testing/performance/)`);
  process.exit(1);
}

const data = JSON.parse(fs.readFileSync(SUMMARY_PATH, "utf8"));
const m = data.metrics;

const ms = (v) => (v === undefined || v === null ? "—" : `${v.toFixed(1)} ms`);
const pct = (v) => (v === undefined || v === null ? "—" : `${(v * 100).toFixed(2)}%`);
const num = (v) => (v === undefined || v === null ? "—" : v.toLocaleString("es-PE", { maximumFractionDigits: 2 }));
const esc = (v) => String(v ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));

function thresholdRows() {
  const rows = [];
  for (const [name, metric] of Object.entries(m)) {
    if (!metric.thresholds) continue;
    for (const [thr, result] of Object.entries(metric.thresholds)) {
      rows.push({ metric: name, threshold: thr, ok: result.ok });
    }
  }
  return rows;
}

function requestCountForGroup(groupName) {
  const groups = data.root_group?.groups;
  if (!groups) return undefined;
  for (const key of Object.keys(groups)) {
    const g = groups[key];
    if (g.name !== groupName) continue;
    const checks = g.checks;
    if (!checks) return undefined;
    const first = checks["0"] ?? Object.values(checks)[0];
    if (!first) return undefined;
    return first.passes + first.fails;
  }
  return undefined;
}

const ENDPOINTS = [
  { label: "POST /auth/login", metricKey: "endpoint_login", groupName: "POST /auth/login" },
  { label: "GET /api/v1/patients (paginado)", metricKey: "endpoint_patients_list", groupName: "GET /patients (paginado)" },
  { label: "GET /api/v1/patients/search", metricKey: "endpoint_patients_search", groupName: "GET /patients/search" },
  { label: "GET /api/v1/appointments", metricKey: "endpoint_appointments", groupName: "GET /appointments" },
  { label: "GET /api/v1/dashboard/patients", metricKey: "endpoint_dashboard_patients", groupName: "GET /dashboard/patients" },
  { label: "GET /api/v1/offices", metricKey: "endpoint_offices", groupName: "GET /offices" },
  { label: "GET /api/v1/locations", metricKey: "endpoint_locations", groupName: "GET /locations" },
];

const endpointStats = ENDPOINTS.map((e) => {
  const met = m[e.metricKey];
  const v = met ? met.values : {};
  return {
    label: e.label,
    count: requestCountForGroup(e.groupName),
    avg: v.avg,
    med: v.med,
    p90: v["p(90)"],
    p95: v["p(95)"],
    max: v.max,
  };
});

const totalRequests = m.http_reqs?.values?.count ?? 0;
const rps = m.http_reqs?.values?.rate ?? 0;
const errorRate = m.http_req_failed?.values?.rate ?? 0;
const durationOverall = m.http_req_duration?.values ?? {};
const maxVUs = m.vus_max?.values?.value ?? "—";
const iterations = m.iterations?.values?.count ?? "—";
const testDurationMs = data.state?.testRunDurationMs ?? null;
const testDurationLabel = testDurationMs ? `${(testDurationMs / 1000).toFixed(1)} s` : "—";

const thresholds = thresholdRows();
const thresholdsPassed = thresholds.filter((t) => t.ok).length;
const thresholdsTotal = thresholds.length;
const allThresholdsPassed = thresholdsTotal > 0 && thresholdsPassed === thresholdsTotal;

const checksMetric = m.checks?.values;
const checksRate = checksMetric ? checksMetric.rate : null;

const now = new Date();
const fecha = now.toLocaleDateString("es-PE", { day: "2-digit", month: "2-digit", year: "numeric" });

const findingsMd = allThresholdsPassed
  ? "- No se detectaron endpoints que superen los umbrales definidos bajo esta carga (5 VUs de login + hasta 15 VUs navegando).\n- Se recomienda repetir la prueba con volúmenes de datos mayores (miles de pacientes/citas) antes de considerar estos resultados representativos de producción, ya que la base sembrada para esta ejecución es pequeña (datos de demostración)."
  : "- Revisar en la sección 3 qué umbral(es) específico(s) fallaron y en qué escenario/endpoint (sección 4) se concentra el mayor tiempo de respuesta.\n- Si el cuello de botella está en `POST /auth/login`, el costo dominante suele ser `bcrypt.compare` — validar el `saltRounds` configurado.\n- Si el cuello de botella está en endpoints de listado (`/patients`, `/appointments`), revisar índices de base de datos y si el `include`/`select` de Prisma trae relaciones innecesarias.";

// ============================= MARKDOWN =============================

const md = `# Informe de Pruebas de Rendimiento — Backend Senses

**Herramienta:** k6 (Grafana Labs) v2.1.0
**Objetivo:** medir tiempos de respuesta, throughput y tasa de error del backend (Node/Express + Prisma + PostgreSQL) bajo carga concurrente moderada, sobre endpoints reales de autenticación, pacientes, citas, dashboard, consultorios y sedes.
**Fecha de ejecución:** ${fecha}
**Script:** \`Testing/performance/k6/api-performance.js\`
**Ambiente:** Backend local (\`localhost:5000\`), PostgreSQL 15.3 en Docker, base de datos sembrada con datos de demostración (\`npm run seed-database\` + \`seed-regions\` + \`seed-patient-intake\`)

---

## 1. Resumen ejecutivo

| Indicador | Valor |
|---|---|
| Total de requests HTTP | ${num(totalRequests)} |
| Throughput (requests/seg) | ${num(rps)} req/s |
| Tasa de error HTTP | ${pct(errorRate)} |
| Duración total de la prueba | ${testDurationLabel} |
| VUs máximos concurrentes | ${maxVUs} |
| Iteraciones completadas | ${num(iterations)} |
| Checks funcionales superados | ${checksRate !== null ? pct(checksRate) : "—"} |
| Umbrales (thresholds) definidos | ${thresholdsTotal} |
| Umbrales cumplidos | ${thresholdsPassed} / ${thresholdsTotal} ${allThresholdsPassed ? "✅" : "⚠️"} |

**Veredicto general:** ${
  allThresholdsPassed
    ? "✅ El backend cumplió todos los umbrales de rendimiento definidos bajo la carga probada."
    : "⚠️ Uno o más umbrales de rendimiento NO se cumplieron. Ver sección 3 (Umbrales) y 5 (Hallazgos)."
}

---

## 2. Tiempos de respuesta globales (\`http_req_duration\`)

| Métrica | Valor |
|---|---|
| Promedio | ${ms(durationOverall.avg)} |
| Mediana (p50) | ${ms(durationOverall.med)} |
| Mínimo | ${ms(durationOverall.min)} |
| p90 | ${ms(durationOverall["p(90)"])} |
| p95 | ${ms(durationOverall["p(95)"])} |
| Máximo | ${ms(durationOverall.max)} |

---

## 3. Umbrales de aceptación (thresholds)

| Métrica | Umbral | Resultado |
|---|---|---|
${thresholds.map((t) => `| \`${t.metric}\` | \`${t.threshold}\` | ${t.ok ? "✅ Cumple" : "🔴 No cumple"} |`).join("\n")}

---

## 4. Desglose por endpoint

| Endpoint | Requests | Promedio | Mediana | p90 | p95 | Máximo |
|---|---|---|---|---|---|---|
${endpointStats.map((e) => `| ${e.label} | ${num(e.count)} | ${ms(e.avg)} | ${ms(e.med)} | ${ms(e.p90)} | ${ms(e.p95)} | ${ms(e.max)} |`).join("\n")}

---

## 5. Escenarios ejecutados

| Escenario | Ejecutor | Carga | Duración |
|---|---|---|---|
| \`login_load\` | constant-vus | 5 VUs constantes | 20 s |
| \`api_browsing\` | ramping-vus | 0→15 VUs (10s) · 15 VUs sostenidos (40s) · 15→0 VUs (10s) | 60 s |

\`api_browsing\` simula una sesión típica de Admisión: búsqueda de pacientes, listado paginado, consulta de citas, contador del dashboard, consultorios y sedes — en ese orden, con pausas cortas entre llamadas (think time).

---

## 6. Hallazgos y recomendaciones

${findingsMd}
- Esta prueba corrió contra una base de datos **local recién sembrada con datos de demostración** (pocos registros). Los resultados **no son extrapolables a producción** sin repetir la prueba con un volumen de datos realista y, de ser posible, en un ambiente con las mismas características de infraestructura que producción.
- No se probaron endpoints de escritura (POST/PUT/PATCH) de forma sostenida para evitar contaminar la base de datos sembrada con datos de prueba; si se requiere medir el rendimiento de creación de citas/pacientes, se recomienda un ambiente descartable (contenedor efímero) por corrida.
- **Hallazgo de higiene de código (no bloqueante):** cada llamada a \`GET /api/v1/appointments\` sin filtro imprime \`undefined\` en el log del servidor (\`console.log(search)\` en \`src/features/appointment/service.ts:25\`, donde \`search\` no está definido en ese código path). Bajo esta prueba generó más de 2000 líneas de log en ~90 segundos. No afectó los tiempos de respuesta medidos, pero en producción bajo carga sostenida el I/O de logging puede volverse un costo no despreciable y, sobre todo, **dificulta encontrar errores reales entre el ruido**. Se recomienda remover o condicionar ese \`console.log\` (y los similares detectados en \`dashboard/service.ts\`, \`offices/service.ts\`, \`locations/service.ts\`, \`auth.controller.ts\`) antes de pasar a producción.

---

## 7. Cómo reproducir esta prueba

\`\`\`powershell
# 1. Backend con base de datos levantada y sembrada (ver backend/docker-compose.yml)
cd backend
docker compose up -d
npx prisma migrate deploy
npx prisma generate
npm run seed-regions
npm run seed-database
npm run seed-patient-intake
npx tsx server.ts

# 2. En otra terminal, ejecutar la prueba de carga
cd Testing/performance
k6 run k6/api-performance.js

# 3. Generar los informes (Markdown + HTML) a partir del resultado
node generate-report.js
\`\`\`
`;

fs.writeFileSync(MD_OUTPUT_PATH, md, "utf8");
console.log(`Informe Markdown generado: ${MD_OUTPUT_PATH}`);

// ============================== HTML ==============================

const maxP95 = Math.max(...endpointStats.map((e) => e.p95 || 0), 1);

function barRow(e) {
  const widthPct = Math.max(2, ((e.p95 || 0) / maxP95) * 100).toFixed(1);
  return `
      <div class="bar-row">
        <div class="bar-label">${esc(e.label)}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${widthPct}%"></div></div>
        <div class="bar-value">${ms(e.p95)}</div>
      </div>`;
}

function endpointTableRows() {
  return endpointStats
    .map(
      (e) => `
      <tr>
        <td>${esc(e.label)}</td>
        <td class="num">${num(e.count)}</td>
        <td class="num">${ms(e.avg)}</td>
        <td class="num">${ms(e.med)}</td>
        <td class="num">${ms(e.p90)}</td>
        <td class="num">${ms(e.p95)}</td>
        <td class="num">${ms(e.max)}</td>
      </tr>`
    )
    .join("");
}

function thresholdTableRows() {
  return thresholds
    .map(
      (t) => `
      <tr>
        <td><code>${esc(t.metric)}</code></td>
        <td><code>${esc(t.threshold)}</code></td>
        <td>${t.ok ? '<span class="badge ok">Cumple</span>' : '<span class="badge fail">No cumple</span>'}</td>
      </tr>`
    )
    .join("");
}

const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<title>Informe de Pruebas de Rendimiento — Backend Senses</title>
<style>
  :root {
    --navy: #0b2238;
    --line: #dce3ec;
    --bg: #f5f7fa;
    --muted: #64748b;
    --green: #16a34a;
    --red: #dc2626;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, "Segoe UI", Arial, sans-serif;
    color: #172033;
    background: #fff;
    font-size: 13px;
    line-height: 1.5;
  }
  .page { max-width: 900px; margin: 0 auto; padding: 36px 40px; }
  header.doc-header { border-bottom: 3px solid var(--navy); padding-bottom: 16px; margin-bottom: 24px; }
  header.doc-header h1 { margin: 0 0 8px; font-size: 22px; color: var(--navy); }
  .meta { color: var(--muted); font-size: 12px; line-height: 1.7; }
  .meta b { color: #172033; }
  h2 {
    font-size: 15px;
    color: var(--navy);
    border-bottom: 1px solid var(--line);
    padding-bottom: 6px;
    margin-top: 30px;
  }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12.5px; }
  th, td { border-bottom: 1px solid var(--line); padding: 7px 10px; text-align: left; }
  th { background: #f1f5f9; font-weight: 700; color: #334155; }
  td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  code { background: #f1f5f9; padding: 1px 5px; border-radius: 4px; font-size: 11.5px; }
  .badge { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .badge.ok { background: #dcfce7; color: #166534; }
  .badge.fail { background: #fee2e2; color: #991b1b; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-top: 14px; }
  .kpi-card { border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; background: var(--bg); }
  .kpi-card .label { font-size: 10.5px; color: var(--muted); font-weight: 700; text-transform: uppercase; }
  .kpi-card .value { font-size: 18px; font-weight: 800; margin-top: 3px; }
  .verdict { margin-top: 16px; padding: 12px 14px; border-radius: 8px; font-weight: 700; font-size: 13px; }
  .verdict.ok { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
  .verdict.fail { background: #fef9c3; color: #854d0e; border: 1px solid #fde047; }
  .bar-row { display: grid; grid-template-columns: 220px 1fr 70px; align-items: center; gap: 10px; margin: 8px 0; }
  .bar-label { font-size: 11.5px; color: #334155; }
  .bar-track { background: #eef2f7; border-radius: 5px; height: 14px; overflow: hidden; }
  .bar-fill { background: linear-gradient(90deg, #0ea5e9, #0b2238); height: 100%; border-radius: 5px; }
  .bar-value { font-size: 11.5px; text-align: right; font-variant-numeric: tabular-nums; color: var(--muted); }
  ul.findings { padding-left: 20px; }
  ul.findings li { margin-bottom: 8px; }
  pre.repro { background: #0b2238; color: #eaf2fb; padding: 14px; border-radius: 8px; font-size: 11.5px; overflow-x: auto; }
  footer { margin-top: 30px; padding-top: 12px; border-top: 1px solid var(--line); color: var(--muted); font-size: 11px; }
  @media print {
    body { font-size: 12px; }
    .page { max-width: none; padding: 0 18px; }
    h2 { page-break-after: avoid; }
    table, .bar-row { page-break-inside: avoid; }
  }
</style>
</head>
<body>
<div class="page">

  <header class="doc-header">
    <h1>Informe de Pruebas de Rendimiento — Backend Senses</h1>
    <div class="meta">
      <div><b>Herramienta:</b> k6 (Grafana Labs) v2.1.0</div>
      <div><b>Fecha de ejecución:</b> ${fecha}</div>
      <div><b>Script:</b> <code>Testing/performance/k6/api-performance.js</code></div>
      <div><b>Ambiente:</b> Backend local (localhost:5000), PostgreSQL 15.3 en Docker, base de datos sembrada con datos de demostración</div>
      <div><b>Objetivo:</b> medir tiempos de respuesta, throughput y tasa de error del backend (Node/Express + Prisma + PostgreSQL) bajo carga concurrente moderada, sobre endpoints reales de autenticación, pacientes, citas, dashboard, consultorios y sedes.</div>
    </div>
  </header>

  <h2>1. Resumen ejecutivo</h2>
  <div class="kpi-grid">
    <div class="kpi-card"><div class="label">Requests totales</div><div class="value">${num(totalRequests)}</div></div>
    <div class="kpi-card"><div class="label">Throughput</div><div class="value">${num(rps)} req/s</div></div>
    <div class="kpi-card"><div class="label">Tasa de error</div><div class="value">${pct(errorRate)}</div></div>
    <div class="kpi-card"><div class="label">Duración total</div><div class="value">${testDurationLabel}</div></div>
    <div class="kpi-card"><div class="label">VUs máximos</div><div class="value">${maxVUs}</div></div>
    <div class="kpi-card"><div class="label">Iteraciones</div><div class="value">${num(iterations)}</div></div>
    <div class="kpi-card"><div class="label">Checks OK</div><div class="value">${checksRate !== null ? pct(checksRate) : "—"}</div></div>
    <div class="kpi-card"><div class="label">Umbrales cumplidos</div><div class="value">${thresholdsPassed}/${thresholdsTotal}</div></div>
  </div>
  <div class="verdict ${allThresholdsPassed ? "ok" : "fail"}">
    ${
      allThresholdsPassed
        ? "✅ Veredicto: el backend cumplió todos los umbrales de rendimiento definidos bajo la carga probada."
        : "⚠️ Veredicto: uno o más umbrales de rendimiento NO se cumplieron. Ver secciones 3 y 6."
    }
  </div>

  <h2>2. Tiempos de respuesta globales (http_req_duration)</h2>
  <table>
    <tr><th>Métrica</th><th>Valor</th></tr>
    <tr><td>Promedio</td><td>${ms(durationOverall.avg)}</td></tr>
    <tr><td>Mediana (p50)</td><td>${ms(durationOverall.med)}</td></tr>
    <tr><td>Mínimo</td><td>${ms(durationOverall.min)}</td></tr>
    <tr><td>p90</td><td>${ms(durationOverall["p(90)"])}</td></tr>
    <tr><td>p95</td><td>${ms(durationOverall["p(95)"])}</td></tr>
    <tr><td>Máximo</td><td>${ms(durationOverall.max)}</td></tr>
  </table>

  <h2>3. Umbrales de aceptación (thresholds)</h2>
  <table>
    <tr><th>Métrica</th><th>Umbral</th><th>Resultado</th></tr>
    ${thresholdTableRows()}
  </table>

  <h2>4. Desglose por endpoint — p95 comparado</h2>
  <div class="bars">${endpointStats.map(barRow).join("")}
  </div>
  <table>
    <tr><th>Endpoint</th><th class="num">Requests</th><th class="num">Promedio</th><th class="num">Mediana</th><th class="num">p90</th><th class="num">p95</th><th class="num">Máximo</th></tr>
    ${endpointTableRows()}
  </table>

  <h2>5. Escenarios ejecutados</h2>
  <table>
    <tr><th>Escenario</th><th>Ejecutor</th><th>Carga</th><th>Duración</th></tr>
    <tr><td><code>login_load</code></td><td>constant-vus</td><td>5 VUs constantes</td><td>20 s</td></tr>
    <tr><td><code>api_browsing</code></td><td>ramping-vus</td><td>0→15 VUs (10s) · 15 VUs sostenidos (40s) · 15→0 VUs (10s)</td><td>60 s</td></tr>
  </table>
  <p><code>api_browsing</code> simula una sesión típica de Admisión: búsqueda de pacientes, listado paginado, consulta de citas, contador del dashboard, consultorios y sedes — en ese orden, con pausas cortas entre llamadas (think time).</p>

  <h2>6. Hallazgos y recomendaciones</h2>
  <ul class="findings">
    ${
      allThresholdsPassed
        ? "<li>No se detectaron endpoints que superen los umbrales definidos bajo esta carga (5 VUs de login + hasta 15 VUs navegando).</li><li>Se recomienda repetir la prueba con volúmenes de datos mayores (miles de pacientes/citas) antes de considerar estos resultados representativos de producción, ya que la base sembrada para esta ejecución es pequeña (datos de demostración).</li>"
        : "<li>Revisar en la sección 3 qué umbral(es) específico(s) fallaron y en qué escenario/endpoint (sección 4) se concentra el mayor tiempo de respuesta.</li><li>Si el cuello de botella está en <code>POST /auth/login</code>, el costo dominante suele ser <code>bcrypt.compare</code> — validar el <code>saltRounds</code> configurado.</li><li>Si el cuello de botella está en endpoints de listado (<code>/patients</code>, <code>/appointments</code>), revisar índices de base de datos y si el <code>include</code>/<code>select</code> de Prisma trae relaciones innecesarias.</li>"
    }
    <li>Esta prueba corrió contra una base de datos <b>local recién sembrada con datos de demostración</b> (pocos registros). Los resultados <b>no son extrapolables a producción</b> sin repetir la prueba con un volumen de datos realista y, de ser posible, en un ambiente con las mismas características de infraestructura que producción.</li>
    <li>No se probaron endpoints de escritura (POST/PUT/PATCH) de forma sostenida para evitar contaminar la base de datos sembrada con datos de prueba; si se requiere medir el rendimiento de creación de citas/pacientes, se recomienda un ambiente descartable (contenedor efímero) por corrida.</li>
    <li><b>Hallazgo de higiene de código (no bloqueante):</b> cada llamada a <code>GET /api/v1/appointments</code> sin filtro imprime <code>undefined</code> en el log del servidor (<code>console.log(search)</code> en <code>src/features/appointment/service.ts:25</code>, donde <code>search</code> no está definido en ese código path). Bajo esta prueba generó más de 2000 líneas de log en ~90 segundos. No afectó los tiempos de respuesta medidos, pero en producción bajo carga sostenida el I/O de logging puede volverse un costo no despreciable y, sobre todo, dificulta encontrar errores reales entre el ruido. Se recomienda remover o condicionar ese <code>console.log</code> (y los similares detectados en <code>dashboard/service.ts</code>, <code>offices/service.ts</code>, <code>locations/service.ts</code>, <code>auth.controller.ts</code>) antes de pasar a producción.</li>
  </ul>

  <h2>7. Cómo reproducir esta prueba</h2>
  <pre class="repro"># 1. Backend con base de datos levantada y sembrada
cd backend
docker compose up -d
npx prisma migrate deploy
npx prisma generate
npm run seed-regions
npm run seed-database
npm run seed-patient-intake
npx tsx server.ts

# 2. En otra terminal, ejecutar la prueba de carga
cd Testing/performance
k6 run k6/api-performance.js

# 3. Generar los informes (Markdown + HTML) a partir del resultado
node generate-report.js</pre>

  <footer>Generado automáticamente a partir de Testing/performance/results/summary.json — Senses Psicólogos, equipo de QA.</footer>
</div>
</body>
</html>
`;

fs.writeFileSync(HTML_OUTPUT_PATH, html, "utf8");
console.log(`Informe HTML generado: ${HTML_OUTPUT_PATH}`);
