import { z } from "zod";

export const createCategorySchema = z.object({
  name: z.string().min(1, "El nombre de la categoría es obligatorio"),
  description: z.string().optional(),
});

export const updateCategorySchema = createCategorySchema.partial();

export const createInventoryItemSchema = z.object({
  invoiceNumber: z.string().optional(),
  name: z.string().min(1, "La denominación es obligatoria"),
  dimensions: z.string().optional(),
  description: z.string().optional(),
  brand: z.string().optional(),
  model: z.string().optional(),
  categoryId: z.string().uuid("ID de categoría inválido"),
  color: z.string().optional(),
  serialNumber: z.string().optional(),
  quantity: z.number().int().min(0, "La cantidad no puede ser negativa"),
  imageUrl: z.string().url("Debe ser una URL válida").optional().or(z.literal("")),
  unitPrice: z.number().min(0).optional(),
  situation: z.enum(["OPERATIVE", "MAINTENANCE", "DECOMMISSIONED"]).optional(),
});

export const updateInventoryItemSchema = createInventoryItemSchema.partial();
