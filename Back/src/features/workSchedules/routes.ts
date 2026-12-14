import express from "express";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { RoleType } from "@prisma/client";
import { requireRole } from "../../common/middlewares/requireRole";
import {
  scheduleBodyPolicy,
  scheduleByIdPolicy,
  scheduleByUserPolicy,
  updateSchedulePolicy,
} from "../../common/middlewares/resourcePolicies";
import { validateSchema } from "../../common/middlewares/validateSchema";
import { 
  createWorkScheduleSchema,
  getAllWorkSchedulesSchema,
  getWorkScheduleByIdSchema,
  getWorkSchedulesByUserIdSchema,
  updateWorkScheduleSchema,
  getConsolidatedDailyMatrixSchema,
  getConsolidatedWeeklyMatrixSchema,
  getConsolidatedMatrixFiltersSchema,
  getOfficeDailyDetailSchema,
  exportConsolidatedDailyMatrixSchema,
} from "./schema";
import { 
  createWorkSchedule,
  getAllWorkSchedules,
  getWorkScheduleById,
  getWorkSchedulesByUserId,
  updateWorkSchedule,
  getConsolidatedDailyMatrix,
  getConsolidatedWeeklyMatrix,
  getConsolidatedMatrixFilters,
  getOfficeDailyDetail,
  exportConsolidatedDailyMatrix,
} from "./controller";

const WORK_SCHEDULE_ROUTES = {
  CREATE: "/work-schedules",
  GET_ALL: "/work-schedules",
  CONSOLIDATED_MATRIX: "/work-schedules/consolidated-matrix",
  CONSOLIDATED_WEEKLY: "/work-schedules/consolidated-matrix/weekly",
  CONSOLIDATED_FILTERS: "/work-schedules/consolidated-matrix/filters",
  CONSOLIDATED_EXPORT: "/work-schedules/consolidated-matrix/export",
  OFFICE_DETAIL: "/work-schedules/consolidated-matrix/offices/:officeId/detail",
  GET_BY_ID: "/work-schedules/:id",
  GET_BY_USER_ID: "/work-schedules/user/:id",
  UPDATE: "/work-schedules/:id",
};

const router = express.Router();

router.post(
  WORK_SCHEDULE_ROUTES.CREATE,
  authenticateJWT,
  validateSchema(createWorkScheduleSchema),
  scheduleBodyPolicy,
  createWorkSchedule
);

router.get(
  WORK_SCHEDULE_ROUTES.GET_ALL,
  authenticateJWT,
  requireRole(RoleType.ADMIN, RoleType.ADMISSION),
  validateSchema(getAllWorkSchedulesSchema),
  getAllWorkSchedules
);

// Endpoints de Matriz Consolidada por Sede (deben ir antes de :id)
router.get(
  WORK_SCHEDULE_ROUTES.CONSOLIDATED_FILTERS,
  authenticateJWT,
  requireRole(RoleType.ADMIN, RoleType.ADMISSION, RoleType.HR),
  validateSchema(getConsolidatedMatrixFiltersSchema),
  getConsolidatedMatrixFilters
);

router.get(
  WORK_SCHEDULE_ROUTES.CONSOLIDATED_WEEKLY,
  authenticateJWT,
  requireRole(RoleType.ADMIN, RoleType.ADMISSION, RoleType.HR),
  validateSchema(getConsolidatedWeeklyMatrixSchema),
  getConsolidatedWeeklyMatrix
);

router.get(
  WORK_SCHEDULE_ROUTES.CONSOLIDATED_EXPORT,
  authenticateJWT,
  requireRole(RoleType.ADMIN, RoleType.ADMISSION, RoleType.HR),
  validateSchema(exportConsolidatedDailyMatrixSchema),
  exportConsolidatedDailyMatrix
);

router.get(
  WORK_SCHEDULE_ROUTES.OFFICE_DETAIL,
  authenticateJWT,
  requireRole(RoleType.ADMIN, RoleType.ADMISSION, RoleType.HR),
  validateSchema(getOfficeDailyDetailSchema),
  getOfficeDailyDetail
);

router.get(
  WORK_SCHEDULE_ROUTES.CONSOLIDATED_MATRIX,
  authenticateJWT,
  requireRole(RoleType.ADMIN, RoleType.ADMISSION, RoleType.HR),
  validateSchema(getConsolidatedDailyMatrixSchema),
  getConsolidatedDailyMatrix
);

// Endpoints parametrizados por ID
router.get(
  WORK_SCHEDULE_ROUTES.GET_BY_ID,
  authenticateJWT,
  validateSchema(getWorkScheduleByIdSchema),
  scheduleByIdPolicy(true),
  getWorkScheduleById
);

router.get(
  WORK_SCHEDULE_ROUTES.GET_BY_USER_ID,
  authenticateJWT,
  validateSchema(getWorkSchedulesByUserIdSchema),
  scheduleByUserPolicy,
  getWorkSchedulesByUserId
);

router.put(
  WORK_SCHEDULE_ROUTES.UPDATE,
  authenticateJWT,
  validateSchema(updateWorkScheduleSchema),
  updateSchedulePolicy,
  updateWorkSchedule
);

export default router;
