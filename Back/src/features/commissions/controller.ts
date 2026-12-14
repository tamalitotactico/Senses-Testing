import { Request, Response, NextFunction } from "express";
import { 
  setCommissionRateService, 
  getCommissionRatesService,
  getActiveCommissionRatesService,
  getCommissionsService,
  getPsychologistCommissionsService,
  payCommissionService,
} from "./service";
import { getCommissionsReportService } from "./report";
import { getCommissionsReportDetailsService } from "./details";

export const setCommissionRate = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const configuredById = req.authUser!.userId;
    const result = await setCommissionRateService(configuredById, req.body);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const getCommissionRates = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { psychologistId } = req.params;
    const result = await getCommissionRatesService(psychologistId);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getActiveRates = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getActiveCommissionRatesService(req.query as any);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getCommissions = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getCommissionsService(req.query as any);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getPsychologistCommissions = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { psychologistId } = req.params;
    const { status } = req.query;
    const result = await getPsychologistCommissionsService(psychologistId, status as string);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const payCommission = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const paidById = req.authUser!.userId;
    const result = await payCommissionService(id, paidById);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getCommissionsReport = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getCommissionsReportService(req.query as any);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getCommissionsReportDetails = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getCommissionsReportDetailsService(req.query as any);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

