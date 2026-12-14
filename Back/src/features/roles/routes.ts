import express from "express";
import { getAllRoles } from "./controller";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { requireRole } from "../../common/middlewares/requireRole";
import { PEOPLE_MANAGERS } from "../../common/auth/roleAccess";

const ROLES_ROUTES = {
  GET_ALL: "/roles",
};

const router = express.Router();

router.get(
  ROLES_ROUTES.GET_ALL,
  authenticateJWT,
  requireRole(...PEOPLE_MANAGERS),
  getAllRoles
);

export default router;
