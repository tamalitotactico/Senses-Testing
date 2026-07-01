import { Request, Response, NextFunction } from "express";
import {
  getNotificationsService,
  markNotificationAsReadService,
  markAllNotificationsAsReadService,
  updateNotificationService,
  deleteNotificationService,
  createNotificationService,
} from "./service";

export const getNotifications = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.authUser?.userId || req.authUser?.id;
    const result = await getNotificationsService(userId, req.query as any);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const markAsRead = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.authUser?.userId || req.authUser?.id;
    const { id } = req.params;
    const result = await markNotificationAsReadService(userId, id);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const markAllAsRead = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.authUser?.userId || req.authUser?.id;
    await markAllNotificationsAsReadService(userId);
    res.status(200).json({ message: "Todas las notificaciones marcadas como leídas" });
  } catch (error) {
    next(error);
  }
};

export const updateNotification = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.authUser?.userId || req.authUser?.id;
    const { id } = req.params;
    const result = await updateNotificationService(userId, id, req.body);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const deleteNotification = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.authUser?.userId || req.authUser?.id;
    const { id } = req.params;
    await deleteNotificationService(userId, id);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
};

export const createNotification = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await createNotificationService(req.body);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};
