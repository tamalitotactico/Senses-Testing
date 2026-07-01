# Catálogo de Pruebas — HU-0005

**Historia de Usuario:** HU-0005 — Panel visual interactivo para agendamiento de pacientes (simple y múltiple)
**Actores:** ACT-0001, ACT-0003
**Versión:** 01.00 · **Fecha:** 10/06/2026

**Técnicas utilizadas:**
- **ECP** — Equivalencia de Clases de Partición
- **VL** — Valores Límite
- **TD** — Tabla de Decisión

**Leyenda Estado:** ✅ Aprobado · ⚠️ Pendiente · 🔴 No aplica (feature no construida)

---

## Módulo: Formulario de Cita — Frontend

| ID CP | Título | Técnicas | Pasos | Entrada | Resultado Esperado | Resultado Actual | Estado | Prioridad |
|---|---|---|---|---|---|---|---|---|
| TCN-PE-CIT-ADM-001 | DNI psicólogo — valor numérico válido | ECP | 1. Abrir formulario de nueva cita. 2. Ingresar valor en el campo de búsqueda de psicólogo. 3. Verificar que el campo lo acepta. | `"00000003"` (8 dígitos numéricos) | El campo acepta el valor sin mostrar error | No ejecutado | ⚠️ Pendiente | Media |
| TCN-PE-CIT-ADM-002 | DNI psicólogo — caracteres no numéricos | ECP | 1. Abrir formulario. 2. Ingresar texto no numérico en el buscador de psicólogo. 3. Verificar que el campo lo rechaza o filtra. | `"abc"`, `"@%"` | El campo no admite la entrada o muestra mensaje de error | No ejecutado | ⚠️ Pendiente | Media |
| TCN-PE-CIT-ADM-003 | DNI paciente — valor numérico válido | ECP | 1. Abrir formulario. 2. Ingresar DNI numérico en el buscador de paciente. 3. Verificar que el campo lo acepta. | `"70123456"` | El campo acepta el valor sin error | No ejecutado | ⚠️ Pendiente | Media |
| TCN-PE-CIT-ADM-004 | Selección de paciente — requerida | ECP | 1. Renderizar formulario en modo `create`. 2. No seleccionar paciente. 3. Intentar enviar. | Sin selección (`""`) | El formulario muestra error "Paciente requerido" | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-005 | Selección de psicólogo — requerida | ECP | 1. Renderizar formulario. 2. No seleccionar psicólogo. 3. Intentar enviar. | Sin selección (`""`) | El formulario muestra error "Psicólogo requerido" | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-006 | Fecha de cita — no anterior a hoy | ECP, VL | 1. Fijar fecha del sistema en 2026-06-22. 2. Ingresar fecha del día anterior en el campo fecha. 3. Validar con el esquema Zod. | `"2026-06-21"` | Error de validación: fecha no puede ser pasada | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-007 | Fecha de cita — igual a hoy es válida | VL | 1. Fijar fecha del sistema en 2026-06-22. 2. Ingresar la fecha de hoy. 3. Validar con el esquema Zod. | `"2026-06-22"` | Validación exitosa, sin errores | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-008 | Hora de inicio — campo requerido | ECP | 1. Renderizar formulario. 2. Dejar hora de inicio vacía. 3. Validar. | `""` | Error de validación: hora de inicio requerida | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-009 | Hora de fin — debe ser posterior a la de inicio | ECP, VL | 1. Establecer hora de inicio `09:00`. 2. Ingresar hora de fin `08:30` (anterior). 3. Validar. | Inicio: `"09:00"`, Fin: `"08:30"` | Error: hora de fin debe ser posterior a la de inicio | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-010 | Consultorio — asignación automática según horario | ECP | 1. Seleccionar psicólogo. 2. Elegir horario fuera del workSchedule del psicólogo. 3. Verificar campo consultorio. | Horario sin coincidencia en workSchedule | officeId queda vacío (sin asignación automática) | No ejecutado | ⚠️ Pendiente | Media |
| TCN-PE-CIT-ADM-011 | Motivo — requerido en front (≥ 1 carácter) | ECP | 1. Dejar campo motivo vacío. 2. Validar. | `""` | Error: motivo es requerido | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-012 | Tipo de cita — no puede quedar vacío | ECP | 1. Dejar campo `type` vacío. 2. Validar. | `""` | Error: tipo de cita requerido | Igual al esperado | ✅ Aprobado | Media |

