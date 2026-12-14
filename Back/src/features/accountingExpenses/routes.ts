import express from "express";
import {
  getAccountingExpenses,
  getAccountingExpenseById,
  createAccountingExpense,
  updateAccountingExpense,
  updateAccountingExpenseStatus,
  deleteAccountingExpense,
} from "./controller";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { RoleType } from "@prisma/client";
import { requireRole } from "../../common/middlewares/requireRole";
import {
  EXPENSE_OPERATORS,
  FINANCIAL_OPERATORS,
  FINANCIAL_READERS,
} from "../../common/auth/roleAccess";
import {
  accountingExpenseByIdPolicy,
  admissionOwnExpensePayloadPolicy,
} from "../../common/middlewares/resourcePolicies";
import { validateSchema } from "../../common/middlewares/validateSchema";
import {
  getAccountingExpensesPaginatedSchema,
  createAccountingExpenseSchema,
  updateAccountingExpenseSchema,
  updateAccountingExpenseStatusSchema,
} from "./schema";

const router = express.Router();
const expenseReaders = requireRole(...FINANCIAL_READERS, RoleType.ADMISSION);
const expenseOperators = requireRole(...EXPENSE_OPERATORS);
const cashierOnly = requireRole(...FINANCIAL_OPERATORS);

router.get(
  "/",
  authenticateJWT,
  expenseReaders,
  validateSchema(getAccountingExpensesPaginatedSchema),
  getAccountingExpenses
);

router.get(
  "/:id",
  authenticateJWT,
  expenseReaders,
  accountingExpenseByIdPolicy,
  getAccountingExpenseById
);

router.post(
  "/",
  authenticateJWT,
  expenseOperators,
  validateSchema(createAccountingExpenseSchema),
  admissionOwnExpensePayloadPolicy,
  createAccountingExpense
);

router.put(
  "/:id",
  authenticateJWT,
  expenseOperators,
  validateSchema(updateAccountingExpenseSchema),
  accountingExpenseByIdPolicy,
  admissionOwnExpensePayloadPolicy,
  updateAccountingExpense
);

router.patch(
  "/:id/status",
  authenticateJWT,
  cashierOnly,
  validateSchema(updateAccountingExpenseStatusSchema),
  updateAccountingExpenseStatus
);

router.delete(
  "/:id",
  authenticateJWT,
  expenseOperators,
  accountingExpenseByIdPolicy,
  deleteAccountingExpense
);

export { router as AccountingExpenseRouter };
