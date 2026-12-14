#!/usr/bin/env node
/**
 * Consolida los informes de Lighthouse (Testing/performance/results/lighthouse/*.report.json)
 * en dos entregables en la raíz del repo:
 *   - Informe_Rendimiento_Frontend.md
 *   - Informe_Rendimiento_Frontend.html  (listo para exportar a PDF)
 */
const fs = require("fs");
const path = require("path");

const LH_DIR = path.join(__dirname, "results", "lighthouse");
const MD_OUT = path.join(__dirname, "..", "docs", "informes", "Informe_Rendimiento_Frontend.md");
const HTML_OUT = path.join(__dirname, "..", "docs", "informes", "Informe_Rendimiento_Frontend.html");

const TARGETS = [
  { slug: "auth-desktop", label: "Login (/auth)", device: "Escritorio" },
  { slug: "auth-mobile", label: "Login (/auth)", device: "Móvil" },
  { slug: "reset-desktop", label: "Restablecer contraseña (/auth/request-password-reset)", device: "Escritorio" },
  { slug: "denied-desktop", label: "Acceso denegado (/access-denied)", device: "Escritorio" },
];

// Tamaños reales del bundle de producción (npx vite build).
const BUNDLE = [
  { file: "assets/index-*.js", raw: 3287, gzip: 1008, note: "Chunk único — sin code-splitting" },
  { file: "assets/index-*.css", raw: 111, gzip: 19, note: "Estilos (Tailwind)" },
  { file: "logo-ico.png", raw: 140, gzip: null, note: "Ícono sin optimizar" },
  { file: "assets/logo-dark-cut-*.jpeg", raw: 69, gzip: null, note: "Logo" },
];

