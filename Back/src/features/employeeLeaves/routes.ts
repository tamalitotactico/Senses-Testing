import express from "express";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { requireRole } from "../../common/middlewares/requireRole";
import { PEOPLE_MANAGERS } from "../../common/auth/roleAccess";
import { validateSchema } from "../../common/middlewares/validateSchema";
import {
  createEmployeeLeaveSchema,
  getAllEmployeeLeavesSchema,
  getEmployeeLeaveByIdSchema,
  getEmployeeLeavesByUserIdSchema,
  updateEmployeeLeaveSchema,
  updateEmployeeLeaveStatusSchema,
} from "./schema";
import {
  createEmployeeLeave,
  getAllEmployeeLeaves,
  getEmployeeLeaveById,
  getEmployeeLeavesByUserId,
  updateEmployeeLeave,
  updateEmployeeLeaveStatus,
} from "./controller";

const EMPLOYEE_LEAVE_ROUTES = {
  GET_ALL: "/employee-leaves",
  GET_BY_ID: "/employee-leaves/:id",
  CREATE: "/employee-leaves",
  UPDATE: "/employee-leaves/:id",
  GET_BY_USER_ID: "/employee-leaves/user/:id",
  UPDATE_STATUS: "/employee-leaves/status/:id",

};

const router = express.Router();
router.use("/employee-leaves", authenticateJWT, requireRole(...PEOPLE_MANAGERS));

router.get(
  EMPLOYEE_LEAVE_ROUTES.GET_ALL,
  validateSchema(getAllEmployeeLeavesSchema),
  getAllEmployeeLeaves
);

router.get(
  EMPLOYEE_LEAVE_ROUTES.GET_BY_ID,
  validateSchema(getEmployeeLeaveByIdSchema),
  getEmployeeLeaveById
);

router.post(
  EMPLOYEE_LEAVE_ROUTES.CREATE,
  validateSchema(createEmployeeLeaveSchema),
  createEmployeeLeave
);

router.put(
  EMPLOYEE_LEAVE_ROUTES.UPDATE_STATUS,
  validateSchema(updateEmployeeLeaveStatusSchema),
  updateEmployeeLeaveStatus
);

router.put(
  EMPLOYEE_LEAVE_ROUTES.UPDATE,
  validateSchema(updateEmployeeLeaveSchema),
  updateEmployeeLeave
);

router.get(
  EMPLOYEE_LEAVE_ROUTES.GET_BY_USER_ID,
  validateSchema(getEmployeeLeavesByUserIdSchema),
  getEmployeeLeavesByUserId
);

export default router;
