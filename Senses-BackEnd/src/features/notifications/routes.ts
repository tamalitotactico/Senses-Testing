import express from "express";
import { getNotifications, markAsRead, markAllAsRead, updateNotification, deleteNotification, createNotification } from "./controller";
import { validateSchema } from "../../common/middlewares/validateSchema";
import { getNotificationsPaginatedSchema, markAsReadSchema, updateNotificationSchema, deleteNotificationSchema, createNotificationSchema } from "./schema";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";

const router = express.Router();

router.get(
  "/notifications",
  authenticateJWT,
  validateSchema(getNotificationsPaginatedSchema),
  getNotifications
);

router.patch(
  "/notifications/read-all",
  authenticateJWT,
  markAllAsRead
);

router.patch(
  "/notifications/:id/read",
  authenticateJWT,
  validateSchema(markAsReadSchema),
  markAsRead
);

router.put(
  "/notifications/:id",
  authenticateJWT,
  validateSchema(updateNotificationSchema),
  updateNotification
);

router.delete(
  "/notifications/:id",
  authenticateJWT,
  validateSchema(deleteNotificationSchema),
  deleteNotification
);

router.post(
  "/notifications",
  authenticateJWT,
  validateSchema(createNotificationSchema),
  createNotification
);

export default router;
