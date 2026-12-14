import express from "express";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { requireRole } from "../../common/middlewares/requireRole";
import { RoleType } from "@prisma/client";
import {
  appointmentBodyPolicy,
  appointmentByIdPolicy,
  psychologistParamPolicy,
  updateAppointmentPolicy,
} from "../../common/middlewares/resourcePolicies";
import { getAppointmentReminders } from "../appointmentReminders/controller";
import { validateSchema } from "../../common/middlewares/validateSchema";
import {
  createAppointmentsBulkSchema,
  createAppointmentSchema,
  getAllAppointmentsPaginatedSchema,
  getAppointmentByIdSchema,
  getAppointmentsByDateSchema,
  getAppointmentsByEntityIdSchema,
  getAppointmentsByPsychologistIdSchema,
  getAppointmentsListSchema,
  updateAppointmentSchema,
  updateAppointmentStatusSchema,
} from "./schema";
import {
  createAppointmentsBulk,
  createAppointment,
  getAllAppointmentsPaginated,
  getAllAppointmentsPaginatedByDate,
  getAppointmentById,
  getAppointmentsByOfficeId,
  getAppointmentsByPatientId,
  getAppointmentsByPsychologistId,
  getAppointmentsList,
  updateAppointment,
  updateAppointmentStatus,
} from "./controller";

const APPOINMENT_ROUTES = {
  GET_ALL: "/appointments",
  GET_ALL_BY_DATE: "/appointments/by_date",
  GET_BY_ID: "/appointments/:id",
  CREATE_BULK: "/appointments/bulk",
  CREATE: "/appointments",
  UPDATE: "/appointments/:id",
  GET_BY_PATIENT_ID: "/appointments/patient/:id",
  GET_BY_PSYCHOLOGIST_ID: "/appointments/psychologist/:id",
  GET_BY_OFFICE_ID: "/appointments/office/:id",
  UPDATE_STATUS: "/appointments/status/:id",
  GET_APPOINTMENTS_LIST: "/appointments/list/:id",
};

const router = express.Router();
const appointmentManagers = requireRole(RoleType.ADMIN, RoleType.ADMISSION);

router.get("/appointments/reminders", authenticateJWT, requireRole("ADMIN", "ADMISSION"), getAppointmentReminders);

router.get(
  APPOINMENT_ROUTES.GET_ALL,
  authenticateJWT,
  appointmentManagers,
  validateSchema(getAllAppointmentsPaginatedSchema),
  getAllAppointmentsPaginated
);

router.get(
  APPOINMENT_ROUTES.GET_ALL_BY_DATE,
  authenticateJWT,
  appointmentManagers,
  validateSchema(getAppointmentsByDateSchema),
  getAllAppointmentsPaginatedByDate
);

router.get(
  APPOINMENT_ROUTES.GET_BY_ID,
  authenticateJWT,
  validateSchema(getAppointmentByIdSchema),
  appointmentByIdPolicy,
  getAppointmentById
);

router.post(
  APPOINMENT_ROUTES.CREATE_BULK,
  authenticateJWT,
  validateSchema(createAppointmentsBulkSchema),
  appointmentBodyPolicy,
  createAppointmentsBulk
);

router.post(
  APPOINMENT_ROUTES.CREATE,
  authenticateJWT,
  validateSchema(createAppointmentSchema),
  appointmentBodyPolicy,
  createAppointment
);

router.put(
  APPOINMENT_ROUTES.UPDATE_STATUS,
  authenticateJWT,
  validateSchema(updateAppointmentStatusSchema),
  appointmentByIdPolicy,
  updateAppointmentStatus
);

router.put(
  APPOINMENT_ROUTES.UPDATE,
  authenticateJWT,
  validateSchema(updateAppointmentSchema),
  updateAppointmentPolicy,
  updateAppointment
);

router.get(
  APPOINMENT_ROUTES.GET_BY_PATIENT_ID,
  authenticateJWT,
  appointmentManagers,
  validateSchema(getAppointmentsByEntityIdSchema),
  getAppointmentsByPatientId
);

router.get(
  APPOINMENT_ROUTES.GET_BY_OFFICE_ID,
  authenticateJWT,
  appointmentManagers,
  validateSchema(getAppointmentsByEntityIdSchema),
  getAppointmentsByOfficeId
);
router.get(
  APPOINMENT_ROUTES.GET_BY_PSYCHOLOGIST_ID,
  authenticateJWT,
  validateSchema(getAppointmentsByPsychologistIdSchema),
  psychologistParamPolicy("id"),
  getAppointmentsByPsychologistId
);

router.get(
  APPOINMENT_ROUTES.GET_APPOINTMENTS_LIST,
  authenticateJWT,
  validateSchema(getAppointmentsListSchema),
  psychologistParamPolicy("id"),
  getAppointmentsList
);

export default router;
