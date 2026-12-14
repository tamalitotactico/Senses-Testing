import { NextFunction, Request, Response } from "express";
import { AppError } from "../../common/utils";
import { listMonthlyClosesSchema } from "./schema";
import type {
  AccountingBalanceInput,
  ConfigureAppointmentBillingInput,
  CreateIncomeChangeRequestInput,
  DailyIncomeRegisterInput,
  ListIncomesInput,
  ListIncomeChangeRequestsInput,
  ReviewIncomeChangeRequestInput,
} from "./schema";
import {
  configureAppointmentBillingService,
  createAccountingServiceService,
  createIncomeChangeRequestService,
  createIncomeService,
  generateIncomeReceiptPdfService,
  getAccountingBalanceService,
  getPatientBillingContextService,
  getDailyIncomeRegisterService,
  getAppointmentPaymentSummaryService,
  getIncomeByIdService,
  listAccountingServicesService,
  listIncomeChangeRequestsService,
  listIncomesService,
  reviewIncomeChangeRequestService,
} from "./service";

const getAuthenticatedUserId = (req: Request) => {
  const userId = req.authUser?.userId;
  if (!userId) {
    throw new AppError("Usuario no autenticado", 401);
  }
  return userId as string;
};

export const getPatientBillingContext = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await getPatientBillingContextService(String(req.params.id)));
  } catch (error) { next(error); }
};

export const createAccountingService = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await createAccountingServiceService(req.body);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const listAccountingServices = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await listAccountingServicesService(
      req.query.includeInactive === "true"
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const configureAppointmentBilling = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await configureAppointmentBillingService(
      {
        params: req.params,
        body: req.body,
      } as ConfigureAppointmentBillingInput,
      getAuthenticatedUserId(req)
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const createIncome = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await createIncomeService(
      req.body,
      getAuthenticatedUserId(req)
    );
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const getAccountingBalance = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await getAccountingBalanceService(
      req.query as unknown as AccountingBalanceInput
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const listIncomes = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await listIncomesService(
      req.query as unknown as ListIncomesInput
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getIncomeById = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await getIncomeByIdService(req.params.id);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getDailyIncomeRegister = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await getDailyIncomeRegisterService(
      req.query as DailyIncomeRegisterInput
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const downloadIncomeReceipt = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { buffer, filename } = await generateIncomeReceiptPdfService(
      req.params.id
    );
    res
      .status(200)
      .set({
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": buffer.length.toString(),
      })
      .send(buffer);
  } catch (error) {
    next(error);
  }
};

export const getAppointmentPaymentSummary = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await getAppointmentPaymentSummaryService(req.params.id);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const listIncomeChangeRequests = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await listIncomeChangeRequestsService(
      req.query as unknown as ListIncomeChangeRequestsInput
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const createIncomeChangeRequest = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await createIncomeChangeRequestService(
      {
        params: req.params,
        body: req.body,
      } as CreateIncomeChangeRequestInput,
      getAuthenticatedUserId(req)
    );
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const reviewIncomeChangeRequest = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await reviewIncomeChangeRequestService(
      {
        params: req.params,
        body: req.body,
      } as ReviewIncomeChangeRequestInput,
      getAuthenticatedUserId(req)
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

import { generateMonthlyCloseService } from "./monthlyClose";
import type { GenerateMonthlyCloseInput } from "./schema";

export const generateMonthlyClose = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { year, month } = req.body as GenerateMonthlyCloseInput;
    const submittedById = getAuthenticatedUserId(req);
    const result = await generateMonthlyCloseService(year, month, submittedById);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

import { approveMonthlyCloseService } from "./monthlyClose";

export const approveMonthlyClose = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const id = req.params.id;
    const reviewedById = getAuthenticatedUserId(req);
    const result = await approveMonthlyCloseService(id, reviewedById);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

import { getMonthlyCloseByIdService, listMonthlyClosesService, closeMonthlyCloseService } from "./monthlyClose";

export const getMonthlyCloseById = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await getMonthlyCloseByIdService(req.params.id);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const listMonthlyCloses = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { query } = listMonthlyClosesSchema.parse({ query: req.query });
    const result = await listMonthlyClosesService(query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const closeMonthlyClose = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const id = req.params.id;
    const closedById = getAuthenticatedUserId(req);
    const result = await closeMonthlyCloseService(id, closedById);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};
