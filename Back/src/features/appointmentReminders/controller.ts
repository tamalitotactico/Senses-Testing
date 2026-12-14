import { Request, Response, NextFunction } from "express";
import { listAppointmentRemindersQuery } from "./schema";
import { listAppointmentReminders } from "./service";

export async function getAppointmentReminders(req: Request, res: Response, next: NextFunction) {
  res.set("Cache-Control", "no-store");
  try {
    const query = listAppointmentRemindersQuery.parse(req.query);
    res.json(await listAppointmentReminders(query));
  } catch (error) { next(error); }
}
