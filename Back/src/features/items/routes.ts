import express from "express";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { requireRole } from "../../common/middlewares/requireRole";
import {
  INVENTORY_OPERATORS,
  INVENTORY_READERS,
} from "../../common/auth/roleAccess";
import { validateSchema } from "../../common/middlewares/validateSchema";
import { 
  getAllItemsPaginatedSchema,
  getItemByIdSchema,
  createItemSchema,
  updateItemSchema,
  getAllItemsSearchSchema, 
} from "./schema";
import { 
  getAllItemsPaginated,
  getItemById,
  createItem,
  updateItem,
  getAllItemsSearch, 
} from "./controller";

const ITEM_ROUTES = {
  SEARCH: "/items/search",
  GET_ALL: "/items",
  GET_BY_ID: "/items/:id",
  CREATE: "/items",
  UPDATE: "/items/:id",
};

const router = express.Router();
router.use(authenticateJWT);

router.get(
  ITEM_ROUTES.SEARCH,
  requireRole(...INVENTORY_READERS),
  validateSchema(getAllItemsSearchSchema),
  getAllItemsSearch
);

router.get(
  ITEM_ROUTES.GET_ALL,
  requireRole(...INVENTORY_READERS),
  validateSchema(getAllItemsPaginatedSchema),
  getAllItemsPaginated
);

router.get(
  ITEM_ROUTES.GET_BY_ID,
  requireRole(...INVENTORY_READERS),
  validateSchema(getItemByIdSchema),
  getItemById
);

router.post(
  ITEM_ROUTES.CREATE,
  requireRole(...INVENTORY_OPERATORS),
  validateSchema(createItemSchema),
  createItem
);

router.put(
  ITEM_ROUTES.UPDATE,
  requireRole(...INVENTORY_OPERATORS),
  validateSchema(updateItemSchema),
  updateItem
);

export default router;
