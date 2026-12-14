import { Request, Response, NextFunction } from "express";
import {
  DashboardFilters,
  ensureLocationExists,
  getTotalPsychologistsService,
  getTotalPatientsService,
  getTotalHoursThisMonthService,
  getTotalSocialCasesThisMonthService,
  getTotalActiveInternalsService,
  getTotalParticularCasesService,
  getPatientsCountByAgeGroupsService,
  getTotalSocialCasesService,
  getPsychologistsWithPatientCountService,
  getAppointmentsCountByWeekdayService,
} from "./service";

// HU29: locationId ya validado como UUID por dashboardQuerySchema; aquí se confirma que la sede exista (404).
const getLocationFilter = async (req: Request): Promise<DashboardFilters> => {
  const locationId = req.query.locationId ? String(req.query.locationId) : undefined;
  await ensureLocationExists(locationId);
  return { locationId };
};

const getDateRange = (req: Request) => ({
  from: req.query.from ? new Date(String(req.query.from)) : undefined,
  to: req.query.to ? new Date(String(req.query.to)) : undefined,
});

export const getTotalPsychologists = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getTotalPsychologistsService(await getLocationFilter(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
};

export const getTotalPatients = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getTotalPatientsService(await getLocationFilter(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
};

export const getTotalHoursThisMonth = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getTotalHoursThisMonthService(await getLocationFilter(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
};

export const getTotalSocialCasesThisMonth = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getTotalSocialCasesThisMonthService(await getLocationFilter(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
};

export const getTotalActiveInternals = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getTotalActiveInternalsService(await getLocationFilter(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
};

export const getTotalSocialCases = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getTotalSocialCasesService(await getLocationFilter(req));
    res.json(result);
  } catch (err) { next(err); }
};

export const getTotalParticularCases = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getTotalParticularCasesService(await getLocationFilter(req));
    res.json(result);
  } catch (err) { next(err); }
};

export const getPatientsCountByAgeGroups = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getPatientsCountByAgeGroupsService(await getLocationFilter(req));
    res.json(result);
  } catch (err) { next(err); }
};

export const getPsychologistsWithPatientCount = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // permitir rango desde query (ISO strings) ?from=...&to=...
    const filters = await getLocationFilter(req);
    const result = await getPsychologistsWithPatientCountService({ ...getDateRange(req), ...filters });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

export const getAppointmentsCountByWeekday = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // permitir rango desde query
    const filters = await getLocationFilter(req);
    const result = await getAppointmentsCountByWeekdayService({ ...getDateRange(req), ...filters });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};
