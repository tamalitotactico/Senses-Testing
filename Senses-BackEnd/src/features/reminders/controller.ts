import { Request, Response, NextFunction } from "express";
import {
  createReminderService,
  getAllRemindersService,
  updateReminderService,
  deleteReminderService,
} from "./service";

export const createReminder = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const createdById = req.authUser?.userId || req.authUser?.id;
    const result = await createReminderService(req.body, createdById);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const updateReminder = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const result = await updateReminderService(id, req.body);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getAllReminders = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await getAllRemindersService(req.query as any);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const deleteReminder = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    await deleteReminderService(id);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
};