const esc = (v) => String(v ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const scoreOf = (r, cat) => {
  const s = r.categories?.[cat]?.score;
  return s === null || s === undefined ? null : Math.round(s * 100);
};
const metric = (r, id) => r.audits?.[id]?.displayValue ?? "—";
const fmtScore = (s) => (s === null ? "—" : String(s));

const reports = [];
for (const t of TARGETS) {
  const p = path.join(LH_DIR, `${t.slug}.report.json`);
  if (!fs.existsSync(p)) {
    console.warn(`⚠ Falta ${p} — se omite.`);
    continue;
  }
  const r = JSON.parse(fs.readFileSync(p, "utf8"));
  reports.push({
    ...t,
    url: r.finalDisplayedUrl,
    lhVersion: r.lighthouseVersion,
    perf: scoreOf(r, "performance"),
    a11y: scoreOf(r, "accessibility"),
    bp: scoreOf(r, "best-practices"),
    seo: scoreOf(r, "seo"),
    fcp: metric(r, "first-contentful-paint"),
    lcp: metric(r, "largest-contentful-paint"),
    tbt: metric(r, "total-blocking-time"),
    cls: metric(r, "cumulative-layout-shift"),
    si: metric(r, "speed-index"),
    tti: metric(r, "interactive"),
    weight: metric(r, "total-byte-weight"),
    raw: r,
  });
}

if (!reports.length) {
  console.error("No hay informes de Lighthouse. Ejecuta primero: node lighthouse/run-lighthouse.js");
  process.exit(1);
}

const lhVersion = reports[0].lhVersion;
const fecha = new Date().toLocaleDateString("es-PE", { day: "2-digit", month: "2-digit", year: "numeric" });

// Oportunidades (tomadas del peor caso: móvil si existe, si no el primero)
const worst = reports.find((r) => r.device === "Móvil") || reports[0];
const opportunities = Object.values(worst.raw.audits)
  .filter((a) => a.details?.type === "opportunity" && a.numericValue > 0 && a.displayValue)
  .sort((a, b) => b.numericValue - a.numericValue)
  .slice(0, 5)
  .map((a) => ({ title: a.title, saving: a.displayValue }));

// Auditorías no superadas (del login desktop, representativo)
const base = reports.find((r) => r.slug === "auth-desktop") || reports[0];
function failedAudits(cat) {
  const refs = base.raw.categories[cat]?.auditRefs || [];
  return refs
    .map((ref) => base.raw.audits[ref.id])
    .filter((a) => a && a.score !== null && a.score < 1)
    .map((a) => a.title);
}
const failed = {
  accessibility: failedAudits("accessibility"),
  seo: failedAudits("seo"),
  "best-practices": failedAudits("best-practices"),
};

const scoreClass = (s) => (s === null ? "na" : s >= 90 ? "good" : s >= 50 ? "avg" : "poor");

// ============================= MARKDOWN =============================

const md = `# Informe de Rendimiento — Frontend Senses

**Herramienta:** Google Lighthouse ${lhVersion} (motor Chromium vía Microsoft Edge)
**Objetivo:** medir rendimiento de carga, accesibilidad, buenas prácticas y SEO del frontend (React 19 + Vite 6 + Tailwind) sobre el **bundle de producción real**.
**Fecha de ejecución:** ${fecha}
**Runner:** \`Testing/performance/lighthouse/run-lighthouse.js\`
**Ambiente:** build de producción (\`vite build\`) servido con \`vite preview\` en \`localhost:4173\`

> ⚠️ **Alcance:** solo se auditaron **rutas públicas**. El store de autenticación
> (\`src/store/auth/auth.store.ts\`) es **únicamente en memoria** — no usa \`persist\`
> ni localStorage; el token se restaura vía cookie de refresh. Lighthouse arranca
> un navegador limpio, sin sesión, por lo que las rutas protegidas (dashboard,
> pacientes, agenda, egresos) redirigen a login y **no pueden auditarse** sin un
> flujo de login scripteado. Ver sección 6.

---

## 1. Resumen ejecutivo — Puntajes Lighthouse

| Página | Dispositivo | Rendimiento | Accesibilidad | Buenas prácticas | SEO |
|---|---|---|---|---|---|
${reports.map((r) => `| ${r.label} | ${r.device} | **${fmtScore(r.perf)}** | ${fmtScore(r.a11y)} | ${fmtScore(r.bp)} | ${fmtScore(r.seo)} |`).join("\n")}

**Escala Lighthouse:** 90–100 bueno · 50–89 mejorable · 0–49 deficiente.

**Veredicto:** el frontend rinde **bien en escritorio** (${fmtScore(base.perf)}/100), que es el
contexto real de uso del sistema (personal de la clínica en PC). Sin embargo, en
**móvil cae a ${fmtScore((reports.find((r) => r.device === "Móvil") || {}).perf)}/100**, consecuencia directa del peso del bundle
JavaScript (ver sección 3).

---

## 2. Métricas Core Web Vitals

| Página | Dispositivo | FCP | LCP | TBT | CLS | Speed Index | TTI |
|---|---|---|---|---|---|---|---|
${reports.map((r) => `| ${r.label} | ${r.device} | ${r.fcp} | ${r.lcp} | ${r.tbt} | ${r.cls} | ${r.si} | ${r.tti} |`).join("\n")}

- **FCP** (First Contentful Paint): primer contenido visible.
- **LCP** (Largest Contentful Paint): elemento principal renderizado. Objetivo: < 2.5 s.
- **TBT** (Total Blocking Time): tiempo con el hilo principal bloqueado. Objetivo: < 200 ms.
- **CLS** (Cumulative Layout Shift): estabilidad visual. Objetivo: < 0.1.

**CLS = 0 en todas las páginas** — no hay saltos de maquetado, excelente.

---

## 3. Análisis del bundle de producción

| Archivo | Tamaño | Gzip | Observación |
|---|---|---|---|
${BUNDLE.map((b) => `| \`${b.file}\` | ${b.raw} KB | ${b.gzip !== null ? b.gzip + " KB" : "—"} | ${b.note} |`).join("\n")}

**Peso total transferido en la página de login:** ${base.weight}

