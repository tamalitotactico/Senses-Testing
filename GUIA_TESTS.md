# Guía para ejecutar los tests — Proyecto Senses (HU-0005 y HU-0006)

Esta guía explica cómo ejecutar las pruebas automatizadas del proyecto, tanto del
**frontend** como del **backend**, desde cero. Está pensada para que cualquier
persona del equipo pueda correrlas sin conocer el historial de configuración.

> **Framework de testing:** [Vitest](https://vitest.dev/) (en frontend y backend).

---

## 1. Requisitos previos

| Requisito | Versión usada | Cómo verificar |
|---|---|---|
| Node.js | v24.x (mín. v18) | `node --version` |
| npm | v11.x | `npm --version` |

Si `node` o `npm` **no se reconocen** en tu terminal, ve a la sección
[Solución de problemas](#5-solución-de-problemas).

---

## 2. Estructura: dos proyectos, dos suites de tests

El repositorio contiene dos proyectos independientes, **cada uno con sus propios tests**:

```
Senses-Frontend/
├── frontend_project_centropsicologico_pisw2025-main/   ← tests de frontend
└── Senses-BackEnd/                                      ← tests de backend
```

Debes entrar a la carpeta correspondiente antes de correr los tests.

---

## 3. Cómo ejecutar los tests

### 3.1 Frontend

```powershell
# 1. Entrar a la carpeta del frontend
cd frontend_project_centropsicologico_pisw2025-main

# 2. Instalar dependencias (solo la primera vez)
npm install

# 3. Ejecutar los tests
npm test
```

### 3.2 Backend

```powershell
# 1. Entrar a la carpeta del backend
cd Senses-BackEnd

# 2. Instalar dependencias (solo la primera vez)
npm install

# 3. Generar el cliente de Prisma (solo la primera vez) -- OBLIGATORIO
#    Sin esto los tests fallan con "Cannot read properties of undefined (reading 'PSYCHOLOGIST')".
#    No requiere conexión a base de datos.
npx prisma generate

# 4. Ejecutar los tests
npm test
```

---

## 4. Catálogo de comandos

Ejecutar siempre **dentro de la carpeta del proyecto** (frontend o backend).
Importante: usar `npm run ...` o `npx ...`, **nunca** `vitest` a secas
(no está instalado de forma global, vive dentro de `node_modules`).

| Objetivo | Comando |
|---|---|
| Correr todos los tests una vez | `npm test` |
| Ver el nombre de **cada** test al ejecutar | `npm run test:verbose` |
| Modo watch (re-ejecuta al guardar cambios; salir con `q`) | `npm run test:watch` |
| Reporte de cobertura (genera carpeta `coverage/`) | `npm run test:coverage` |
| Ejecutar solo un archivo | `npx vitest run AppointmentForm` |
| Ejecutar solo los tests cuyo nombre contiene un texto | `npx vitest run -t "409"` |
| Ejecutar solo los tests de HU-0005 | `npx vitest run -t "HU-0005"` |
| Ejecutar solo los tests de HU-0006 | `npx vitest run -t "HU-0006"` |

### ¿Por qué `vitest run` solo no funciona?

```
vitest run                 ❌  "vitest no se reconoce..." (no es comando global)
npm test                   ✅  npm lo busca en node_modules/.bin
npm run test:verbose       ✅  igual, vía npm
npx vitest run             ✅  npx también lo encuentra en node_modules
```

---

## 5. Solución de problemas

### Error: `npm : El término 'npm' no se reconoce...`
Tu sesión de terminal arrancó con un PATH desactualizado.
- **Solución:** cierra y vuelve a abrir la terminal (o el IDE).
- **Alternativa:** usa `npm.cmd` en lugar de `npm`.

### Error: `npm.ps1 ... la ejecución de scripts está deshabilitada en este sistema`
La política de seguridad de PowerShell bloquea los scripts. Ejecuta **una sola vez**:
```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```
> `RemoteSigned` es seguro: solo exige firma a scripts descargados de internet, no a los locales. Es la configuración estándar de desarrollo en Windows.

### Error (backend): `Cannot read properties of undefined (reading 'PSYCHOLOGIST')`
No se generó el cliente de Prisma. Ejecuta dentro de `Senses-BackEnd`:
```powershell
npx prisma generate
```

### Error: `vitest : El término 'vitest' no se reconoce...`
Estás llamando a `vitest` directamente. Usa `npm test`, `npm run test:verbose` o
`npx vitest run` (ver sección 4).

### Error: `Failed to load PostCSS config ... Unexpected token '﻿'`
Algún `package.json` quedó guardado con BOM (marca de orden de bytes). Vuelve a
generar los scripts con `restore-tests.ps1` (ver sección 5.1), que escribe sin BOM.

---

## 5.1 Restaurar los tests tras una actualización de código

> **Importante:** cuando se reemplaza la carpeta de un proyecto con código nuevo,
> los archivos de test (que no forman parte del repo original) **se borran**.
> Por eso se guardan en una carpeta externa que sobrevive: `tests-backup/`.

Estructura:
```
Senses-Frontend/
├── tests-backup/
│   ├── frontend/   ← configs + tests del frontend (espejo de su estructura)
│   └── backend/    ← configs + tests del backend
└── restore-tests.ps1   ← script que los repone
```

### Cuándo node_modules SÍ existe (solo se reemplazaron archivos de código)
```powershell
.\restore-tests.ps1
```
Copia los tests a su lugar e inyecta los scripts de test en cada `package.json`.

### Cuándo node_modules NO existe (proyecto recién clonado/reemplazado por completo)
```powershell
.\restore-tests.ps1 -Install
```
Hace lo anterior y además reinstala Vitest + librerías de testing y ejecuta
`npx prisma generate` en el backend.

Después, ejecuta los tests normalmente (sección 3).

---

## 6. Qué se está probando

### HU-0005 — Panel visual interactivo para agendamiento de pacientes

**Catálogo completo:** `Catalogo_Pruebas_HU-0005.md`

#### Frontend
| Archivo | Qué valida |
|---|---|
| `src/shared/interfaces/forms/AppointmentFormSchema.test.ts` | Validación del formulario de cita (campos requeridos, fecha, horas) |
| `src/features/appointments/components/AppointmentBaseForm.test.tsx` | Render del formulario por modo y mensajes de error en pantalla |
| `src/features/schedules/components/PsychologistEvent.test.tsx` | Render del evento dentro de la matriz/calendario |
| `src/features/schedules/hooks/useBigCalendar.test.tsx` | Render del calendario (matriz interactiva) |

#### Backend
| Archivo | Qué valida |
|---|---|
| `src/features/appointment/schema.test.ts` | Validación del endpoint de creación (UUID, fechas ISO, enums) |
| `src/features/appointment/service.test.ts` | Prevención de cruces de horario (CA3), reprogramación (CA2) y datos de la matriz |

#### Cobertura de CA por HU-0005
- **CA1** (agendamiento múltiple): 🔴 No construido
- **CA2** (drag & drop): 🔴 No construido (lógica `update` sí, UI D&D no)
- **CA3** (prevención de cruces): ✅ Detección testeada · 🔴 Alerta al segundo usuario no cableada

---

### HU-0006 — Gestión de actividades institucionales y notificaciones

**Catálogo completo:** `Catalogo_Pruebas_HU-0006.md`

#### Frontend
| Archivo | Qué valida |
|---|---|
| `src/shared/components/NotificationBell.test.tsx` | Campana de notificaciones: badge, panel, mark-as-read |
| `src/features/announcements/pages/AnnouncementManagementPage.test.tsx` | Página de gestión: tabs, formulario de aviso global, formulario de evento programado |

#### Backend
| Archivo | Qué valida |
|---|---|
| `src/features/reminders/schema.test.ts` | Validación del esquema de recordatorio (tipo enum, eventDate, recipientIds UUID) |
| `src/features/reminders/service.test.ts` | Creación con scheduling, paginación, filtros, cancelación de timers |
| `src/features/notifications/schema.test.ts` | Validación del esquema de notificación |
| `src/features/notifications/service.test.ts` | Emisión WebSocket a sala privada del usuario, fallo silencioso, mark-as-read |

#### Cobertura de CA por HU-0006
- **CA1** (bloqueo en matriz): 🔴 No construido (recordatorios no bloquean la vista del calendario)
- **CA2** (notificación visual al psicólogo): ✅ Construido y testeado
- **CA3** (caducidad automática): ⚠️ Parcial (cancelación manual ✅; expiración por fecha 🔴)

---

## 7. Resumen rápido (TL;DR)

```powershell
# Frontend (HU-0005 + HU-0006)
cd frontend_project_centropsicologico_pisw2025-main
npm install
npm test

# Backend (HU-0005 + HU-0006)
cd Senses-BackEnd
npm install
npx prisma generate   # solo la primera vez
npm test
```

**Totales:** 67 tests HU-0005 + 34 tests HU-0006 = **101 tests** en total.