---

## Módulo: Endpoint de Citas — Backend (Validación de Schema)

| ID CP | Título | Técnicas | Pasos | Entrada | Resultado Esperado | Resultado Actual | Estado | Prioridad |
|---|---|---|---|---|---|---|---|---|
| TCN-PE-CIT-ADM-013 | startDate/endDate — formato ISO 8601 válido | ECP | 1. Construir body con fechas en ISO 8601. 2. Validar con `createAppointmentSchema`. | `startDate: "2030-01-01T09:00:00.000Z"` | `safeParse().success === true` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-014 | startDate — formato no ISO rechazado | ECP | 1. Construir body con fecha en formato `DD/MM/YYYY`. 2. Validar. | `startDate: "22/06/2026"` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-015 | endDate — solo hora sin fecha rechazado | ECP | 1. Enviar solo hora como endDate. 2. Validar. | `endDate: "14:00"` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-016 | officeId — debe ser UUID v4 | ECP | 1. Enviar officeId como texto corto. 2. Validar. | `officeId: "123"` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-017 | psychologistId — debe ser UUID v4 | ECP | 1. Enviar psychologistId como texto. 2. Validar. | `psychologistId: "abc"` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-018 | patientId — debe ser UUID v4 | ECP | 1. Enviar patientId como texto. 2. Validar. | `patientId: "not-a-uuid"` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-019 | status — default PENDING cuando se omite | ECP | 1. Construir body sin campo `status`. 2. Validar. | Body sin `status` | `result.data.body.status === "PENDING"` | Igual al esperado | ✅ Aprobado | Media |
| TCN-PE-CIT-ADM-020 | type — default PARTICULAR cuando se omite | ECP | 1. Construir body sin campo `type`. 2. Validar. | Body sin `type` | `result.data.body.type === "PARTICULAR"` | Igual al esperado | ✅ Aprobado | Media |
| TCN-PE-CIT-ADM-021 | type — valor SOCIAL válido | ECP | 1. Enviar `type: "SOCIAL"`. 2. Validar. | `type: "SOCIAL"` | `safeParse().success === true` | Igual al esperado | ✅ Aprobado | Media |
| TCN-PE-CIT-ADM-022 | type — valor fuera del enum rechazado | ECP | 1. Enviar `type: "URGENTE"`. 2. Validar. | `type: "URGENTE"` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-023 | status — valor fuera del enum rechazado | ECP | 1. Enviar `status: "ACTIVO"`. 2. Validar. | `status: "ACTIVO"` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-024 | reason — vacío rechazado en backend | ECP | 1. Enviar `reason: ""`. 2. Validar. | `reason: ""` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-025 | Motivo — requerido en back (min 1) | ECP | 1. Construir body con reason vacío. 2. Parsear con `createAppointmentSchema`. | `reason: ""` | Error de validación, `success === false` | Igual al esperado | ✅ Aprobado | Alta |

---

## Módulo: Servicio de Citas — Backend (Lógica de Negocio)

