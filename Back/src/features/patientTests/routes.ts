import express from "express";
import {
  getAllPatientTestsPaginated,
  getPatientTestById,
  createPatientTest,
  updatePatientTest,
  getPatientTestsByAppointmentId,
} from "./controller";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { RoleType } from "@prisma/client";
import { requireRole } from "../../common/middlewares/requireRole";
import {
  createPatientTestPolicy,
  patientTestByIdPolicy,
  patientTestsByAppointmentPolicy,
  patientTestDocumentPolicy,
} from "../../common/middlewares/resourcePolicies";
import { validateSchema } from "../../common/middlewares/validateSchema";
import {
  getAllPatientTestsPaginatedSchema,
  getPatientTestByIdSchema,
  createPatientTestSchema,
  updatePatientTestSchema,
  getPatientTestsByAppointmentIdSchema,
} from "./schema";

const PATIENT_TEST_ROUTES = {
  GET_ALL: "/patientTests",
  GET_BY_ID: "/patientTests/:id",
  CREATE: "/patientTests",
  UPDATE: "/patientTests/:id",
  GET_PATIENTTESTS_BY_APPOINTMENT_ID: "/patientTests/appointment/:appointmentId",
};

const router = express.Router();

router.get(
  PATIENT_TEST_ROUTES.GET_ALL,
  authenticateJWT,
  requireRole(RoleType.ADMIN),
  validateSchema(getAllPatientTestsPaginatedSchema),
  getAllPatientTestsPaginated
);

router.get(
  PATIENT_TEST_ROUTES.GET_BY_ID,
  authenticateJWT,
  validateSchema(getPatientTestByIdSchema),
  patientTestByIdPolicy,
  getPatientTestById
);

router.post(
  PATIENT_TEST_ROUTES.CREATE,
  authenticateJWT,
  validateSchema(createPatientTestSchema),
  createPatientTestPolicy,
  patientTestDocumentPolicy,
  createPatientTest
);

router.put(
  PATIENT_TEST_ROUTES.UPDATE,
  authenticateJWT,
  validateSchema(updatePatientTestSchema),
  patientTestByIdPolicy,
  patientTestDocumentPolicy,
  updatePatientTest
);

router.get(
  PATIENT_TEST_ROUTES.GET_PATIENTTESTS_BY_APPOINTMENT_ID,
  authenticateJWT,
  validateSchema(getPatientTestsByAppointmentIdSchema),
  patientTestsByAppointmentPolicy,
  getPatientTestsByAppointmentId
);

export default router;
export { PATIENT_TEST_ROUTES };