🔴 **Hallazgo principal:** todo el JavaScript de la aplicación se empaqueta en un
**único chunk de 3,287 KB (1,008 KB comprimido)**. El propio Vite emite la
advertencia *"Some chunks are larger than 500 kB after minification"*. Esto implica
que un usuario que solo abre la pantalla de login descarga y parsea **toda** la
aplicación: dashboard, agenda, historias clínicas, inventario, contabilidad, etc.

---

## 4. Oportunidades de mejora detectadas por Lighthouse

| Oportunidad | Ahorro estimado |
|---|---|
${opportunities.map((o) => `| ${o.title} | ${o.saving} |`).join("\n")}

**Recomendación prioritaria:** implementar **code-splitting por ruta** con
\`React.lazy()\` + \`Suspense\` en \`AppRouter.tsx\`, o configurar
\`build.rollupOptions.output.manualChunks\` en \`vite.config.ts\`. Es la acción de
mayor impacto: reduciría drásticamente el JS descargado en el primer acceso.

---

## 5. Auditorías no superadas

### Accesibilidad
${failed.accessibility.length ? failed.accessibility.map((t) => `- ${t}`).join("\n") : "- Ninguna."}

En concreto, los \`<label>\` de **email** y **contraseña** del formulario de login
no alcanzan el ratio de contraste mínimo (WCAG AA). Es un ajuste de color de bajo
esfuerzo y afecta directamente la legibilidad para el personal de la clínica.

### SEO
${failed.seo.length ? failed.seo.map((t) => `- ${t}`).join("\n") : "- Ninguna."}

De impacto **bajo**: se trata de un sistema administrativo interno, no de un sitio
público que deba posicionar en buscadores.

### Buenas prácticas
${failed["best-practices"].length ? failed["best-practices"].map((t) => `- ${t}`).join("\n") : "- Ninguna."}

⚠️ **Aclaración importante sobre los errores de consola:** el error registrado es
un bloqueo de CORS al llamar \`https://senses-backend-n8x5.onrender.com/auth/refresh-token\`
desde \`localhost:4173\`. Esto es un **artefacto del entorno de prueba**, no un
defecto del producto: el build de producción apunta por diseño al backend remoto
(\`import.meta.env.MODE === 'production'\` en \`src/api/api.ts\`), y el origen
\`localhost:4173\` no está en la whitelist de CORS del backend (que sí incluye
\`localhost:5173\` y los dominios de producción). **No debe reportarse como bug.**

---

## 6. Limitaciones del alcance

1. **Rutas protegidas no auditadas.** Como el token de sesión vive solo en memoria
   (sin \`persist\`), Lighthouse no puede alcanzar dashboard, pacientes, agenda,
   historias clínicas ni el módulo de egresos. Para medirlas se requiere un flujo
   con Puppeteer que haga login real y luego dispare Lighthouse sobre la sesión
   activa (*user flows*). Es la ampliación natural de esta suite.
2. **Las páginas medidas son ligeras por naturaleza** (formularios sin consumo de
   datos). Los puntajes obtenidos reflejan sobre todo el **costo de arranque del
   bundle**, no el rendimiento de pantallas con tablas y consultas.
3. Medición local, sin latencia de red real ni CDN; en producción los tiempos de
   descarga del bundle serán **mayores** que los aquí registrados.

---

## 7. Defecto encontrado durante la preparación (fuera de Lighthouse)

🔴 **El build oficial de producción falla.** Ejecutar \`npm run build\` aborta con:

\`\`\`
src/features/accounting/pages/AdminExpensesPage.tsx(4,10): error TS1484:
'DateRange' is a type and must be imported using a type-only import
when 'verbatimModuleSyntax' is enabled.
\`\`\`

- **Causa:** \`import { DateRange } from "react-day-picker"\` debe ser
  \`import type { DateRange } from "react-day-picker"\`, porque \`tsconfig.app.json\`
  tiene \`verbatimModuleSyntax: true\`.
- **Impacto:** con el código actual **no es posible generar el build de producción**
  mediante el script oficial (\`tsc -b && vite build\`). Rollup emite además la
  advertencia *"DateRange is not exported by react-day-picker"*.
- **Origen:** archivo de la feature de egresos (HU-0008) incorporado manualmente.
- **Solución:** cambiar esa línea a \`import type\`. No se modificó el código fuente
  en esta ejecución; para poder medir se generó el bundle con \`npx vite build\`
  (esbuild elimina los tipos sin verificarlos).

---

## 8. Cómo reproducir

\`\`\`powershell
# 1. Generar el bundle de producción
cd frontend/frontend_project_centropsicologico_pisw2025-main
npx vite build            # usar 'npm run build' una vez corregido el error TS1484
npx vite preview --port 4173

# 2. En otra terminal, ejecutar las auditorías
cd Testing/performance
node lighthouse/run-lighthouse.js

# 3. Generar este informe (Markdown + HTML)
node generate-frontend-report.js
\`\`\`

Los informes visuales nativos de Lighthouse (uno por página) quedan en
\`Testing/performance/results/lighthouse/*.report.html\`.
`;

