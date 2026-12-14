import express from "express";
import {
  createPatient,
  downloadPatientReport,
  getAllPatientsPaginated,
  getAllPatientsSearch,
  getMyPatientList,
  getPatientByAppointmentId,
  getPatientById,
  getPatientsByPsychologistId,
  updatePatient,
} from "./controller";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { RoleType } from "@prisma/client";
import { requireRole } from "../../common/middlewares/requireRole";
import { PATIENT_SEARCH_READERS } from "../../common/auth/roleAccess";
import {
  patientByAppointmentPolicy,
  patientByIdPolicy,
  psychologistParamPolicy,
  updatePatientPolicy,
} from "../../common/middlewares/resourcePolicies";
import { validateSchema } from "../../common/middlewares/validateSchema";
import {
  createPatientSchema,
  getAllPatientsPaginatedSchema,
  getAllPatientsSearchSchema,
  getMyPatientListSchema,
  getPatientByAppointmentIdSchema,
  getPatientByIdSchema,
  getPatientsByPsychologistIdSchema,
  updatePatientSchema,
} from "./schema";

const PATIENT_ROUTES = {
  SEARCH: "/patients/search",
  GET_ALL: "/patients",
  GET_BY_ID: "/patients/:id",
  GET_BY_APPOINTMENT_ID: "/patients/appointment/:appointmentId",
  CREATE: "/patients",
  UPDATE: "/patients/:id",
  GET_BY_PSYCHOLOGIST_ID: "/patients/psychologist/:psychologistId",
  GET_MY_PATIENT_LIST: "/patients/list/:psychologistId",
  DOWNLOAD_REPORT: "/patients/download-report",
};

const router = express.Router();
const patientManagers = requireRole(RoleType.ADMIN, RoleType.ADMISSION);

router.get(
  PATIENT_ROUTES.DOWNLOAD_REPORT,
  authenticateJWT,
  requireRole(RoleType.ADMIN),
  downloadPatientReport
)
router.get(
  PATIENT_ROUTES.GET_BY_PSYCHOLOGIST_ID,
  authenticateJWT,
  validateSchema(getPatientsByPsychologistIdSchema),
  psychologistParamPolicy("psychologistId"),
  getPatientsByPsychologistId
);
router.get(
  PATIENT_ROUTES.SEARCH,
  authenticateJWT,
  requireRole(...PATIENT_SEARCH_READERS),
  validateSchema(getAllPatientsSearchSchema),
  getAllPatientsSearch
);
router.get(
  PATIENT_ROUTES.GET_ALL,
  authenticateJWT,
  patientManagers,
  validateSchema(getAllPatientsPaginatedSchema),
  getAllPatientsPaginated
);
router.get(
  PATIENT_ROUTES.GET_BY_ID,
  authenticateJWT,
  validateSchema(getPatientByIdSchema),
  patientByIdPolicy,
  getPatientById
);
router.get(
  PATIENT_ROUTES.GET_BY_APPOINTMENT_ID,
  authenticateJWT,
  validateSchema(getPatientByAppointmentIdSchema),
  patientByAppointmentPolicy,
  getPatientByAppointmentId
);
router.post(
  PATIENT_ROUTES.CREATE,
  authenticateJWT,
  patientManagers,
  // The intake service normalizes legacy fields using its own allowlist.
  validateSchema(createPatientSchema, { preserveBody: true }),
  createPatient
);
router.put(
  PATIENT_ROUTES.UPDATE,
  authenticateJWT,
  validateSchema(updatePatientSchema, { preserveBody: true }),
  updatePatientPolicy,
  updatePatient
);

router.get(
  PATIENT_ROUTES.GET_MY_PATIENT_LIST,
  authenticateJWT,
  validateSchema(getMyPatientListSchema),
  psychologistParamPolicy("psychologistId"),
  getMyPatientList
);

import multer from "multer";
import { uploadPatientImage } from "./controller";
const upload = multer({ storage: multer.memoryStorage() });

router.post(
  "/patients/upload-image",
  authenticateJWT,
  upload.single("image"),
  uploadPatientImage
);

export default router;
