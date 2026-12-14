import express from "express";
import {
  createLocation,
  getAllLocations,
  getAllLocationsSearch,
  getLocationById,
  updateLocation,
} from "./controller";
import { validateSchema } from "../../common/middlewares/validateSchema";
import {
  createLocationSchema,
  getAllLocationsSchema,
  getAllLocationsSearchSchema,
  getLocationByIdSchema,
  updateLocationSchema,
} from "./schema";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { RoleType } from "@prisma/client";
import { requireRole } from "../../common/middlewares/requireRole";

const LOCATION_ROUTES = {
  SEARCH: "/locations/search",
  GET_ALL: "/locations", // HC-204
  GET_BY_ID: "/locations/:id", // HC-211
  UPDATE: "/locations/:id", // HC-216
  CREATE: "/locations", // HC-205
};

const router = express.Router();
const locationReaders = requireRole(
  RoleType.ADMIN,
  RoleType.ADMISSION,
  RoleType.PSYCHOLOGIST,
  RoleType.INTERNAL,
  RoleType.HR
);
const locationManagers = requireRole(RoleType.ADMIN);

router.get(
  LOCATION_ROUTES.SEARCH,
  authenticateJWT,
  locationReaders,
  validateSchema(getAllLocationsSearchSchema),
  getAllLocationsSearch
);

router.get(
  LOCATION_ROUTES.GET_ALL,
  authenticateJWT,
  locationReaders,
  validateSchema(getAllLocationsSchema),
  getAllLocations
);

router.get(
  LOCATION_ROUTES.GET_BY_ID,
  authenticateJWT,
  locationReaders,
  validateSchema(getLocationByIdSchema),
  getLocationById
);

router.put(
  LOCATION_ROUTES.UPDATE,
  authenticateJWT,
  locationManagers,
  validateSchema(updateLocationSchema),
  updateLocation
);
router.post(
  LOCATION_ROUTES.CREATE,
  authenticateJWT,
  locationManagers,
  validateSchema(createLocationSchema),
  createLocation
);

export default router;