fs.writeFileSync(MD_OUT, md, "utf8");
console.log(`Informe Markdown generado: ${MD_OUT}`);

// ============================== HTML ==============================

const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<title>Informe de Rendimiento — Frontend Senses</title>
<style>
  :root { --navy:#0b2238; --line:#dce3ec; --bg:#f5f7fa; --muted:#64748b; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:-apple-system,"Segoe UI",Arial,sans-serif; color:#172033; background:#fff; font-size:13px; line-height:1.5; }
  .page { max-width:900px; margin:0 auto; padding:36px 40px; }
  header.doc-header { border-bottom:3px solid var(--navy); padding-bottom:16px; margin-bottom:24px; }
  header.doc-header h1 { margin:0 0 8px; font-size:22px; color:var(--navy); }
  .meta { color:var(--muted); font-size:12px; line-height:1.7; }
  .meta b { color:#172033; }
  h2 { font-size:15px; color:var(--navy); border-bottom:1px solid var(--line); padding-bottom:6px; margin-top:30px; }
  h3 { font-size:13px; color:var(--navy); margin-top:18px; margin-bottom:6px; }
  table { width:100%; border-collapse:collapse; margin-top:10px; font-size:12.5px; }
  th,td { border-bottom:1px solid var(--line); padding:7px 10px; text-align:left; }
  th { background:#f1f5f9; font-weight:700; color:#334155; }
  td.num { text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; }
  code { background:#f1f5f9; padding:1px 5px; border-radius:4px; font-size:11.5px; }
  .callout { padding:12px 14px; border-radius:8px; margin-top:14px; font-size:12.5px; }
  .callout.warn { background:#fef9c3; border:1px solid #fde047; color:#713f12; }
  .callout.bad { background:#fee2e2; border:1px solid #fca5a5; color:#7f1d1d; }
  .callout.info { background:#eff6ff; border:1px solid #bfdbfe; color:#1e3a8a; }
  .scores { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin-top:14px; }
  .score-card { border:1px solid var(--line); border-radius:8px; padding:10px 12px; background:var(--bg); text-align:center; }
  .score-card .label { font-size:10.5px; color:var(--muted); font-weight:700; text-transform:uppercase; }
  .score-card .value { font-size:24px; font-weight:800; margin-top:4px; }
  .value.good { color:#166534; } .value.avg { color:#b45309; } .value.poor { color:#b91c1c; } .value.na { color:var(--muted); }
  .pill { display:inline-block; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:700; }
  .pill.good { background:#dcfce7; color:#166534; }
  .pill.avg { background:#fef9c3; color:#854d0e; }
  .pill.poor { background:#fee2e2; color:#991b1b; }
  ul { padding-left:20px; } li { margin-bottom:6px; }
  pre { background:#0b2238; color:#eaf2fb; padding:12px; border-radius:8px; font-size:11.5px; overflow-x:auto; }
  footer { margin-top:30px; padding-top:12px; border-top:1px solid var(--line); color:var(--muted); font-size:11px; }
  @media print { body{font-size:12px;} .page{max-width:none;padding:0 18px;} h2{page-break-after:avoid;} table,.callout{page-break-inside:avoid;} }
</style>
</head>
<body>
<div class="page">

  <header class="doc-header">
    <h1>Informe de Rendimiento — Frontend Senses</h1>
    <div class="meta">
      <div><b>Herramienta:</b> Google Lighthouse ${esc(lhVersion)} (motor Chromium vía Microsoft Edge)</div>
      <div><b>Fecha de ejecución:</b> ${fecha}</div>
      <div><b>Runner:</b> <code>Testing/performance/lighthouse/run-lighthouse.js</code></div>
      <div><b>Ambiente:</b> build de producción (<code>vite build</code>) servido con <code>vite preview</code> en localhost:4173</div>
      <div><b>Objetivo:</b> medir rendimiento de carga, accesibilidad, buenas prácticas y SEO del frontend (React 19 + Vite 6 + Tailwind) sobre el bundle de producción real.</div>
    </div>
  </header>

  <div class="callout warn">
    <b>Alcance:</b> solo se auditaron <b>rutas públicas</b>. El store de autenticación
    (<code>src/store/auth/auth.store.ts</code>) es únicamente en memoria — sin <code>persist</code>
    ni localStorage. Lighthouse arranca un navegador limpio, sin sesión, por lo que las rutas
    protegidas (dashboard, pacientes, agenda, egresos) redirigen a login y no pueden auditarse
    sin un flujo de login scripteado. Ver sección 6.
  </div>

  <h2>1. Resumen ejecutivo — Puntajes Lighthouse</h2>
  <div class="scores">
    <div class="score-card"><div class="label">Rendimiento (escritorio)</div><div class="value ${scoreClass(base.perf)}">${fmtScore(base.perf)}</div></div>
    <div class="score-card"><div class="label">Accesibilidad</div><div class="value ${scoreClass(base.a11y)}">${fmtScore(base.a11y)}</div></div>
    <div class="score-card"><div class="label">Buenas prácticas</div><div class="value ${scoreClass(base.bp)}">${fmtScore(base.bp)}</div></div>
    <div class="score-card"><div class="label">SEO</div><div class="value ${scoreClass(base.seo)}">${fmtScore(base.seo)}</div></div>
  </div>
  <table>
    <tr><th>Página</th><th>Dispositivo</th><th>Rendimiento</th><th>Accesibilidad</th><th>Buenas prácticas</th><th>SEO</th></tr>
    ${reports
      .map(
        (r) => `<tr>
      <td>${esc(r.label)}</td><td>${esc(r.device)}</td>
      <td><span class="pill ${scoreClass(r.perf)}">${fmtScore(r.perf)}</span></td>
      <td><span class="pill ${scoreClass(r.a11y)}">${fmtScore(r.a11y)}</span></td>
      <td><span class="pill ${scoreClass(r.bp)}">${fmtScore(r.bp)}</span></td>
      <td><span class="pill ${scoreClass(r.seo)}">${fmtScore(r.seo)}</span></td>
    </tr>`
      )
      .join("")}
  </table>
  <p><b>Escala:</b> 90–100 bueno · 50–89 mejorable · 0–49 deficiente.</p>
  <div class="callout info">
    <b>Veredicto:</b> el frontend rinde <b>bien en escritorio (${fmtScore(base.perf)}/100)</b>, que es el contexto real
    de uso del sistema (personal de la clínica en PC). En <b>móvil cae a ${fmtScore((reports.find((r) => r.device === "Móvil") || {}).perf)}/100</b>,
    consecuencia directa del peso del bundle JavaScript (sección 3).
  </div>

  <h2>2. Métricas Core Web Vitals</h2>
  <table>
    <tr><th>Página</th><th>Dispositivo</th><th class="num">FCP</th><th class="num">LCP</th><th class="num">TBT</th><th class="num">CLS</th><th class="num">Speed Index</th><th class="num">TTI</th></tr>
    ${reports
      .map(
        (r) => `<tr><td>${esc(r.label)}</td><td>${esc(r.device)}</td>
      <td class="num">${esc(r.fcp)}</td><td class="num">${esc(r.lcp)}</td><td class="num">${esc(r.tbt)}</td>
      <td class="num">${esc(r.cls)}</td><td class="num">${esc(r.si)}</td><td class="num">${esc(r.tti)}</td></tr>`
      )
      .join("")}
  </table>
  <ul>
    <li><b>LCP</b> — elemento principal renderizado. Objetivo: &lt; 2.5 s.</li>
    <li><b>TBT</b> — tiempo con el hilo principal bloqueado. Objetivo: &lt; 200 ms.</li>
    <li><b>CLS</b> — estabilidad visual. Objetivo: &lt; 0.1. <b>Resultado: 0 en todas las páginas</b> (sin saltos de maquetado).</li>
  </ul>

  <h2>3. Análisis del bundle de producción</h2>
  <table>
    <tr><th>Archivo</th><th class="num">Tamaño</th><th class="num">Gzip</th><th>Observación</th></tr>
    ${BUNDLE.map(
      (b) => `<tr><td><code>${esc(b.file)}</code></td><td class="num">${b.raw} KB</td><td class="num">${b.gzip !== null ? b.gzip + " KB" : "—"}</td><td>${esc(b.note)}</td></tr>`
    ).join("")}
  </table>
  <p><b>Peso total transferido en la página de login:</b> ${esc(base.weight)}</p>
  <div class="callout bad">
    <b>Hallazgo principal:</b> todo el JavaScript se empaqueta en un <b>único chunk de 3,287 KB
    (1,008 KB comprimido)</b>. El propio Vite advierte <i>"Some chunks are larger than 500 kB after
    minification"</i>. Un usuario que solo abre el login descarga y parsea <b>toda</b> la aplicación:
    dashboard, agenda, historias clínicas, inventario y contabilidad incluidos.
  </div>

  <h2>4. Oportunidades de mejora detectadas por Lighthouse</h2>
  <table>
    <tr><th>Oportunidad</th><th>Ahorro estimado</th></tr>
    ${opportunities.map((o) => `<tr><td>${esc(o.title)}</td><td>${esc(o.saving)}</td></tr>`).join("")}
  </table>
  <div class="callout info">
    <b>Recomendación prioritaria:</b> implementar <b>code-splitting por ruta</b> con
    <code>React.lazy()</code> + <code>Suspense</code> en <code>AppRouter.tsx</code>, o configurar
    <code>build.rollupOptions.output.manualChunks</code> en <code>vite.config.ts</code>.
    Es la acción de mayor impacto sobre el primer acceso.
  </div>

  <h2>5. Auditorías no superadas</h2>
  <h3>Accesibilidad</h3>
  <ul>${failed.accessibility.length ? failed.accessibility.map((t) => `<li>${esc(t)}</li>`).join("") : "<li>Ninguna.</li>"}</ul>
  <p>En concreto, los <code>&lt;label&gt;</code> de <b>email</b> y <b>contraseña</b> del formulario de login
  no alcanzan el ratio de contraste mínimo (WCAG AA). Ajuste de bajo esfuerzo que afecta la legibilidad
  para el personal de la clínica.</p>

  <h3>SEO</h3>
  <ul>${failed.seo.length ? failed.seo.map((t) => `<li>${esc(t)}</li>`).join("") : "<li>Ninguna.</li>"}</ul>
  <p>Impacto <b>bajo</b>: es un sistema administrativo interno, no un sitio público que deba posicionar en buscadores.</p>

  <h3>Buenas prácticas</h3>
  <ul>${failed["best-practices"].length ? failed["best-practices"].map((t) => `<li>${esc(t)}</li>`).join("") : "<li>Ninguna.</li>"}</ul>
  <div class="callout warn">
    <b>Aclaración sobre los errores de consola:</b> el error registrado es un bloqueo de CORS al llamar
    <code>senses-backend-n8x5.onrender.com/auth/refresh-token</code> desde <code>localhost:4173</code>.
    Es un <b>artefacto del entorno de prueba</b>, no un defecto del producto: el build de producción apunta
    por diseño al backend remoto (<code>import.meta.env.MODE === 'production'</code> en <code>src/api/api.ts</code>),
    y <code>localhost:4173</code> no está en la whitelist de CORS del backend. <b>No debe reportarse como bug.</b>
  </div>

  <h2>6. Limitaciones del alcance</h2>
  <ul>
    <li><b>Rutas protegidas no auditadas.</b> Como el token vive solo en memoria (sin <code>persist</code>),
    Lighthouse no alcanza dashboard, pacientes, agenda, historias clínicas ni egresos. Para medirlas se
    requiere un flujo con Puppeteer que haga login real y dispare Lighthouse sobre la sesión activa
    (<i>user flows</i>). Es la ampliación natural de esta suite.</li>
    <li><b>Las páginas medidas son ligeras por naturaleza</b> (formularios sin consumo de datos). Los puntajes
    reflejan sobre todo el <b>costo de arranque del bundle</b>, no el rendimiento de pantallas con tablas y consultas.</li>
    <li>Medición local, sin latencia de red real ni CDN; en producción los tiempos de descarga del bundle
    serán <b>mayores</b> que los aquí registrados.</li>
  </ul>

  <h2>7. Defecto encontrado durante la preparación (fuera de Lighthouse)</h2>
  <div class="callout bad">
    <b>El build oficial de producción falla.</b> Ejecutar <code>npm run build</code> aborta con:
    <pre>src/features/accounting/pages/AdminExpensesPage.tsx(4,10): error TS1484:
'DateRange' is a type and must be imported using a type-only import
when 'verbatimModuleSyntax' is enabled.</pre>
  </div>
  <ul>
    <li><b>Causa:</b> <code>import { DateRange } from "react-day-picker"</code> debe ser
      <code>import type { DateRange } from "react-day-picker"</code>, porque <code>tsconfig.app.json</code>
      define <code>verbatimModuleSyntax: true</code>.</li>
    <li><b>Impacto:</b> con el código actual <b>no es posible generar el build de producción</b> con el script
      oficial (<code>tsc -b &amp;&amp; vite build</code>). Rollup emite además la advertencia
      <i>"DateRange is not exported by react-day-picker"</i>.</li>
    <li><b>Origen:</b> archivo de la feature de egresos (HU-0008) incorporado manualmente.</li>
    <li><b>Solución:</b> cambiar esa línea a <code>import type</code>. No se modificó el código fuente en esta
      ejecución; para poder medir se generó el bundle con <code>npx vite build</code> (esbuild elimina los tipos
      sin verificarlos).</li>
  </ul>

  <h2>8. Cómo reproducir</h2>
  <pre># 1. Generar el bundle de producción
cd frontend/frontend_project_centropsicologico_pisw2025-main
npx vite build            # usar 'npm run build' una vez corregido el error TS1484
npx vite preview --port 4173

# 2. En otra terminal, ejecutar las auditorías
cd Testing/performance
node lighthouse/run-lighthouse.js

# 3. Generar este informe (Markdown + HTML)
node generate-frontend-report.js</pre>
  <p>Los informes visuales nativos de Lighthouse (uno por página) quedan en
  <code>Testing/performance/results/lighthouse/*.report.html</code>.</p>

  <footer>Generado automáticamente a partir de Testing/performance/results/lighthouse/ — Senses Psicólogos, equipo de QA.</footer>
</div>
</body>
</html>
`;

fs.writeFileSync(HTML_OUT, html, "utf8");
console.log(`Informe HTML generado: ${HTML_OUT}`);
