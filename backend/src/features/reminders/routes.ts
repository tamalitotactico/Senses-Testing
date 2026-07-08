import express from "express";
import {
  createReminder,
  updateReminder,
  getAllReminders,
  deleteReminder,
} from "./controller";
import { validateSchema } from "../../common/middlewares/validateSchema";
import {
  createReminderSchema,
  updateReminderSchema,
  getRemindersPaginatedSchema,
  deleteReminderSchema,
} from "./schema";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { requireRole } from "../../common/middlewares/requireRole";

const REMINDER_ROUTES = {
  CREATE: "/admin/reminders",
  GET_ALL: "/admin/reminders",
  UPDATE: "/admin/reminders/:id",
  DELETE: "/admin/reminders/:id",
};

const router = express.Router();

router.post(
  REMINDER_ROUTES.CREATE,
  authenticateJWT,
  requireRole("ADMIN"),
  validateSchema(createReminderSchema),
  createReminder
);

router.get(
  REMINDER_ROUTES.GET_ALL,
  authenticateJWT,
  requireRole("ADMIN"),
  validateSchema(getRemindersPaginatedSchema),
  getAllReminders
);

router.put(
  REMINDER_ROUTES.UPDATE,
  authenticateJWT,
  requireRole("ADMIN"),
  validateSchema(updateReminderSchema),
  updateReminder
);

router.delete(
  REMINDER_ROUTES.DELETE,
  authenticateJWT,
  requireRole("ADMIN"),
  validateSchema(deleteReminderSchema),
  deleteReminder
);

export default router;
