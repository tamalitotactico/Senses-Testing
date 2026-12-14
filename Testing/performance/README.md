# Pruebas de rendimiento — Senses

Suite de pruebas de rendimiento standalone, dentro de `Testing/performance/` (fuera de `Front/` y `Back/`) para
que no se pierda al reemplazar esas carpetas. Cubre **dos frentes**:

| Frente | Herramienta | Qué mide | Informe |
|---|---|---|---|
| **Backend** (API REST) | k6 | Tiempos de respuesta, throughput, tasa de error bajo carga concurrente | `Informe_Pruebas_Rendimiento.*` |
| **Frontend** (React/Vite) | Lighthouse | Carga de página, Core Web Vitals, accesibilidad, buenas prácticas, SEO | `Informe_Rendimiento_Frontend.*` |

> Son pruebas de naturaleza distinta: k6 mide la **API bajo carga**; Lighthouse mide
> la **experiencia de carga en el navegador**. No se sustituyen entre sí.

---

# Parte A — Backend (k6)

## Requisitos

- **k6** instalado (`winget install k6` en Windows, o ver https://k6.io/docs/get-started/installation/).
- **Node.js** (ya lo tienes, es el mismo runtime del proyecto).
- **Docker Desktop** corriendo (para levantar PostgreSQL vía `Back/docker-compose.yml` (o simplemente `npm run stack` desde `Testing/`)).
- Backend con dependencias instaladas (`npm run sync`).

## 1. Levantar el backend con datos sembrados

```powershell
cd Back
docker compose up -d              # levanta PostgreSQL en :5432
npx prisma migrate deploy         # aplica el esquema
npx prisma generate
npm run seed-regions              # regiones/provincias/distritos
npm run seed-database             # usuarios, pacientes, citas, consultorios...
npm run seed-patient-intake       # catálogo de admisión (HU-03)
npx tsx server.ts                 # arranca el servidor en :5000
```

> Si ya tienes el backend corriendo con datos, puedes saltarte este paso.

## 2. Ejecutar la prueba de carga

```powershell
cd Testing/performance
k6 run k6/api-performance.js
```

Variables de entorno opcionales:

| Variable | Default | Uso |
|---|---|---|
| `BASE_URL` | `http://localhost:5000` | URL base del backend |
| `LOGIN_EMAIL` | `admission@gmail.com` | Usuario sembrado para login |
| `LOGIN_PASSWORD` | `sensespass` | Password sembrado |

Ejemplo apuntando a otro ambiente:
```powershell
k6 run -e BASE_URL=http://localhost:5001 k6/api-performance.js
```

La corrida guarda el resumen crudo en `Testing/performance/results/summary.json`.

## 3. Generar el informe (Markdown + HTML)

```powershell
node generate-report.js
```

Esto produce, en `docs/informes/`:
- `Informe_Pruebas_Rendimiento.md` — versión Markdown (mismo estilo que los catálogos/planes de prueba).
- `Informe_Pruebas_Rendimiento.html` — versión con estilo de reporte (tarjetas KPI, barras comparativas de p95, tablas), lista para imprimir.

Ambas incluyen: resumen ejecutivo, tiempos globales, umbrales (thresholds)
cumplidos/incumplidos, desglose por endpoint (login, pacientes, citas,
dashboard, consultorios, sedes) y recomendaciones.

## 4. (Opcional) Exportar el informe a PDF

k6 no genera PDF nativamente; el HTML del paso anterior está pensado para
convertirse a PDF con el motor de impresión del navegador — sin instalar nada
adicional:

```powershell
# Con Microsoft Edge (viene instalado en Windows)
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" `
  --headless --disable-gpu --print-to-pdf="Informe_Pruebas_Rendimiento.pdf" `
  --print-to-pdf-no-header "file:///C:\ruta\al\repo\Informe_Pruebas_Rendimiento.html"
```

O manualmente: abrir `Informe_Pruebas_Rendimiento.html` en el navegador →
`Ctrl+P` → destino "Guardar como PDF".

## Qué se prueba

| Escenario | Qué mide |
|---|---|
| `login_load` | Rendimiento de `POST /auth/login` bajo 5 usuarios concurrentes constantes (20s) |
| `api_browsing` | Sesión típica de Admisión (búsqueda de pacientes, listado, citas, dashboard, consultorios, sedes) con rampa de 0→15→0 usuarios concurrentes (60s) |

## Notas

- Los datos de prueba son los sembrados por `seed-database.ts` (volumen pequeño,
  de demostración). Los resultados **no son representativos de producción** sin
  repetir la prueba con un volumen de datos realista.
- No se prueban endpoints de escritura (crear paciente/cita) de forma sostenida,
  para no contaminar la base sembrada — ver sección "Hallazgos y recomendaciones"
  del informe generado.

---

# Parte B — Frontend (Lighthouse)

## Requisitos

- **Node.js** (Lighthouse se ejecuta vía `npx`, no requiere instalación previa).
- Un navegador **Chromium**: Chrome o Microsoft Edge. El runner detecta Edge
  automáticamente; puedes forzar otro con la variable `CHROME_PATH`.
- Dependencias del frontend instaladas (`npm run sync`).

## 1. Generar y servir el bundle de producción

```powershell
cd Front/frontend_project_centropsicologico_pisw2025-main
npx vite build              # ver nota sobre 'npm run build' más abajo
npx vite preview --port 4173
```

> ⚠️ **`npm run build` falla actualmente** con `error TS1484` en
> `src/features/accounting/pages/AdminExpensesPage.tsx:4` (`DateRange` debe
> importarse con `import type`). Mientras no se corrija, usa `npx vite build`,
> que compila con esbuild sin verificar tipos. Detalle en la sección 7 del
> informe de frontend.

## 2. Ejecutar las auditorías

```powershell
cd Testing/performance
node lighthouse/run-lighthouse.js                  # usa http://localhost:4173
node lighthouse/run-lighthouse.js http://localhost:5173   # otra base URL
```

Genera, por cada página auditada, un JSON (datos) y un HTML (informe visual
nativo de Lighthouse) en `results/lighthouse/`.

## 3. Generar el informe consolidado

```powershell
node generate-frontend-report.js     # produce el .md y el .html en docs/informes/
```

Para el PDF, mismo procedimiento que en la Parte A (Edge headless o `Ctrl+P`).

## Qué se audita

| Página | Dispositivo |
|---|---|
| `/auth` (Login) | Escritorio y Móvil |
| `/auth/request-password-reset` | Escritorio |
| `/access-denied` | Escritorio |

## Limitación importante: solo rutas públicas

El store de autenticación (`src/store/auth/auth.store.ts`) es **solo en memoria**:
no usa `persist` ni localStorage, y el token se restaura mediante la cookie de
refresh. Lighthouse arranca un navegador limpio, sin sesión, por lo que las rutas
protegidas (dashboard, pacientes, agenda, historias clínicas, egresos)
**no pueden auditarse** con este runner.

Para medirlas haría falta un flujo con **Puppeteer + Lighthouse user flows**: hacer
login programáticamente y luego disparar la auditoría sobre la sesión activa. Es la
ampliación natural de esta suite.
