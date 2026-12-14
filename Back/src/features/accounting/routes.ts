import express from "express";
import { RoleType } from "@prisma/client";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { requireRole } from "../../common/middlewares/requireRole";
import {
  INCOME_OPERATORS,
  FINANCIAL_READERS,
  RECEIPT_CHANGE_REQUESTERS,
  INCOME_CHANGE_REVIEWERS,
} from "../../common/auth/roleAccess";
import { validateSchema } from "../../common/middlewares/validateSchema";
import {
  configureAppointmentBilling,
  createAccountingService,
  createIncome,
  createIncomeChangeRequest,
  downloadIncomeReceipt,
  getAccountingBalance,
  getPatientBillingContext,
  getDailyIncomeRegister,
  getAppointmentPaymentSummary,
  getIncomeById,
  listIncomeChangeRequests,
  listAccountingServices,
  listIncomes,
  reviewIncomeChangeRequest,
  generateMonthlyClose,
  approveMonthlyClose,
  getMonthlyCloseById,
  listMonthlyCloses,
  closeMonthlyClose,
} from "./controller";
import {
  accountingIdSchema,
  accountingBalanceSchema,
  configureAppointmentBillingSchema,
  createAccountingServiceSchema,
  createIncomeChangeRequestSchema,
  createIncomeSchema,
  dailyIncomeRegisterSchema,
  listAccountingServicesSchema,
  listIncomesSchema,
  listIncomeChangeRequestsSchema,
  reviewIncomeChangeRequestSchema,
  generateMonthlyCloseSchema,
  listMonthlyClosesSchema,
} from "./schema";

const router = express.Router();

const accountingReaders = requireRole(...FINANCIAL_READERS);
const accountingOperators = requireRole(...INCOME_OPERATORS);
const receiptChangeRequesters = requireRole(...RECEIPT_CHANGE_REQUESTERS);
const incomeChangeReviewers = requireRole(...INCOME_CHANGE_REVIEWERS);

router.get(
  "/accounting/patients/:id/billing-context",
  authenticateJWT,
  accountingReaders,
  validateSchema(accountingIdSchema),
  getPatientBillingContext
);

router.get(
  "/accounting/balance",
  authenticateJWT,
  requireRole(RoleType.ADMIN),
  validateSchema(accountingBalanceSchema),
  getAccountingBalance
);

router.get(
  "/accounting/services",
  authenticateJWT,
  accountingReaders,
  validateSchema(listAccountingServicesSchema),
  listAccountingServices
);

router.post(
  "/accounting/services",
  authenticateJWT,
  requireRole(RoleType.ADMIN),
  validateSchema(createAccountingServiceSchema),
  createAccountingService
);

router.put(
  "/accounting/appointments/:id/billing",
  authenticateJWT,
  accountingOperators,
  validateSchema(configureAppointmentBillingSchema),
  configureAppointmentBilling
);

router.get(
  "/accounting/income-change-requests",
  authenticateJWT,
  accountingReaders,
  validateSchema(listIncomeChangeRequestsSchema),
  listIncomeChangeRequests
);

router.get(
  "/accounting/appointments/:id/payment-summary",
  authenticateJWT,
  accountingReaders,
  validateSchema(accountingIdSchema),
  getAppointmentPaymentSummary
);

router.get(
  "/accounting/incomes",
  authenticateJWT,
  accountingReaders,
  validateSchema(listIncomesSchema),
  listIncomes
);

router.post(
  "/accounting/incomes",
  authenticateJWT,
  accountingOperators,
  validateSchema(createIncomeSchema),
  createIncome
);

router.get(
  "/accounting/incomes/daily-register",
  authenticateJWT,
  accountingReaders,
  validateSchema(dailyIncomeRegisterSchema),
  getDailyIncomeRegister
);

router.get(
  "/accounting/incomes/:id/receipt.pdf",
  authenticateJWT,
  accountingReaders,
  validateSchema(accountingIdSchema),
  downloadIncomeReceipt
);

router.post(
  "/accounting/incomes/:id/change-requests",
  authenticateJWT,
  receiptChangeRequesters,
  validateSchema(createIncomeChangeRequestSchema),
  createIncomeChangeRequest
);

router.get(
  "/accounting/incomes/:id",
  authenticateJWT,
  accountingReaders,
  validateSchema(accountingIdSchema),
  getIncomeById
);

router.put(
  "/accounting/income-change-requests/:id/review",
  authenticateJWT,
  incomeChangeReviewers,
  validateSchema(reviewIncomeChangeRequestSchema),
  reviewIncomeChangeRequest
);

router.post(
  "/accounting/monthly-closes",
  authenticateJWT,
  requireRole(RoleType.ADMIN),
  validateSchema(generateMonthlyCloseSchema),
  generateMonthlyClose
);

router.post(
  "/accounting/monthly-closes/:id/approve",
  authenticateJWT,
  requireRole(RoleType.ADMIN),
  validateSchema(accountingIdSchema),
  approveMonthlyClose
);

router.post(
  "/accounting/monthly-closes/:id/close",
  authenticateJWT,
  requireRole(RoleType.ADMIN),
  validateSchema(accountingIdSchema),
  closeMonthlyClose
);

router.get(
  "/accounting/monthly-closes",
  authenticateJWT,
  requireRole(RoleType.ADMIN),
  validateSchema(listMonthlyClosesSchema),
  listMonthlyCloses
);

router.get(
  "/accounting/monthly-closes/:id",
  authenticateJWT,
  requireRole(RoleType.ADMIN),
  validateSchema(accountingIdSchema),
  getMonthlyCloseById
);

export default router;
