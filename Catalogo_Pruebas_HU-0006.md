# Catálogo de Pruebas — HU-0006

**Historia de Usuario:** HU-0006 — Gestión de actividades institucionales y notificaciones en el horario
**Actor:** ACT-0001
**Versión:** 01.00 · **Fecha:** 10/06/2026

**Técnicas utilizadas:**
- **ECP** — Equivalencia de Clases de Partición
- **VL** — Valores Límite
- **TD** — Tabla de Decisión

**Leyenda Estado:** ✅ Aprobado · ⚠️ Pendiente · 🔴 No aplica (feature no construida)

---

## Módulo: Recordatorios Institucionales — Backend (Schema)

| ID CP | Título | Técnicas | Pasos | Entrada | Resultado Esperado | Resultado Actual | Estado | Prioridad |
|---|---|---|---|---|---|---|---|---|
| TCN-PE-EVT-ADM-001 | Schema recordatorio — body completo válido | ECP | 1. Construir body con title, type, eventDate y recipientIds. 2. Validar con `createReminderSchema`. | `{ title: "Reunión", type: "MEETING", eventDate: "2030-01-15T10:00:00.000Z", recipientIds: ["uuid"] }` | `safeParse().success === true` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-002 | Schema recordatorio — description es opcional | ECP | 1. Construir body sin campo `description`. 2. Validar. | Body sin `description` | `safeParse().success === true` | Igual al esperado | ✅ Aprobado | Media |
| TCN-PE-EVT-ADM-003 | Schema recordatorio — título vacío rechazado | ECP | 1. Enviar `title: ""`. 2. Validar. | `title: ""` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-004 | Schema recordatorio — type fuera del enum rechazado | ECP | 1. Enviar `type: "BIRTHDAY"`. 2. Validar. | `type: "BIRTHDAY"` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-005 | Schema recordatorio — eventDate no parseable rechazado | ECP | 1. Enviar `eventDate: "no-es-fecha"`. 2. Validar. | `eventDate: "no-es-fecha"` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-006 | Schema recordatorio — recipientIds vacío rechazado | ECP, VL | 1. Enviar `recipientIds: []`. 2. Validar. | `recipientIds: []` | `safeParse().success === false` (mín. 1 destinatario) | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-007 | Schema recordatorio — recipientId no UUID rechazado | ECP | 1. Enviar `recipientIds: ["no-es-uuid"]`. 2. Validar. | `recipientIds: ["no-es-uuid"]` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-008 | Schema recordatorio — todos los tipos de enum válidos | ECP | 1. Probar `type` con TRAINING, ADMINISTRATIVE y OTHER. 2. Validar cada uno. | `type: "TRAINING"`, `"ADMINISTRATIVE"`, `"OTHER"` | `safeParse().success === true` en los tres casos | Igual al esperado | ✅ Aprobado | Media |

---

## Módulo: Recordatorios Institucionales — Backend (Servicio)

| ID CP | Título | Técnicas | Pasos | Entrada | Resultado Esperado | Resultado Actual | Estado | Prioridad |
|---|---|---|---|---|---|---|---|---|
| TCN-PE-EVT-ADM-009 | Crear recordatorio — persiste con destinatarios y programa notificaciones | ECP, TD | 1. Mockear `db.reminder.create`. 2. Llamar `createReminderService` con un recipientId. 3. Verificar llamadas. | `{ title, type: "MEETING", eventDate, recipientIds: [uuid] }`, createdById | `db.reminder.create` llamado con `recipients.create`, `scheduleReminderNotifications` llamado 1 vez | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-010 | Listar recordatorios — retorna paginado con metadatos | ECP | 1. Mockear `findMany` y `count`. 2. Llamar `getAllRemindersService({ page:1, take:10 })`. | `{ page: 1, take: 10 }` | `{ data: [...], meta: { total: 1, page: 1, take: 10, totalPages: 1 } }` | Igual al esperado | ✅ Aprobado | Media |
| TCN-PE-EVT-ADM-011 | Listar recordatorios — filtro por status aplicado en BD | ECP | 1. Llamar `getAllRemindersService({ status: "SCHEDULED" })`. 2. Verificar que `findMany` recibe `where: { status: "SCHEDULED" }`. | `{ status: "SCHEDULED" }` | `db.reminder.findMany` llamado con `where` que incluye `status: "SCHEDULED"` | Igual al esperado | ✅ Aprobado | Media |
| TCN-PE-EVT-ADM-012 | Cancelar recordatorio — timers cancelados, no reprogramados | ECP, TD | 1. Mockear `findUnique` con el recordatorio. 2. Actualizar a `status: "CANCELLED"`. 3. Verificar mocks. | `{ status: "CANCELLED" }` | `cancelReminderTimers` llamado, `scheduleReminderNotifications` **no** llamado | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-013 | Actualizar recordatorio inexistente → 404 | ECP | 1. Mockear `findUnique` retornando `null`. 2. Llamar `updateReminderService("no-existe", ...)`. | ID inexistente | Rechaza con `{ statusCode: 404 }` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-014 | Eliminar recordatorio — borra de BD y cancela timers | ECP | 1. Mockear `findUnique` y `delete`. 2. Llamar `deleteReminderService(id)`. | ID de recordatorio existente | `db.reminder.delete` llamado, `cancelReminderTimers` llamado, mensaje de éxito retornado | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-015 | Eliminar recordatorio inexistente → 404 sin borrar | ECP | 1. Mockear `findUnique` retornando `null`. 2. Llamar `deleteReminderService("no-existe")`. | ID inexistente | Rechaza con `{ statusCode: 404 }`, `db.reminder.delete` **no** llamado | Igual al esperado | ✅ Aprobado | Alta |