| ID CP | Título | Técnicas | Pasos | Entrada | Resultado Esperado | Resultado Actual | Estado | Prioridad |
|---|---|---|---|---|---|---|---|---|
| TCN-PE-CIT-ADM-026 | Camino feliz — cita creada exitosamente | ECP, TD | 1. Mockear paciente activo, psicólogo PSYCHOLOGIST, sin cruces. 2. Llamar `createAppointmentService`. | Datos válidos, sin conflictos en BD | Cita creada, retorna objeto con `id` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-027 | Cruce de horario — Psicólogo ocupado → 409 | ECP, TD | 1. Mockear cita existente del psicólogo en el mismo rango. 2. Intentar crear nueva cita. | Rango solapado con cita activa del psicólogo | HTTP 409 — `"El psicólogo ya tiene una cita"` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-028 | Cruce de horario — Oficina reservada → 409 | ECP, TD | 1. Mockear cita de otro psicólogo en la misma oficina y rango. 2. Crear cita. | Oficina ocupada en el rango | HTTP 409 — conflicto de oficina | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-029 | Cruce con permiso (employeeLeave) → 409 | ECP, TD | 1. Mockear permiso activo del psicólogo que cubre el rango. 2. Crear cita. | Psicólogo en permiso en ese rango | HTTP 409 — `"El psicólogo está de permiso"` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-030 | Paciente inactivo o inexistente → 404 | ECP | 1. Mockear `patient.findUnique` retornando `null` o `isActive: false`. 2. Crear cita. | patientId de paciente inactivo | HTTP 404 — paciente no encontrado / inactivo | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-031 | Psicólogo sin rol PSYCHOLOGIST → 400 | ECP | 1. Mockear usuario con rol ADMIN. 2. Crear cita. | userId de un administrador | HTTP 400 — usuario no tiene rol psicólogo | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-032 | Editar cita en estado CANCELED → 400 | ECP | 1. Mockear cita con status `CANCELED`. 2. Llamar `updateAppointmentService`. | `status: "CANCELED"` en la cita existente | HTTP 400 — no se puede editar cita cancelada | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-033 | Reprogramación — update sin recrear la cita (CA2) | ECP | 1. Mockear cita PENDING existente. 2. Llamar `updateAppointmentService` con nueva fecha. 3. Verificar que no se llama `create`. | Nueva `startDate`/`endDate` sobre cita existente | Cita actualizada, `appointment.create` no llamado | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-034 | Mapeo de eventos para la matriz del calendario | ECP | 1. Mockear lista de citas. 2. Llamar `getAppointmentsByFilterService`. 3. Verificar estructura del resultado. | Lista de citas con relaciones `office`, `user`, `patient` | Array de eventos con `title`, `startDate`, `officeName`, `patientName` | Igual al esperado | ✅ Aprobado | Alta |

---

## Módulo: Panel Visual (Matriz/Calendario) — Frontend

| ID CP | Título | Técnicas | Pasos | Entrada | Resultado Esperado | Resultado Actual | Estado | Prioridad |
|---|---|---|---|---|---|---|---|---|
| TCN-PE-CIT-ADM-035 | Evento en vista psicólogo — muestra consultorio y paciente | ECP | 1. Renderizar `PsychologistEvent` con `type="psychologist"`. 2. Verificar elementos visibles. | `resource: { officeName: "Consultorio 1", patientName: "Juan Pérez" }` | Se muestran `officeName` y `patientName` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-036 | Evento en vista oficina — muestra psicólogo y paciente | ECP | 1. Renderizar `PsychologistEvent` con `type="office"`. 2. Verificar elementos visibles. | `resource: { psychologistName: "Dra. Gómez", patientName: "Juan Pérez" }` | Se muestran `psychologistName` y `patientName` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-037 | Calendario renderiza barra en español | ECP | 1. Renderizar el componente de calendario usando el hook `useBigCalendar`. 2. Verificar textos de navegación. | Locale ES, sin eventos | Botones "Hoy", "Mes", "Semana", "Día" visibles en español | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-CIT-ADM-038 | Calendario pinta citas como eventos | ECP | 1. Renderizar calendario con lista de eventos. 2. Verificar que los títulos de cita aparecen. | Array con evento `{ title: "Consulta" }` | Evento "Consulta" visible en la matriz | Igual al esperado | ✅ Aprobado | Alta |

---

## Resumen de Cobertura

| Criterio de Aceptación | Estado | Notas |
|---|---|---|
| **CA1** — Agendamiento múltiple en bloque | 🔴 No aplica | Feature no construida; no hay casos testeables |
| **CA2** — Reprogramación drag & drop | ⚠️ Parcial | Lógica `update` testeada (TCN-033); UI drag & drop no construida |
| **CA3** — Prevención de cruces en tiempo real | ⚠️ Parcial | Detección + 409 testeados (TCN-027/028/029); alerta al segundo usuario no cableada |

| | Cantidad |
|---|---|
| Total casos | 38 |
| ✅ Aprobados | 33 |
| ⚠️ Pendientes (sin automatizar) | 3 (TCN-001, 002, 010) |
| 🔴 No aplica | 2 (CA1 completo, CA2 drag & drop) |
| Tests automatizados totales | 67 (35 backend + 32 frontend) |
