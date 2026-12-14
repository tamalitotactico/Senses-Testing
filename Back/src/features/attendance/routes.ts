import express from "express";
import {
  punch,
  undoPunch,
  getTodayAttendance,
  getAttendanceRecords,
  createManualPunch,
  voidPunch,
  getAttendanceDays,
  justifyAttendanceDay,
  recalculateDay,
  getAttendanceReport,
  exportAttendanceReport,
  getMyAttendance,
  getPolicy,
  updatePolicy,
  getNonWorkingDays,
  createNonWorkingDay,
  deleteNonWorkingDay,
} from "./controller";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { requireRole } from "../../common/middlewares/requireRole";
import {
  ATTENDANCE_OPERATORS,
  ATTENDANCE_MANAGERS,
  ATTENDANCE_STAFF,
} from "../../common/auth/roleAccess";
import { validateSchema } from "../../common/middlewares/validateSchema";
import {
  punchSchema,
  undoPunchSchema,
  getTodayAttendanceSchema,
  getAttendanceRecordsSchema,
  manualPunchSchema,
  voidPunchSchema,
  getAttendanceDaysSchema,
  justifyDaySchema,
  recalculateDaySchema,
  getAttendanceReportSchema,
  exportAttendanceReportSchema,
  getMyAttendanceSchema,
  updateAttendancePolicySchema,
  createNonWorkingDaySchema,
  deleteNonWorkingDaySchema,
} from "./schema";

const router = express.Router();

router.use(authenticateJWT);

// Estación de marcaje en vivo y panel Hoy (Admisión, RRHH, Admin)
router.post(
  "/punch",
  requireRole(...ATTENDANCE_OPERATORS),
  validateSchema(punchSchema),
  punch
);

router.post(
  "/undo/:id",
  requireRole(...ATTENDANCE_OPERATORS),
  validateSchema(undoPunchSchema),
  undoPunch
);

router.post(
  "/records/:id/undo",
  requireRole(...ATTENDANCE_OPERATORS),
  validateSchema(undoPunchSchema),
  undoPunch
);

router.get(
  "/today",
  requireRole(...ATTENDANCE_OPERATORS),
  validateSchema(getTodayAttendanceSchema),
  getTodayAttendance
);

// Portal de auto-consulta del colaborador (Cualquier colaborador autenticado)
router.get(
  "/me",
  requireRole(...ATTENDANCE_STAFF),
  validateSchema(getMyAttendanceSchema),
  getMyAttendance
);

// Gestión de registros y auditoría (RRHH y Admin)
router.get(
  "/records",
  requireRole(...ATTENDANCE_MANAGERS),
  validateSchema(getAttendanceRecordsSchema),
  getAttendanceRecords
);

router.post(
  "/records/manual",
  requireRole(...ATTENDANCE_MANAGERS),
  validateSchema(manualPunchSchema),
  createManualPunch
);

router.post(
  "/records/:id/void",
  requireRole(...ATTENDANCE_MANAGERS),
  validateSchema(voidPunchSchema),
  voidPunch
);

// Evaluación diaria consolidada y justificaciones (RRHH y Admin)
router.get(
  "/days",
  requireRole(...ATTENDANCE_MANAGERS),
  validateSchema(getAttendanceDaysSchema),
  getAttendanceDays
);

router.patch(
  "/days/:id/justify",
  requireRole(...ATTENDANCE_MANAGERS),
  validateSchema(justifyDaySchema),
  justifyAttendanceDay
);

router.post(
  "/days/recalculate",
  requireRole(...ATTENDANCE_MANAGERS),
  validateSchema(recalculateDaySchema),
  recalculateDay
);

// Reporte mensual y exportación (RRHH y Admin)
router.get(
  "/report",
  requireRole(...ATTENDANCE_MANAGERS),
  validateSchema(getAttendanceReportSchema),
  getAttendanceReport
);

router.get(
  "/report/export",
  requireRole(...ATTENDANCE_MANAGERS),
  validateSchema(exportAttendanceReportSchema),
  exportAttendanceReport
);

// Parámetros y políticas del sistema (RRHH y Admin)
router.get(
  "/policy",
  requireRole(...ATTENDANCE_MANAGERS),
  getPolicy
);

router.put(
  "/policy",
  requireRole(...ATTENDANCE_MANAGERS),
  validateSchema(updateAttendancePolicySchema),
  updatePolicy
);

// Días no laborables (Lectura para Operadores, CRUD para Managers)
router.get(
  "/non-working-days",
  requireRole(...ATTENDANCE_OPERATORS),
  getNonWorkingDays
);

router.post(
  "/non-working-days",
  requireRole(...ATTENDANCE_MANAGERS),
  validateSchema(createNonWorkingDaySchema),
  createNonWorkingDay
);

router.delete(
  "/non-working-days/:id",
  requireRole(...ATTENDANCE_MANAGERS),
  validateSchema(deleteNonWorkingDaySchema),
  deleteNonWorkingDay
);

export { router as AttendanceRouter };