---

## Módulo: Notificaciones — Backend (Schema)

| ID CP | Título | Técnicas | Pasos | Entrada | Resultado Esperado | Resultado Actual | Estado | Prioridad |
|---|---|---|---|---|---|---|---|---|
| TCN-PE-EVT-ADM-016 | Schema notificación — body completo válido | ECP | 1. Construir body con title, message, type, userId UUID. 2. Validar con `createNotificationSchema`. | `{ title: "Aviso", message: "Texto", type: "REMINDER", userId: "uuid" }` | `safeParse().success === true` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-017 | Schema notificación — type es opcional | ECP | 1. Construir body sin campo `type`. 2. Validar. | Body sin `type` | `safeParse().success === true` | Igual al esperado | ✅ Aprobado | Media |
| TCN-PE-EVT-ADM-018 | Schema notificación — title vacío rechazado | ECP | 1. Enviar `title: ""`. 2. Validar. | `title: ""` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-019 | Schema notificación — message vacío rechazado | ECP | 1. Enviar `message: ""`. 2. Validar. | `message: ""` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-020 | Schema notificación — userId no UUID rechazado | ECP | 1. Enviar `userId: "123"`. 2. Validar. | `userId: "123"` | `safeParse().success === false` | Igual al esperado | ✅ Aprobado | Alta |

---

## Módulo: Notificaciones — Backend (Servicio / WebSocket)

| ID CP | Título | Técnicas | Pasos | Entrada | Resultado Esperado | Resultado Actual | Estado | Prioridad |
|---|---|---|---|---|---|---|---|---|
| TCN-PE-EVT-ADM-021 | Crear notificación — emite `new_notification` a sala privada del usuario | ECP, TD | 1. Mockear Prisma y socket `getIo`. 2. Llamar `createNotificationService`. 3. Verificar mocks de socket. | `{ title, message, userId: "user-2" }` | `io.to("user_room_user-2").emit("new_notification", notif)` ejecutado | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-022 | Crear notificación — fallo de socket no propaga error | ECP | 1. Mockear `getIo` para que lanzar excepción. 2. Llamar `createNotificationService`. | Socket no inicializado (lanza error) | Notificación creada en BD, error no propagado, `emit` no llamado | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-023 | Marcar notificación como leída — actualiza correctamente | ECP | 1. Mockear `findFirst` con notificación existente. 2. Llamar `markNotificationAsReadService("user-1", "notif-1")`. | userId propietario + notifId | `db.notification.update` llamado con `{ isRead: true }`, retorna `{ isRead: true }` | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-024 | Marcar como leída — notificación inexistente → 404 | ECP | 1. Mockear `findFirst` retornando `null`. 2. Llamar `markNotificationAsReadService`. | ID de notificación inexistente | Rechaza con `{ statusCode: 404 }`, `update` **no** llamado | Igual al esperado | ✅ Aprobado | Alta |

---

## Módulo: Campana de Notificaciones — Frontend

