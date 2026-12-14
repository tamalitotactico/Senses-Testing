import express from "express";
import {
  getAllOfficesPaginated,
  getOfficeById,
  updateOffice,
  createOffice,
  getAvailableOfficesByDateAndName,
  getAllOfficesSearch,
} from "./controller";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { validateSchema } from "../../common/middlewares/validateSchema";
import { RoleType } from "@prisma/client";
import { requireRole } from "../../common/middlewares/requireRole";
import {
  getAllOfficesPaginatedSchema,
  getOfficeByIdSchema,
  updateOfficeSchema,
  createOfficeSchema,
  getAvailableOfficesByDateAndNameSchema,
  getAllOfficesSearchSchema,
} from "./schema";

const OFFICE_ROUTES = {
  GET_ALL: "/offices",
  SEARCH: "/offices/search",
  SEARCH_ALL: "/offices/search-all",
  GET_BY_ID: "/offices/:id",
  UPDATE: "/offices/:id",
  CREATE: "/offices",
};

const router = express.Router();
const officeReaders = requireRole(
  RoleType.ADMIN,
  RoleType.ADMISSION,
  RoleType.PSYCHOLOGIST,
  RoleType.INTERNAL
);
const officeManagers = requireRole(RoleType.ADMIN);

router.get(
  OFFICE_ROUTES.GET_ALL,
  authenticateJWT,
  officeReaders,
  validateSchema(getAllOfficesPaginatedSchema),
  getAllOfficesPaginated
);

router.get(
  OFFICE_ROUTES.SEARCH,
  authenticateJWT,
  officeReaders,
  validateSchema(getAvailableOfficesByDateAndNameSchema),
  getAvailableOfficesByDateAndName
);

router.get(
  OFFICE_ROUTES.SEARCH_ALL,
  authenticateJWT,
  requireRole(RoleType.ADMIN, RoleType.ADMISSION, RoleType.PSYCHOLOGIST, RoleType.INTERNAL, RoleType.HR),
  validateSchema(getAllOfficesSearchSchema),
  getAllOfficesSearch
);

router.get(
  OFFICE_ROUTES.GET_BY_ID,
  authenticateJWT,
  officeReaders,
  validateSchema(getOfficeByIdSchema),
  getOfficeById
);

router.put(
  OFFICE_ROUTES.UPDATE,
  authenticateJWT,
  officeManagers,
  validateSchema(updateOfficeSchema),
  updateOffice
);

router.post(
  OFFICE_ROUTES.CREATE,
  authenticateJWT,
  officeManagers,
  validateSchema(createOfficeSchema),
  createOffice
);

export default router;
