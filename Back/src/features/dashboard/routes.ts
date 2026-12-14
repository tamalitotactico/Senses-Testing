import express from "express";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { RoleType } from "@prisma/client";
import { requireRole } from "../../common/middlewares/requireRole";
import { validateSchema } from "../../common/middlewares/validateSchema";
import { dashboardQuerySchema, dashboardRangeQuerySchema } from "./schema";
import { getAppointmentsCountByWeekday, getPatientsCountByAgeGroups, getPsychologistsWithPatientCount, getTotalActiveInternals, getTotalHoursThisMonth, getTotalParticularCases, getTotalPatients, getTotalPsychologists, getTotalSocialCases, getTotalSocialCasesThisMonth } from "./controller";

const DASHBOARD_ROUTES = {
  GET_NUMBER_PSYCHOLOGISTS: "/dashboard/psychologists",
  GET_NUMBER_PATIENTS: "/dashboard/patients",
  GET_NUMBER_TOTAL_HOURS_PER_MONTH: "/dashboard/total-hours",
  GET_NUMBER_SOCIAL_CASES_PER_MONTH: "/dashboard/social-cases-month",
  GET_NUMBER_ACTIVE_INTERNALS: "/dashboard/active-internals",

  GET_TOTAL_SOCIAL_CASES: "/dashboard/social-cases",
  GET_TOTAL_PARTICULAR_CASES: "/dashboard/particular-cases",
  GET_PATIENTS_PER_AGE_GROUPS: "/dashboard/patients-age-groups",

  GET_PSYCHOLOGISTS_WITH_PATIENTS: "/dashboard/psychologists-with-patients",
  GET_APPOINTMENTS_BY_WEEKDAY: "/dashboard/appointments-by-weekday",
};

const router = express.Router();
const requireAdmin = requireRole(RoleType.ADMIN);
// HU29: filtro opcional por sede (?locationId=<uuid>)
const byLocation = validateSchema(dashboardQuerySchema);
const byLocationAndRange = validateSchema(dashboardRangeQuerySchema);

router.get(DASHBOARD_ROUTES.GET_NUMBER_PSYCHOLOGISTS, authenticateJWT, requireAdmin, byLocation, getTotalPsychologists);
router.get(DASHBOARD_ROUTES.GET_NUMBER_PATIENTS, authenticateJWT, requireAdmin, byLocation, getTotalPatients);
router.get(DASHBOARD_ROUTES.GET_NUMBER_TOTAL_HOURS_PER_MONTH, authenticateJWT, requireAdmin, byLocation, getTotalHoursThisMonth);
router.get(DASHBOARD_ROUTES.GET_NUMBER_SOCIAL_CASES_PER_MONTH, authenticateJWT, requireAdmin, byLocation, getTotalSocialCasesThisMonth);
router.get(DASHBOARD_ROUTES.GET_NUMBER_ACTIVE_INTERNALS, authenticateJWT, requireAdmin, byLocation, getTotalActiveInternals);
router.get(DASHBOARD_ROUTES.GET_TOTAL_SOCIAL_CASES, authenticateJWT, requireAdmin, byLocation, getTotalSocialCases);
router.get(DASHBOARD_ROUTES.GET_TOTAL_PARTICULAR_CASES, authenticateJWT, requireAdmin, byLocation, getTotalParticularCases);
router.get(DASHBOARD_ROUTES.GET_PATIENTS_PER_AGE_GROUPS, authenticateJWT, requireAdmin, byLocation, getPatientsCountByAgeGroups);
router.get(DASHBOARD_ROUTES.GET_PSYCHOLOGISTS_WITH_PATIENTS, authenticateJWT, requireAdmin, byLocationAndRange, getPsychologistsWithPatientCount);
router.get(DASHBOARD_ROUTES.GET_APPOINTMENTS_BY_WEEKDAY, authenticateJWT, requireAdmin, byLocationAndRange, getAppointmentsCountByWeekday);

export default router;
