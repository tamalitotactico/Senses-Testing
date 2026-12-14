import { Request, Response, NextFunction } from "express";
import { 
  createWorkScheduleService,
  getAllWorkSchedulesService,
  getWorkScheduleByIdService,
  getWorkSchedulesByUserIdService,
  updateWorkScheduleService,
  getConsolidatedDailyMatrixService,
  getConsolidatedWeeklyMatrixService,
  getConsolidatedMatrixFiltersService,
  getOfficeDailyDetailService,
  exportConsolidatedDailyMatrixService, 
} from "./service";

export const createWorkSchedule = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await createWorkScheduleService(req.body);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}; 

export const getAllWorkSchedules = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { page = 1, take = 10 } = req.query;

    const queryParams = {
      page: Number(page),
      take: Number(take),
    };

    const result = await getAllWorkSchedulesService(queryParams);

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getWorkScheduleById = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;

    const result = await getWorkScheduleByIdService({ id });

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getWorkSchedulesByUserId = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const { page = 1, take = 10 } = req.query;

    const queryParams = {
      page: Number(page),
      take: Number(take),
    };

    const result = await getWorkSchedulesByUserIdService({
      params: { id },
      query: queryParams,
    });

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const updateWorkSchedule = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const result = await updateWorkScheduleService({
      params: { id },
      body: req.body,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};


export const getConsolidatedDailyMatrix = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { locationId, date, psychologistId, shift } = req.query;
    const result = await getConsolidatedDailyMatrixService({
      locationId: String(locationId),
      date: String(date),
      psychologistId: psychologistId ? String(psychologistId) : undefined,
      shift: shift ? (String(shift) as any) : undefined,
    });
    res.status(200).json({ status: "success", data: result });
  } catch (error) {
    next(error);
  }
};

export const getConsolidatedWeeklyMatrix = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { locationId, weekStartDate, psychologistId } = req.query;
    const result = await getConsolidatedWeeklyMatrixService({
      locationId: String(locationId),
      weekStartDate: String(weekStartDate),
      psychologistId: psychologistId ? String(psychologistId) : undefined,
    });
    res.status(200).json({ status: "success", data: result });
  } catch (error) {
    next(error);
  }
};

export const getConsolidatedMatrixFilters = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { locationId } = req.query;
    const result = await getConsolidatedMatrixFiltersService({
      locationId: locationId ? String(locationId) : undefined,
    });
    res.status(200).json({ status: "success", data: result });
  } catch (error) {
    next(error);
  }
};

export const getOfficeDailyDetail = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { officeId } = req.params;
    const { date } = req.query;
    const result = await getOfficeDailyDetailService({
      params: { officeId },
      query: { date: String(date) },
    });
    res.status(200).json({ status: "success", data: result });
  } catch (error) {
    next(error);
  }
};

export const exportConsolidatedDailyMatrix = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { locationId, date, psychologistId, shift, format = "xlsx" } = req.query;
    const exportResult = await exportConsolidatedDailyMatrixService({
      locationId: String(locationId),
      date: String(date),
      psychologistId: psychologistId ? String(psychologistId) : undefined,
      shift: shift ? (String(shift) as any) : undefined,
      format: format as any,
    });

    if (exportResult.format === "csv") {
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${exportResult.filename}"`);
      res.status(200).send(exportResult.content);
      return;
    }

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${exportResult.filename}"`);

    await exportResult.workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    next(error);
  }
};
