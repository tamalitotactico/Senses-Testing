import express from "express";
import { 
  setCommissionRate, 
  getCommissionRates,
  getActiveRates,
  getCommissions,
  getPsychologistCommissions,
  payCommission,
  getCommissionsReport,
  getCommissionsReportDetails,
} from "./controller";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { requireRole } from "../../common/middlewares/requireRole";
import {
  COMMISSION_MANAGERS,
  COMMISSION_READERS,
} from "../../common/auth/roleAccess";
import { validateSchema } from "../../common/middlewares/validateSchema";
import { 
  setCommissionRateSchema,
  getActiveRatesPaginatedSchema,
  getCommissionsPaginatedSchema,
  getPsychologistCommissionsSchema,
  markCommissionAsPaidSchema,
  getCommissionsReportSchema,
  getCommissionsReportDetailsSchema,
} from "./schema";

const router = express.Router();
router.use(authenticateJWT);

router.get(
  "/rates",
  requireRole(...COMMISSION_READERS),
  validateSchema(getActiveRatesPaginatedSchema),
  getActiveRates
);

router.post(
  "/rates",
  requireRole(...COMMISSION_MANAGERS),
  validateSchema(setCommissionRateSchema),
  setCommissionRate
);

router.get(
  "/report",
  requireRole(...COMMISSION_READERS),
  validateSchema(getCommissionsReportSchema),
  getCommissionsReport
);

router.get(
  "/report/details",
  requireRole(...COMMISSION_READERS),
  validateSchema(getCommissionsReportDetailsSchema),
  getCommissionsReportDetails
);

router.get(
  "/rates/:psychologistId",
  requireRole(...COMMISSION_READERS),
  getCommissionRates
);

router.get(
  "/",
  requireRole(...COMMISSION_READERS),
  validateSchema(getCommissionsPaginatedSchema),
  getCommissions
);

router.get(
  "/psychologist/:psychologistId",
  requireRole(...COMMISSION_READERS),
  validateSchema(getPsychologistCommissionsSchema),
  getPsychologistCommissions
);

router.patch(
  "/:id/pay",
  requireRole(...COMMISSION_MANAGERS),
  validateSchema(markCommissionAsPaidSchema),
  payCommission
);

export { router as CommissionRouter };
