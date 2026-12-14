import express from "express";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { requireRole } from "../../common/middlewares/requireRole";
import {
  INVENTORY_OPERATORS,
  INVENTORY_READERS,
} from "../../common/auth/roleAccess";
import { validateSchema } from "../../common/middlewares/validateSchema";
import { 
  getAllItemInstancesSchema,
  getItemInstanceByIdSchema,
  createItemInstanceSchema,
  updateItemInstanceSchema, 
} from "./schema";
import { 
  getAllItemInstances,
  getItemInstanceById,
  createItemInstance,
  updateItemInstance, 
} from "./controller";

const ITEM_INSTANCE_ROUTES = {
  GET_ALL: "/item-instances",
  GET_BY_ID: "/item-instances/:id",
  CREATE: "/item-instances",
  UPDATE: "/item-instances/:id",
};

const router = express.Router();
router.use(authenticateJWT);

router.get(
  ITEM_INSTANCE_ROUTES.GET_ALL,
  requireRole(...INVENTORY_READERS),
  validateSchema(getAllItemInstancesSchema),
  getAllItemInstances
);

router.get(
  ITEM_INSTANCE_ROUTES.GET_BY_ID,
  requireRole(...INVENTORY_READERS),
  validateSchema(getItemInstanceByIdSchema),
  getItemInstanceById
);

router.post(
  ITEM_INSTANCE_ROUTES.CREATE,
  requireRole(...INVENTORY_OPERATORS),
  validateSchema(createItemInstanceSchema),
  createItemInstance
);

router.put(
  ITEM_INSTANCE_ROUTES.UPDATE,
  requireRole(...INVENTORY_OPERATORS),
  validateSchema(updateItemInstanceSchema),
  updateItemInstance
);

export default router;