| ID CP | Título | Técnicas | Pasos | Entrada | Resultado Esperado | Resultado Actual | Estado | Prioridad |
|---|---|---|---|---|---|---|---|---|
| TCN-PE-EVT-ADM-025 | Campana sin badge cuando todas las notificaciones están leídas | ECP | 1. Mockear `api.get` con notificaciones `isRead: true`. 2. Renderizar `NotificationBell`. 3. Verificar ausencia de badge. | Lista de notificaciones con `isRead: true` | Badge numérico no visible en el botón | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-026 | Badge muestra conteo de notificaciones no leídas | ECP | 1. Mockear `api.get` con 1 notificación `isRead: false`. 2. Renderizar. 3. Verificar badge. | 1 notificación con `isRead: false` | Badge con texto `"1"` visible sobre la campana | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-027 | Panel vacío muestra mensaje de estado | ECP | 1. Mockear `api.get` con lista vacía. 2. Renderizar. 3. Abrir dropdown. | `api.get` retorna `[]` | Texto `"No tienes notificaciones"` visible en el panel | Igual al esperado | ✅ Aprobado | Media |
| TCN-PE-EVT-ADM-028 | Panel desplegable muestra títulos de las notificaciones | ECP | 1. Mockear `api.get` con 2 notificaciones. 2. Renderizar. 3. Abrir dropdown. 4. Verificar títulos. | Lista con `[{ title: "Reunión..." }, { title: "Capacitación..." }]` | Ambos títulos visibles en el panel | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-029 | Clic en notificación no leída llama endpoint mark-as-read | ECP | 1. Mockear `api.get` con 1 notificación `isRead: false`. 2. Renderizar. 3. Abrir dropdown. 4. Hacer clic en la notificación. | Notificación `{ id: "n-001", isRead: false }` | `api.patch("/api/v1/notifications/n-001/read")` llamado | Igual al esperado | ✅ Aprobado | Alta |

---

## Módulo: Gestión de Alertas y Eventos — Frontend

| ID CP | Título | Técnicas | Pasos | Entrada | Resultado Esperado | Resultado Actual | Estado | Prioridad |
|---|---|---|---|---|---|---|---|---|
| TCN-PE-EVT-ADM-030 | Página renderiza título principal | ECP | 1. Renderizar `AnnouncementManagementPage` con QueryClientProvider. 2. Verificar título. | Render sin interacción | Texto `"Central de Alertas y Eventos"` visible | Igual al esperado | ✅ Aprobado | Media |
| TCN-PE-EVT-ADM-031 | Tab "Avisos Globales" activo por defecto | ECP | 1. Renderizar página. 2. Verificar tab activo sin interacción. | Render sin interacción | Texto `"Nuevo Aviso Global Instantáneo"` visible, sin necesidad de clic | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-032 | Clic en tab "Programar Evento" muestra formulario de evento | ECP | 1. Renderizar página. 2. Hacer clic en tab "Programar Evento / Reunión". 3. Verificar sección visible. | Clic en tab | Texto `"Programar Evento Interno"` visible | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-033 | Formulario de evento tiene campos de título, fecha y tipo | ECP | 1. Activar tab de evento. 2. Verificar inputs por label. | Tab "Programar Evento" activo | Labels `"Título del Evento"`, `"Fecha y Hora"`, `"Tipo"` con sus inputs presentes | Igual al esperado | ✅ Aprobado | Alta |
| TCN-PE-EVT-ADM-034 | Botón "Programar Evento" deshabilitado sin destinatarios | ECP, VL | 1. Activar tab de evento. 2. No seleccionar ningún usuario. 3. Verificar estado del botón. | Ningún usuario seleccionado (`selectedUsers.length === 0`) | Botón `"Programar Evento"` con atributo `disabled` | Igual al esperado | ✅ Aprobado | Alta |

---

## Resumen de Cobertura

| Criterio de Aceptación | Estado | Notas |
|---|---|---|
| **CA1** — Bloqueo de horarios en la matriz (bloques grises) | 🔴 No aplica | Los recordatorios se crean pero la matriz del calendario no los pinta como bloqueados |
| **CA2** — Notificación visual destacada al psicólogo | ✅ Construido y testeado | `NotificationBell` + `reminderScheduler` + `AnnouncementManagementPage` cubiertos |
| **CA3** — Caducidad y limpieza automática del aviso | ⚠️ Parcial | Cancelación manual de timers testeada (TCN-012); rutina de expiración automática por fecha no existe |

| | Cantidad |
|---|---|
| Total casos | 34 |
| ✅ Aprobados | 34 |
| ⚠️ Pendientes | 0 |
| 🔴 No aplica | CA1 (bloqueo visual en matriz), CA3 expiración automática |
| Tests automatizados totales | 34 (24 backend + 10 frontend) |
