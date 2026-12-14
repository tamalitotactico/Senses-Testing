# Senses — Suite de pruebas

Pruebas unitarias, E2E (Playwright) y de rendimiento del sistema Senses.

```
Senses-Testing/
├── Front/      ← clon de GonzaloRail/Senses-Frontend   (NO editar, se actualiza con sync)
├── Back/       ← clon de dpacoria21/Senses-BackEnd     (NO editar, se actualiza con sync)
└── Testing/    ← TODO lo nuestro: pruebas, documentos, scripts
```

`Front/` y `Back/` son copias de trabajo de los repos del equipo: git los
ignora en este repo y las pruebas nunca modifican sus archivos. Todas las
pruebas viven juntas en `Testing/` y apuntan al código de `Front/` y `Back/`.

| App | Repo | Rama en prueba |
|---|---|---|
| Frontend | [GonzaloRail/Senses-Frontend](https://github.com/GonzaloRail/Senses-Frontend) | `senses.config.json` → `frontend.branch` |
| Backend | [dpacoria21/Senses-BackEnd](https://github.com/dpacoria21/Senses-BackEnd) (privado) | `senses.config.json` → `backend.branch` |

## Estructura de Testing/

```
Testing/
├── unit/                       ← pruebas unitarias (Vitest)
│   ├── frontend/               ←   componentes y lógica del front (jsdom + Testing Library)
│   │   ├── HU-0005/  HU-0006/  HU-0008/  HU-0017/  HU-0018/  HU-0019/  HU-0025/
│   │   ├── setup.ts
│   │   └── vitest.config.ts
│   └── backend/                ←   servicios y schemas del back (Prisma mockeado)
│       ├── HU-0005/  HU-0006/  HU-0017/  HU-0018/  HU-0019/  HU-0025/
│       └── vitest.config.ts
├── e2e/                        ← Playwright: API, navegador y guardas de despliegue
│   ├── specs/
│   │   ├── HU-0017/ … HU-0025/   ← api*.spec.ts (HTTP) + flujos en navegador
│   │   ├── deploy/             ←   migraciones, tipos y build (antes del deploy)
│   │   ├── smoke/              ←   páginas públicas, login
│   │   └── tour/               ←   recorrido de todo el menú por rol
│   ├── fixtures/               ←   usuarios sembrados, helper de capturas
│   ├── support/                ←   API por rol, fábrica de datos, SQL, imágenes, Drive y Google Identity simulados
│   ├── auth.setup.ts           ←   inicia sesión por rol una vez
│   └── playwright.config.ts
├── support/                    ← lectura del código del frontend (opciones, funciones construidas)
├── performance/                ← rendimiento: k6 (API) + Lighthouse (front)
├── docs/
│   ├── catalogos/              ← catálogos de pruebas por HU
│   ├── planes/                 ← planes de pruebas
│   ├── informes/               ← informes (rendimiento, hallazgos de regresión)
│   └── guias/
├── scripts/
│   ├── sync.ps1                ← clona / actualiza Front y Back
│   ├── stack.ps1               ← PostgreSQL + migraciones + datos de prueba
│   ├── qa.mjs                  ← corrida completa previa al deploy (npm run qa)
│   └── update-catalogs.mjs     ← vuelca los resultados en docs/catalogos (npm run catalogos)
├── senses.config.json          ← repos, ramas y URLs (fuente de verdad)
├── package.json                ← comandos (npm run ...)
├── env/backend.env             ← copia del .env del backend      (ignorado por git)
└── reports/                    ← cobertura, reporte E2E, capturas (ignorado por git)
```

Convención: **una carpeta por HU** (`HU-XXXX/`) dentro de cada tipo de prueba,
con el mismo código que su catálogo en `docs/catalogos/`.

## Primer uso

Requisitos: Node 18+ (probado con 24), Git con acceso a ambos repos, Docker Desktop.
Todos los comandos se ejecutan **dentro de `Testing/`**.

```powershell
cd Testing
npm run sync                    # clona Front y Back, instala dependencias y herramientas de prueba
npx playwright install chromium
npm run stack                   # PostgreSQL + migraciones + datos de prueba
```

> `Testing/env/backend.env` debe existir (pedir el `.env` al líder de backend).
> `sync` lo copia a `Back/.env` si falta.

## Antes de cada deploy (un solo comando)

```powershell
npm run sync -- -Front main -Back dev   # la pareja candidata a deploy
npm run stack -- -Reset                 # base limpia con TODAS las migraciones de la rama
npm run qa                              # unitarias + API + E2E + guardas + catálogos
```

`npm run qa` devuelve código distinto de 0 si algo falló, así que sirve como compuerta de deploy. Al
terminar, `docs/catalogos/*.md` queda con la columna **Resultado Actual / Estado** de cada caso
y la línea "Última ejecución automatizada".

## Flujo diario

```powershell
npm run branches                # ramas remotas de ambos repos, de la más reciente a la más antigua
npm run sync                    # pull de las ramas configuradas
npm run sync -- -Front HU-019 -Back features/HU-019   # cambiar de rama (queda guardado)
npm run sync -- -Latest         # usar la rama con el commit más reciente de cada repo

npm test                        # todas las unitarias (front + back)
npm run test:front              # solo frontend
npm run test:back               # solo backend
npx vitest run HU-0008          # solo una HU
npm run test:coverage           # cobertura -> reports/coverage/

npm run stack                   # antes de E2E (si la base no está arriba)
npm run e2e                     # Playwright completo: api + chromium + deploy
npm run e2e:api                 # solo pruebas HTTP del backend (autorización, contratos, datos)
npm run e2e:ui-only             # solo navegador
npm run guard                   # solo guardas de despliegue (migraciones, tipos, build)
npm run e2e:ui                  # modo interactivo
npm run e2e:report              # reporte HTML (capturas, traces y videos de fallos)
npm run catalogos               # vuelca el último resultado en docs/catalogos/
npm run hallazgos               # reproduce los defectos de Admin y Admisión -> docs/defectos/
npm run hallazgos -- -g BUG-ADS-005   # un solo defecto
```

### Proyectos de Playwright

| Proyecto | Qué prueba | Archivos |
|---|---|---|
| `setup` | Inicia sesión una vez por rol (Gerente, Admisión, Psicólogo, Caja, RR. HH.) | `e2e/auth.setup.ts` |
| `api` | HTTP directo al backend real: autorización por rol, contratos, datos en BD | `e2e/specs/**/api*.spec.ts` |
| `chromium` | Flujos en navegador con capturas de evidencia | `e2e/specs/**/*.spec.ts` |
| `deploy` | Migraciones sobre base limpia, `npm run verify` del backend, `tsc -b` y build del frontend | `e2e/specs/deploy/` |
| `hallazgos` | Búsqueda de errores de Admin y Admisión: cada prueba reproduce un defecto del [catálogo de defectos](docs/defectos/Catalogo_Defectos_Admin_Admision.md) (`test.fail()`); guarda siempre video, trace y captura. `npm run hallazgos` actualiza el estado y copia la evidencia a `docs/defectos/evidencia/<ID>/` | `e2e/specs/hallazgos/` |

### Backend de pruebas (Google Drive simulado)

Playwright levanta el backend con `e2e/support/backend-preload.cjs` (vía `NODE_OPTIONS`), **sin
modificar `Back/`**:
- reemplaza `googleapis` por un Drive en memoria: las subidas no necesitan credenciales ni
  ensucian el Drive real, y los tests ven **qué se almacenó y con qué permisos**;
- agrega endpoints de inspección `/__test__/drive-mock/*` que solo existen en ese proceso.

Si ya tienes un backend corriendo a mano en :5000, las pruebas de fotos fallan con un mensaje
claro: detenlo y deja que Playwright lo levante.

### Datos de prueba

Las pruebas crean sus propios pacientes por la API real (DNI únicos) y preparan condiciones
con SQL directo cuando hace falta (`e2e/support/data.ts`, `e2e/support/db.ts`). Son
repetibles sobre una base con datos previos; `npm run stack -- -Reset` vuelve al estado inicial.

### Pruebas que se activan solas

Las HU con estado "Pendiente" (p. ej. la foto del paciente, HU-0019) tienen sus pruebas de
frontend escritas, pero figuran como **🔴 No construido** hasta que el código del frontend las
implemente (`support/frontSource.ts` lo detecta). No hace falta tocar nada para activarlas.

`sync` **no toca un clon con cambios locales**: avisa y lo deja como está.
Si hay que corregir algo de la app, se hace en el repo del equipo.

## Pruebas de regresión

1. `npm run sync` con la rama nueva.
2. `npm test` y `npm run e2e`.
3. Un test que antes pasaba y ahora falla es una **regresión o un cambio de
   comportamiento**: se analiza contra el catálogo de la HU y, si el cambio es
   intencional, se actualiza el test en `Testing/` (nunca el código de `Front/` o `Back/`).
4. `npm run stack -- -Reset` deja la base en un estado conocido (los seeds
   borran y recrean los datos).

## Capturas (Playwright)

- Cada test guarda automáticamente su captura final en el reporte HTML.
- `evidence(page, testInfo, "nombre")` (de `e2e/fixtures/evidence.ts`) guarda
  una captura de página completa en
  `reports/screenshots/<carpeta del spec>/<nombre>.png`, útil como evidencia
  para catálogos e informes.
- `e2e/specs/tour/menu-por-rol.spec.ts` recorre **todas** las opciones del menú
  de Gerente, Admisión y Psicólogo. Verifica que carguen (sin 404, acceso
  denegado, errores 5xx ni "Cargando…" eterno) y captura cada pantalla. Las
  opciones se descubren del menú, así se adapta a ramas nuevas.

## Cómo agregar pruebas

**Unitaria de frontend** → `unit/frontend/HU-XXXX/Componente.test.tsx`
```ts
import { MyExpensesPage } from "@/features/accounting/pages/MyExpensesPage"   // "@" = src de Front/
vi.mock("@/api/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }))
```

**Unitaria de backend** → `unit/backend/HU-XXXX/modulo.service.test.ts`
```ts
vi.mock("@back/lib/prisma", () => ({ default: db }))                          // "@back" = src de Back/
import { createAppointmentService } from "@back/features/appointment/service"
```

**E2E** → `e2e/specs/HU-XXXX/flujo.spec.ts`
```ts
import { test, expect } from "@playwright/test"
import { storageStateFor } from "../../fixtures/users"
import { evidence } from "../../fixtures/evidence"

test.use({ storageState: storageStateFor("admission") })   // sesión ya iniciada
test("registra un gasto", async ({ page }, testInfo) => {
  await page.goto("/my-expenses")
  // ...
  await evidence(page, testInfo, "gasto-registrado")
})
```

**API** → `e2e/specs/HU-XXXX/api-*.spec.ts`
```ts
import { apiAs } from "../../support/api"
import { createPatient } from "../../support/data"

test("TCN-PE-XXX-YYY-001 — el Psicólogo no ve pacientes ajenos", async () => {
  const other = await createPatient()                       // paciente real, DNI único
  const api = await apiAs("psychologist")                    // token con el rol seleccionado
  expect((await api.get(`/api/v1/patients/${other.id}`)).status()).toBe(403)
})
```

Pon siempre el **ID del catálogo** en el título de la prueba: así `npm run catalogos` sabe a
qué fila corresponde el resultado.

Usuarios sembrados (password `sensespass`): `admin@gmail.com` (Gerente),
`admission@gmail.com` (Admisión), `psychologist@gmail.com` (Psicólogo),
`cashier@gmail.com` (Caja y Registro), `hr@gmail.com` (Recursos Humanos),
`internal@gmail.com` (Interno, solo API).

## Cómo funciona por dentro

- `unit/frontend/node_modules` y `unit/backend/node_modules` son *junctions*
  hacia el `node_modules` de cada app (los crea `sync`), así los tests usan las
  mismas dependencias que la app.
- `react` / `react-dom` de `Testing/node_modules` son enlaces `file:` a la copia
  de `Front/`: una sola instancia de React (evita "Invalid hook call").
- `sync` solo reinstala (`npm ci`) si cambió el `package-lock.json` de la app,
  y regenera Prisma si cambió el schema.
- `stack` detecta cambios del `schema.prisma` **sin migración** (defecto de la
  rama), los reporta en rojo y sincroniza solo la base local con
  `prisma db push` para poder seguir probando.

## Solución de problemas

| Problema | Solución |
|---|---|
| `git fetch` falla / "Repository not found" (backend) | Hay varias cuentas de GitHub en el equipo. El sync usa `https://<githubUser>@github.com/...`; revisa `githubUser` en `senses.config.json` y ejecuta `git credential-manager github login`. |
| `npm.ps1 ... ejecución de scripts deshabilitada` | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| "Invalid hook call" en tests de frontend | `npm install` en `Testing/` (recrea los enlaces de react) y `npm run sync`. |
| `Cannot find module` en tests | `npm run sync` (recrea los junctions de `unit/*/node_modules`). |
| E2E: `login como ...` falla | `npm run stack -- -Reset` (base sin datos o con datos alterados). |
| Docker no responde | Abre Docker Desktop y reintenta `npm run stack`. |
