import express from "express";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import * as controller from "./controller";
import { requireRole } from "../../common/middlewares/requireRole";
import {
  INVENTORY_OPERATORS,
  INVENTORY_READERS,
} from "../../common/auth/roleAccess";

const router = express.Router();

const inventoryReaders = requireRole(...INVENTORY_READERS);
const inventoryOperators = requireRole(...INVENTORY_OPERATORS);

// CATEGORIES
router.get("/categories", authenticateJWT, inventoryReaders, controller.getCategories);
router.post("/categories", authenticateJWT, inventoryOperators, controller.createCategory);
router.put("/categories/:id", authenticateJWT, inventoryOperators, controller.updateCategory);
router.delete("/categories/:id", authenticateJWT, inventoryOperators, controller.deleteCategory);

// INVENTORY ITEMS
router.get("/items", authenticateJWT, inventoryReaders, controller.getInventoryItems);
router.get("/items/inactive", authenticateJWT, inventoryReaders, controller.getInactiveInventoryItems);
router.get("/items/:id", authenticateJWT, inventoryReaders, controller.getInventoryItemById);
router.post("/items", authenticateJWT, inventoryOperators, controller.createInventoryItem);
router.put("/items/:id", authenticateJWT, inventoryOperators, controller.updateInventoryItem);
router.put("/items/:id/reactivate", authenticateJWT, inventoryOperators, controller.reactivateInventoryItem);
router.delete("/items/:id", authenticateJWT, inventoryOperators, controller.deleteInventoryItem);

// HISTORY
router.get("/items/:id/history", authenticateJWT, inventoryReaders, controller.getInventoryItemHistory);

// IMAGE UPLOAD
router.post("/upload-image", authenticateJWT, inventoryOperators, controller.uploadMiddleware, controller.uploadImage);

export default router;
