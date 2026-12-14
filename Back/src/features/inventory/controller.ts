import { Request, Response, NextFunction } from "express";
import multer from "multer";
import { AppError } from "../../common/utils";
import * as service from "./service";
import * as schema from "./schema";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, 
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new AppError("El archivo debe ser una imagen", 400));
    }
  },
});

export const uploadMiddleware = upload.single("image");

// ─── CATEGORÍAS ──────────────────────────────────────────────────────────────

export const getCategories = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const categories = await service.getCategoriesService();
    res.status(200).json(categories);
  } catch (error) {
    next(error);
  }
};

export const createCategory = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validatedData = schema.createCategorySchema.parse(req.body);
    const category = await service.createCategoryService(validatedData);
    res.status(201).json(category);
  } catch (error) {
    next(error);
  }
};

export const updateCategory = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const validatedData = schema.updateCategorySchema.parse(req.body);
    const category = await service.updateCategoryService(id, validatedData);
    res.status(200).json(category);
  } catch (error) {
    next(error);
  }
};

export const deleteCategory = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    await service.deleteCategoryService(id);
    res.status(200).json({ message: "Categoría eliminada con éxito" });
  } catch (error) {
    next(error);
  }
};

// ─── ÍTEMS DE INVENTARIO ─────────────────────────────────────────────────────

export const getInventoryItems = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await service.getInventoryItemsService(req.query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getInactiveInventoryItems = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await service.getInactiveInventoryItemsService(req.query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getInventoryItemById = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const item = await service.getInventoryItemByIdService(id);
    res.status(200).json(item);
  } catch (error) {
    next(error);
  }
};

export const createInventoryItem = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Assuming authenticated user is attached to req.user via auth middleware
    const userId = (req as any).authUser.userId;
    const validatedData = schema.createInventoryItemSchema.parse(req.body);
    const item = await service.createInventoryItemService(userId, validatedData);
    res.status(201).json(item);
  } catch (error) {
    next(error);
  }
};

export const updateInventoryItem = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).authUser.userId;
    const { id } = req.params;
    const validatedData = schema.updateInventoryItemSchema.parse(req.body);
    const item = await service.updateInventoryItemService(userId, id, validatedData);
    res.status(200).json(item);
  } catch (error) {
    next(error);
  }
};

export const deleteInventoryItem = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).authUser.userId;
    const { id } = req.params;
    await service.deleteInventoryItemService(userId, id);
    res.status(200).json({ message: "Ítem eliminado con éxito" });
  } catch (error) {
    next(error);
  }
};

export const reactivateInventoryItem = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).authUser.userId;
    const { id } = req.params;
    await service.reactivateInventoryItemService(userId, id);
    res.status(200).json({ message: "Ítem reactivado con éxito" });
  } catch (error) {
    next(error);
  }
};

// ─── HISTORIAL ───────────────────────────────────────────────────────────────

export const getInventoryItemHistory = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const history = await service.getInventoryItemHistoryService(id);
    res.status(200).json(history);
  } catch (error) {
    next(error);
  }
};

// ─── IMÁGENES ────────────────────────────────────────────────────────────────

export const uploadImage = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.file) {
      throw new AppError("No se proporcionó ninguna imagen", 400);
    }
    const result = await service.uploadInventoryImageService(req.file.buffer, req.file.originalname);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};
