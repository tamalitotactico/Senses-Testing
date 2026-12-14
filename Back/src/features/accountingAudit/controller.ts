import { Request, Response, NextFunction } from "express";
import { 
  getCashFlowService, 
  getAccountingAuditLogsService,
  getAccountingAuditLogByIdService,
  getAccountingAuditLogsByEntityService,
  getAccountingAuditLogsByUserService,
} from "./service";

export const getCashFlow = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getCashFlowService(req.query as any);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getAccountingAuditLogs = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getAccountingAuditLogsService(req.query as any);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getAccountingAuditLogById = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const result = await getAccountingAuditLogByIdService(id);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getAccountingAuditLogsByEntity = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { entityType, entityId } = req.params;
    const result = await getAccountingAuditLogsByEntityService(entityType, entityId);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getAccountingAuditLogsByUser = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = req.params;
    const result = await getAccountingAuditLogsByUserService(userId, req.query as any);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};
