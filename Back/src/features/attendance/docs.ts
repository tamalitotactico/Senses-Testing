import {
  jsonBody,
  jsonResponse,
  objectSchema,
  pathParam,
  queryParam,
  ref,
  secureEndpoint,
  stringSchema,
  uuidSchema,
  integerSchema,
  booleanSchema,
  dateTimeSchema,
  arrayOf,
  type SwaggerModuleDoc,
} from "../../swagger/helpers";

const tag = "Attendance";
const basePath = "/api/v1/attendance";

export const attendanceDocs: SwaggerModuleDoc = {
  tag,
  description: "Control y marcaje de asistencia del personal",
  endpoints: [
    secureEndpoint(
      "post",
      `${basePath}/punch`,
      tag,
      "Registrar marcaje de entrada o salida por DNI (Estación de marcaje en vivo)",
      {
        description:
          "Alterna automáticamente IN/OUT tomando estrictamente la hora del servidor (UTC) y evaluando en America/Lima. Valida que el colaborador tenga activa la asistencia, no esté inactivo o con permiso vigente, y previene dobles marcajes rápidos (ventana configurable, por defecto 60s).",
        requestBody: jsonBody("AttendancePunchInput", true),
        responses: {
          "201": jsonResponse("Marcaje registrado exitosamente", ref("AttendancePunchResponse")),
          "400": jsonResponse("Formato de DNI inválido", ref("ErrorResponse")),
          "404": jsonResponse("Colaborador no encontrado", ref("ErrorResponse")),
          "422": jsonResponse("Colaborador inactivo, con permiso vigente o no registra asistencia", ref("ErrorResponse")),
          "429": jsonResponse("Doble marcaje detectado (anti-double-punch window)", ref("ErrorResponse")),
        },
      }
    ),
    secureEndpoint(
      "post",
      `${basePath}/undo/{id}`,
      tag,
      "Deshacer marcaje reciente (Ventana de deshacer para el operador)",
      {
        description:
          "Permite al operador de recepción revertir inmediatamente un marcaje erróneo dentro de la ventana de tolerancia (por defecto 2 minutos). Recalcula el día automáticamente.",
        params: [pathParam("id", uuidSchema(), "ID del registro de marcaje a deshacer")],
        responses: {
          "200": jsonResponse("Marcaje deshecho exitosamente", ref("AttendanceActionResponse")),
          "400": jsonResponse("Ventana de deshacer expirada o marcaje ya anulado", ref("ErrorResponse")),
          "404": jsonResponse("Marcaje no encontrado", ref("ErrorResponse")),
        },
      }
    ),
    secureEndpoint(
      "get",
      `${basePath}/today`,
      tag,
      "Obtener panel 'Hoy' de asistencia en vivo",
      {
        description:
          "Retorna el resumen de asistencia y la lista del personal programado para la fecha actual de Lima. Para el rol ADMISSION se devuelven únicamente datos operativos de presencia; para HR y ADMIN se incluye el desglose detallado.",
        params: [
          queryParam("search", stringSchema(), false, "Filtrar por nombre, apellido o DNI"),
          queryParam("role", stringSchema(), false, "Filtrar por código de rol"),
        ],
        responses: {
          "200": jsonResponse("Panel de asistencia del día", ref("AttendanceTodayResponse")),
        },
      }
    ),
    secureEndpoint(
      "get",
      `${basePath}/me`,
      tag,
      "Consultar mi asistencia personal (Mi Asistencia)",
      {
        description:
          "Permite a cualquier colaborador autenticado consultar sus marcajes, estado diario evaluado y resumen del mes seleccionado.",
        params: [queryParam("month", stringSchema(), false, "Mes en formato YYYY-MM (por defecto el mes actual de Lima)")],
        responses: {
          "200": jsonResponse("Historial de asistencia del colaborador autenticado", ref("AttendanceMyResponse")),
        },
      }
    ),
    secureEndpoint(
      "get",
      `${basePath}/records`,
      tag,
      "Listar registros de marcaje detallados (Auditoría / RRHH)",
      {
        description:
          "Obtiene los registros individuales de marcajes con filtros por rango de fechas, colaborador, origen y estado de anulación.",
        params: [
          queryParam("from", stringSchema(), false, "Fecha inicio YYYY-MM-DD"),
          queryParam("to", stringSchema(), false, "Fecha fin YYYY-MM-DD"),
          queryParam("userId", uuidSchema(), false, "Filtrar por ID de colaborador"),
          queryParam("includeVoided", booleanSchema(), false, "Incluir registros anulados (por defecto false)"),
          queryParam("page", integerSchema("Página", 1), false),
          queryParam("take", integerSchema("Registros por página", 1), false),
        ],
        responses: {
          "200": jsonResponse("Listado paginado de registros de marcaje", ref("AttendanceRecordsPaginatedResponse")),
        },
      }
    ),
    secureEndpoint(
      "post",
      `${basePath}/records/manual`,
      tag,
      "Registrar marcaje manual extemporáneo (RRHH / Admin)",
      {
        description:
          "Inserta un marcaje manual de entrada o salida para regularizar omisiones. Exige motivo obligatorio (mínimo 10 caracteres) y recalcula el día de asistencia.",
        requestBody: jsonBody("AttendanceManualPunchInput", true),
        responses: {
          "201": jsonResponse("Marcaje manual registrado y día recalculado", ref("AttendanceActionResponse")),
          "400": jsonResponse("Datos inválidos o motivo insuficiente", ref("ErrorResponse")),
        },
      }
    ),
    secureEndpoint(
      "post",
      `${basePath}/records/{id}/void`,
      tag,
      "Anular marcaje de asistencia (RRHH / Admin)",
      {
        description:
          "Anula lógicamente un registro de marcaje existente (sin borrado físico) registrando el motivo y usuario auditor, recalculando el día evaluado.",
        params: [pathParam("id", uuidSchema(), "ID del registro de marcaje")],
        requestBody: jsonBody("AttendanceVoidPunchInput", true),
        responses: {
          "200": jsonResponse("Marcaje anulado exitosamente y día recalculado", ref("AttendanceActionResponse")),
          "400": jsonResponse("Motivo inválido o marcaje ya anulado", ref("ErrorResponse")),
          "404": jsonResponse("Registro no encontrado", ref("ErrorResponse")),
        },
      }
    ),
    secureEndpoint(
      "get",
      `${basePath}/days`,
      tag,
      "Consultar evaluación diaria consolidada de asistencia (RRHH / Admin)",
      {
        description:
          "Lista los días evaluados con minutos trabajados, tardanzas, salidas anticipadas y estado final.",
        params: [
          queryParam("from", stringSchema(), false, "Fecha inicio YYYY-MM-DD"),
          queryParam("to", stringSchema(), false, "Fecha fin YYYY-MM-DD"),
          queryParam("userId", uuidSchema(), false, "Filtrar por colaborador"),
          queryParam("status", stringSchema(), false, "Filtrar por estado (PUNTUAL, TARDANZA, etc.)"),
          queryParam("isJustified", booleanSchema(), false, "Filtrar si está justificado"),
          queryParam("page", integerSchema("Página", 1), false),
          queryParam("take", integerSchema("Registros por página", 1), false),
        ],
        responses: {
          "200": jsonResponse("Listado de días evaluados", ref("AttendanceDaysPaginatedResponse")),
        },
      }
    ),
    secureEndpoint(
      "patch",
      `${basePath}/days/{id}/justify`,
      tag,
      "Justificar incidencia o inasistencia de un día (RRHH / Admin)",
      {
        description:
          "Registra la justificación formal con motivo (>= 10 caracteres) y marca el día como justificado sin borrar el estado evaluado original.",
        params: [pathParam("id", uuidSchema(), "ID del día de asistencia")],
        requestBody: jsonBody("AttendanceJustifyDayInput", true),
        responses: {
          "200": jsonResponse("Día justificado exitosamente", ref("AttendanceActionResponse")),
          "400": jsonResponse("Motivo insuficiente o día no encontrado", ref("ErrorResponse")),
        },
      }
    ),
    secureEndpoint(
      "get",
      `${basePath}/report`,
      tag,
      "Reporte mensual consolidado de asistencia en JSON (RRHH / Admin)",
      {
        description:
          "Genera la matriz mensual por persona y por día con métricas globales de puntualidad, tardanzas, inasistencias y horas trabajadas.",
        params: [
          queryParam("month", stringSchema(), true, "Mes a consultar YYYY-MM (Requerido)"),
          queryParam("userId", uuidSchema(), false, "Filtrar opcionalmente por un colaborador"),
        ],
        responses: {
          "200": jsonResponse("Reporte mensual consolidado", ref("AttendanceReportResponse")),
        },
      }
    ),
    secureEndpoint(
      "get",
      `${basePath}/report/export`,
      tag,
      "Exportar reporte mensual a Excel (.xlsx) o PDF (.pdf)",
      {
        description:
          "Genera y descarga el archivo consolidado del mes con formato visual corporativo Senses, estilos y totales.",
        params: [
          queryParam("month", stringSchema(), true, "Mes en formato YYYY-MM (Requerido)"),
          queryParam("format", stringSchema(), false, "Formato: xlsx o pdf (por defecto xlsx)"),
          queryParam("userId", uuidSchema(), false, "Filtrar opcionalmente por colaborador"),
        ],
        responses: {
          "200": {
            description: "Archivo binario descargable en formato Excel (.xlsx) o PDF (.pdf)",
            content: {
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
                schema: { type: "string", format: "binary" },
              },
              "application/pdf": {
                schema: { type: "string", format: "binary" },
              },
            },
          },
        },
      }
    ),
    secureEndpoint(
      "get",
      `${basePath}/policy`,
      tag,
      "Obtener política y parámetros de asistencia (RRHH / Admin)",
      {
        description:
          "Retorna los umbrales de tolerancia de tardanza, salida anticipada, ventana anti-duplicado y hora de cierre.",
        responses: {
          "200": jsonResponse("Parámetros vigentes de asistencia", ref("AttendancePolicyResponse")),
        },
      }
    ),
    secureEndpoint(
      "put",
      `${basePath}/policy`,
      tag,
      "Actualizar política y parámetros de asistencia (RRHH / Admin)",
      {
        description:
          "Permite ajustar las tolerancias en minutos, ventana anti-doble marcaje y hora de cierre.",
        requestBody: jsonBody("AttendanceUpdatePolicyInput", true),
        responses: {
          "200": jsonResponse("Política actualizada", ref("AttendancePolicyResponse")),
        },
      }
    ),
    secureEndpoint(
      "get",
      `${basePath}/non-working-days`,
      tag,
      "Listar días no laborables / feriados institucionales",
      {
        description: "Retorna el catálogo ordenado de días no laborables registrados.",
        responses: {
          "200": jsonResponse("Listado de días no laborables", ref("AttendanceNonWorkingDaysResponse")),
        },
      }
    ),
    secureEndpoint(
      "post",
      `${basePath}/non-working-days`,
      tag,
      "Crear día no laborable institucional (RRHH / Admin)",
      {
        description:
          "Registra un feriado o día no laborable para que la asistencia no compute inasistencias en esa fecha.",
        requestBody: jsonBody("AttendanceCreateNonWorkingDayInput", true),
        responses: {
          "201": jsonResponse("Día no laborable registrado", ref("AttendanceNonWorkingDayItem")),
        },
      }
    ),
    secureEndpoint(
      "delete",
      `${basePath}/non-working-days/{id}`,
      tag,
      "Eliminar día no laborable (RRHH / Admin)",
      {
        description: "Elimina un día no laborable del catálogo.",
        params: [pathParam("id", uuidSchema(), "ID del registro")],
        responses: {
          "200": jsonResponse("Día no laborable eliminado", ref("AttendanceActionResponse")),
        },
      }
    ),
  ],
  schemas: {
    AttendancePunchInput: objectSchema(
      {
        dni: stringSchema("DNI de 8 dígitos numéricos del colaborador"),
        source: stringSchema("Origen del marcaje (DNI_MANUAL, BARCODE, BIOMETRIC)"),
        stationLabel: stringSchema("Identificador de estación o recepción"),
        deviceId: stringSchema("ID opcional del dispositivo lector"),
      },
      ["dni"]
    ),
    AttendancePunchResponse: objectSchema({
      record: objectSchema({
        id: uuidSchema(),
        userId: uuidSchema(),
        type: stringSchema("IN o OUT"),
        punchedAt: dateTimeSchema(),
        source: stringSchema(),
      }),
      user: objectSchema({
        id: uuidSchema(),
        firstName: stringSchema(),
        lastName: stringSchema(),
        dni: stringSchema(),
      }),
      undoUntil: dateTimeSchema("Instante ISO límite para que la estación pueda deshacer este marcaje"),
      evaluatedStatus: stringSchema("Estado preliminar evaluado (PUNTUAL, TARDANZA, etc.)"),
      message: stringSchema(),
    }),
    AttendanceActionResponse: objectSchema({
      message: stringSchema(),
    }),
    AttendanceTodayResponse: objectSchema({
      serverTime: dateTimeSchema("Instante oficial del servidor en ISO 8601"),
      undoWindowMinutes: integerSchema("Plazo configurado de deshacer en minutos"),
      date: stringSchema("Fecha evaluada YYYY-MM-DD"),
      timeZone: stringSchema("America/Lima"),
      isNonWorkingDay: booleanSchema(),
      summary: objectSchema({
        totalExpected: integerSchema(),
        totalPending: integerSchema(),
        totalPresent: integerSchema(),
        totalPunctual: integerSchema(),
        totalLate: integerSchema(),
        totalAbsent: integerSchema(),
        totalOnLeave: integerSchema(),
        totalWithoutSchedule: integerSchema(),
        totalNonWorking: integerSchema(),
      }),
      data: arrayOf(
        objectSchema({
          userId: uuidSchema(),
          fullName: stringSchema(),
          expectedSchedule: stringSchema(),
          firstIn: stringSchema(),
          lastOut: stringSchema(),
          status: stringSchema(),
          punchesCount: integerSchema(),
        })
      ),
    }),
    AttendanceMyResponse: objectSchema({
      month: stringSchema("YYYY-MM"),
      user: objectSchema({
        id: uuidSchema(),
        firstName: stringSchema(),
        lastName: stringSchema(),
        dni: stringSchema(),
      }),
      summary: objectSchema({
        workedHours: stringSchema(),
        punctualDays: integerSchema(),
        lateDays: integerSchema(),
        absentDays: integerSchema(),
        leaveDays: integerSchema(),
      }),
      days: arrayOf(
        objectSchema({
          date: stringSchema(),
          expectedSchedule: stringSchema(),
          workedHours: stringSchema(),
          lateMinutes: integerSchema(),
          earlyLeaveMinutes: integerSchema(),
          status: stringSchema(),
          isJustified: booleanSchema(),
          records: arrayOf(
            objectSchema({
              id: uuidSchema(),
              type: stringSchema(),
              punchedAt: dateTimeSchema(),
            })
          ),
        })
      ),
    }),
    AttendanceManualPunchInput: objectSchema(
      {
        userId: uuidSchema("ID del colaborador"),
        type: stringSchema("IN o OUT"),
        punchedAt: dateTimeSchema("Fecha y hora del marcaje en ISO"),
        reason: stringSchema("Motivo formal de la regularización (mínimo 10 caracteres)"),
        stationLabel: stringSchema("Etiqueta opcional"),
      },
      ["userId", "type", "punchedAt", "reason"]
    ),
    AttendanceVoidPunchInput: objectSchema(
      {
        reason: stringSchema("Motivo formal de la anulación (mínimo 10 caracteres)"),
      },
      ["reason"]
    ),
    AttendanceJustifyDayInput: objectSchema(
      {
        justification: stringSchema("Motivo formal de justificación (mínimo 10 caracteres)"),
      },
      ["justification"]
    ),
    AttendancePolicyResponse: objectSchema({
      id: uuidSchema(),
      lateToleranceMinutes: integerSchema(),
      earlyLeaveToleranceMinutes: integerSchema(),
      antiDoublePunchSeconds: integerSchema(),
      undoWindowMinutes: integerSchema(),
      dailyCloseTime: stringSchema(),
    }),
    AttendanceUpdatePolicyInput: objectSchema({
      lateToleranceMinutes: integerSchema(),
      earlyLeaveToleranceMinutes: integerSchema(),
      antiDoublePunchSeconds: integerSchema(),
      undoWindowMinutes: integerSchema(),
      dailyCloseTime: stringSchema(),
    }),
    AttendanceNonWorkingDayItem: objectSchema({
      id: uuidSchema(),
      date: stringSchema("YYYY-MM-DD"),
      description: stringSchema(),
    }),
    AttendanceNonWorkingDaysResponse: arrayOf(
      objectSchema({
        id: uuidSchema(),
        date: stringSchema("YYYY-MM-DD"),
        description: stringSchema(),
      })
    ),
    AttendanceCreateNonWorkingDayInput: objectSchema(
      {
        date: stringSchema("Fecha YYYY-MM-DD"),
        description: stringSchema("Descripción de la festividad"),
      },
      ["date", "description"]
    ),
  },
};
