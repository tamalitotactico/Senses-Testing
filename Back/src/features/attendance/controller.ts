import { Request, Response, NextFunction } from "express";
import {
  punchService,
  undoPunchService,
  getTodayAttendanceService,
  getAttendanceRecordsService,
  createManualPunchService,
  voidPunchService,
  getAttendanceDaysService,
  justifyAttendanceDayService,
  getAttendanceReportService,
  exportAttendanceReportService,
  getMyAttendanceService,
  getPolicyService,
  updatePolicyService,
  getNonWorkingDaysService,
  createNonWorkingDayService,
  deleteNonWorkingDayService,
  recalculateUserDayService,
  closeAttendanceDayForAllUsersService,
} from "./service";
import {
  getTodayAttendanceSchema,
  getAttendanceRecordsSchema,
  getAttendanceDaysSchema,
  getAttendanceReportSchema,
  exportAttendanceReportSchema,
  getMyAttendanceSchema,
} from "./schema";

export const punch = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const operatorUserId = req.authUser!.userId;
    const result = await punchService(req.body, operatorUserId);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const undoPunch = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const operatorUserId = req.authUser!.userId;
    const result = await undoPunchService(id, operatorUserId);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getTodayAttendance = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const query = getTodayAttendanceSchema.shape.query.parse(req.query);
    const result = await getTodayAttendanceService(query, req.authUser);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getAttendanceRecords = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const query = getAttendanceRecordsSchema.shape.query.parse(req.query);
    const result = await getAttendanceRecordsService(query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const createManualPunch = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const operatorUserId = req.authUser!.userId;
    const result = await createManualPunchService(req.body, operatorUserId);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const voidPunch = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    const operatorUserId = req.authUser!.userId;
    const result = await voidPunchService(id, reason, operatorUserId);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getAttendanceDays = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const query = getAttendanceDaysSchema.shape.query.parse(req.query);
    const result = await getAttendanceDaysService(query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const justifyAttendanceDay = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { justification } = req.body;
    const operatorUserId = req.authUser!.userId;
    const result = await justifyAttendanceDayService(id, justification, operatorUserId);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const recalculateDay = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { date, userId } = req.body;
    if (userId) {
      const day = await recalculateUserDayService(userId, date, false);
      res.status(200).json({ message: "Día recalculado exitosamente", day });
    } else {
      const results = await closeAttendanceDayForAllUsersService(date);
      res.status(200).json({ message: `Cierre de día procesado para ${results.processed} colaboradores`, results });
    }
  } catch (error) {
    next(error);
  }
};

export const getAttendanceReport = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const query = getAttendanceReportSchema.shape.query.parse(req.query);
    const result = await getAttendanceReportService(query.month, query.userId);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const exportAttendanceReport = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const query = exportAttendanceReportSchema.shape.query.parse(req.query);
    const result = await exportAttendanceReportService(query.month, query.format ?? "xlsx", query.userId);
    const contentType =
      result.format === "pdf"
        ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
    res.setHeader("Content-Length", result.buffer.length);
    res.status(200).send(result.buffer);
  } catch (error) {
    next(error);
  }
};

export const getMyAttendance = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.authUser!.userId;
    const query = getMyAttendanceSchema.shape.query.parse(req.query);
    const result = await getMyAttendanceService(userId, query.month);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getPolicy = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getPolicyService();
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const updatePolicy = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await updatePolicyService(req.body);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getNonWorkingDays = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getNonWorkingDaysService();
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const createNonWorkingDay = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await createNonWorkingDayService(req.body);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const deleteNonWorkingDay = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const result = await deleteNonWorkingDayService(id);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};
