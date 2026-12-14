import { Request, Response, NextFunction } from "express";
import {
  getAccountingExpensesService,
  getAccountingExpenseByIdService,
  createAccountingExpenseService,
  updateAccountingExpenseService,
  updateAccountingExpenseStatusService,
  deleteAccountingExpenseService,
} from "./service";
import { RoleType } from "@prisma/client";
import { hasAnyRole } from "../../common/middlewares/requireRole";
import { getAccountingExpensesPaginatedSchema } from "./schema";

export const getAccountingExpenses = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Express keeps query parameters as strings; use Zod's converted dates.
    const { query } = getAccountingExpensesPaginatedSchema.parse({ query: req.query });
    const ownExpensesOnly = hasAnyRole(req.authUser!.roles, [
      RoleType.ADMISSION,
    ]);
    const result = await getAccountingExpensesService(
      query,
      ownExpensesOnly ? req.authUser!.userId : undefined
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getAccountingExpenseById = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const result = await getAccountingExpenseByIdService(id);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const createAccountingExpense = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const registeredById = req.authUser!.userId;
    const isAdmission = hasAnyRole(req.authUser!.roles, [RoleType.ADMISSION]);
    const result = await createAccountingExpenseService(registeredById, {
      ...req.body,
      ...(isAdmission ? { responsibleId: registeredById } : {}),
    });
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const updateAccountingExpense = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const result = await updateAccountingExpenseService(id, req.body);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const updateAccountingExpenseStatus = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const reviewerId = req.authUser!.userId;
    const result = await updateAccountingExpenseStatusService(id, reviewerId, req.body);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const deleteAccountingExpense = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    await deleteAccountingExpenseService(id);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
};
