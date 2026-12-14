import express from "express";
import {
  getAllEvaluationsPaginated,
  getAllEvaluationsListPaginated,
  getEvaluationById,
  createEvaluation,
  updateEvaluation,
  updateEvaluationStatus,
  getEvaluationOptions,
  getSectionsOrders,
  updateEvaluationsSectionOrders,
  getAllEvaluationsByClinicalHistoryIdSortedBySection,
  deleteEvaluation,
} from "./controller";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { validateSchema } from "../../common/middlewares/validateSchema";
import { RoleType } from "@prisma/client";
import { requireRole } from "../../common/middlewares/requireRole";
import { clinicalHistoryByIdPolicy } from "../../common/middlewares/resourcePolicies";
import {
  getAllEvaluationsPaginatedSchema,
  getEvaluationByIdSchema,
  createEvaluationSchema,
  updateEvaluationSchema,
  getAllEvaluationsListPaginatedSchema,
  updateEvaluationStatusSchema,
  updateEvaluationsSectionOrdersSchema,
  getAllEvaluationsByClinicalHistoryIdSortedBySectionSchema,
} from "./schema";

const EVALUATION_ROUTES = {
  GET_ALL: "/evaluations",
  GET_ALL_LIST: "/evaluations/list",
  GET_BY_ID: "/evaluations/:id",
  CREATE: "/evaluations",
  UPDATE: "/evaluations/:id",
  DELETE: "/evaluations/:id",
  UPDATE_STATUS: "/evaluations/status/:id",
  GET_SECTIONS_ORDERS: "/evaluations/sections/orders",
  UPDATE_SECTIONS_ORDERS: "/evaluations/sections/orders",
  GET_ALL_BY_CLINICAL_HISTORY_ID_SORTED_BY_SECTION:
    "/evaluations/clinical-history/:id/sections/sorted",
  GET_EVALUATION_OPTIONS: "/evaluations-options",
};

const router = express.Router();
const evaluationReaders = requireRole(
  RoleType.ADMIN,
  RoleType.PSYCHOLOGIST,
  RoleType.INTERNAL
);
const evaluationManagers = requireRole(RoleType.ADMIN);

router.get(
  EVALUATION_ROUTES.GET_ALL_BY_CLINICAL_HISTORY_ID_SORTED_BY_SECTION,
  authenticateJWT,
  validateSchema(getAllEvaluationsByClinicalHistoryIdSortedBySectionSchema),
  clinicalHistoryByIdPolicy,
  getAllEvaluationsByClinicalHistoryIdSortedBySection
);
router.get(
  EVALUATION_ROUTES.GET_SECTIONS_ORDERS,
  authenticateJWT,
  evaluationReaders,
  getSectionsOrders
);

router.put(
  EVALUATION_ROUTES.UPDATE_SECTIONS_ORDERS,
  authenticateJWT,
  evaluationManagers,
  validateSchema(updateEvaluationsSectionOrdersSchema),
  updateEvaluationsSectionOrders
);

router.get(
  EVALUATION_ROUTES.GET_ALL,
  authenticateJWT,
  evaluationReaders,
  validateSchema(getAllEvaluationsPaginatedSchema),
  getAllEvaluationsPaginated
);

router.get(
  EVALUATION_ROUTES.GET_ALL_LIST,
  authenticateJWT,
  evaluationReaders,
  validateSchema(getAllEvaluationsListPaginatedSchema),
  getAllEvaluationsListPaginated
);

router.get(
  EVALUATION_ROUTES.GET_BY_ID,
  authenticateJWT,
  evaluationReaders,
  validateSchema(getEvaluationByIdSchema),
  getEvaluationById
);

router.post(
  EVALUATION_ROUTES.CREATE,
  authenticateJWT,
  evaluationManagers,
  validateSchema(createEvaluationSchema),
  createEvaluation
);

router.put(
  EVALUATION_ROUTES.UPDATE,
  authenticateJWT,
  evaluationManagers,
  validateSchema(updateEvaluationSchema),
  updateEvaluation
);

router.put(
  EVALUATION_ROUTES.UPDATE_STATUS,
  authenticateJWT,
  evaluationManagers,
  validateSchema(updateEvaluationStatusSchema),
  updateEvaluationStatus
);

router.delete(
  EVALUATION_ROUTES.DELETE,
  authenticateJWT,
  evaluationManagers,
  validateSchema(getEvaluationByIdSchema),
  deleteEvaluation
);

router.get(
  EVALUATION_ROUTES.GET_EVALUATION_OPTIONS,
  authenticateJWT,
  evaluationReaders,
  getEvaluationOptions
);

export default router;
export { EVALUATION_ROUTES };
