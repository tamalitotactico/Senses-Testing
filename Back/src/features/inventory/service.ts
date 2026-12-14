import prisma from "../../lib/prisma";
import { AppError } from "../../common/utils";
import sharp from "sharp";
import { Prisma } from "@prisma/client";
import { uploadBufferToCloudStorage } from "../../cloudStorage";

// ─── CATEGORÍAS ──────────────────────────────────────────────────────────────

export const getCategoriesService = async () => {
  return await prisma.inventoryCategory.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
};

export const createCategoryService = async (data: { name: string; description?: string }) => {
  const existing = await prisma.inventoryCategory.findUnique({ where: { name: data.name } });
  if (existing) {
    if (!existing.isActive) {
      return await prisma.inventoryCategory.update({
        where: { id: existing.id },
        data: { isActive: true, description: data.description },
      });
    }
    throw new AppError("La categoría ya existe", 400);
  }

  return await prisma.inventoryCategory.create({ data });
};

export const updateCategoryService = async (id: string, data: { name?: string; description?: string }) => {
  const category = await prisma.inventoryCategory.findUnique({ where: { id } });
  if (!category || !category.isActive) throw new AppError("Categoría no encontrada", 404);

  return await prisma.inventoryCategory.update({
    where: { id },
    data,
  });
};

export const deleteCategoryService = async (id: string) => {
  const category = await prisma.inventoryCategory.findUnique({ where: { id }, include: { items: true } });
  if (!category || !category.isActive) throw new AppError("Categoría no encontrada", 404);
  
  const hasActiveItems = category.items.some((item) => item.isActive);
  if (hasActiveItems) throw new AppError("No se puede eliminar la categoría porque tiene ítems activos", 400);

  return await prisma.inventoryCategory.update({
    where: { id },
    data: { isActive: false },
  });
};

// ─── ÍTEMS DE INVENTARIO ─────────────────────────────────────────────────────

const inventoryItemListSelect = {
  id: true,
  invoiceNumber: true,
  name: true,
  dimensions: true,
  description: true,
  brand: true,
  model: true,
  color: true,
  serialNumber: true,
  quantity: true,
  imageUrl: true,
  unitPrice: true,
  totalPrice: true,
  situation: true,
  isActive: true,
  categoryId: true,
  createdAt: true,
} satisfies Prisma.InventoryItemSelect;

export const getInventoryItemsService = async (filters: any) => {
  const { search, categoryId, situation, brand, page = 1, limit = 20 } = filters;
  
  const where: Prisma.InventoryItemWhereInput = { isActive: true };

  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { brand: { contains: search, mode: "insensitive" } },
      { model: { contains: search, mode: "insensitive" } },
      { serialNumber: { contains: search, mode: "insensitive" } },
      { invoiceNumber: { contains: search, mode: "insensitive" } },
    ];
  }

  if (categoryId) where.categoryId = categoryId;
  if (situation) where.situation = situation;
  if (brand) where.brand = brand;

  const skip = (Number(page) - 1) * Number(limit);

  const [items, total] = await Promise.all([
    prisma.inventoryItem.findMany({
      where,
      select: inventoryItemListSelect,
      skip,
      take: Number(limit),
      orderBy: { createdAt: "desc" },
    }),
    prisma.inventoryItem.count({ where }),
  ]);

  return {
    items,
    total,
    page: Number(page),
    totalPages: Math.ceil(total / Number(limit)),
  };
};

export const getInactiveInventoryItemsService = async (filters: any) => {
  const { search, categoryId, situation, brand, page = 1, limit = 20 } = filters;
  
  const where: Prisma.InventoryItemWhereInput = { isActive: false };

  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { brand: { contains: search, mode: "insensitive" } },
      { model: { contains: search, mode: "insensitive" } },
      { serialNumber: { contains: search, mode: "insensitive" } },
      { invoiceNumber: { contains: search, mode: "insensitive" } },
    ];
  }

  if (categoryId) where.categoryId = categoryId;
  if (situation) where.situation = situation;
  if (brand) where.brand = brand;

  const skip = (Number(page) - 1) * Number(limit);

  const [items, total] = await Promise.all([
    prisma.inventoryItem.findMany({
      where,
      select: inventoryItemListSelect,
      skip,
      take: Number(limit),
      orderBy: { createdAt: "desc" },
    }),
    prisma.inventoryItem.count({ where }),
  ]);

  return {
    items,
    total,
    page: Number(page),
    totalPages: Math.ceil(total / Number(limit)),
  };
};

export const getInventoryItemByIdService = async (id: string) => {
  const item = await prisma.inventoryItem.findUnique({
    where: { id },
    include: { category: true },
  });
  if (!item || !item.isActive) throw new AppError("Ítem no encontrado", 404);
  return item;
};

export const createInventoryItemService = async (userId: string, data: any) => {
  // calculate total price
  const quantity = data.quantity || 0;
  const unitPrice = data.unitPrice || 0;
  const totalPrice = quantity * unitPrice;

  const item = await prisma.inventoryItem.create({
    data: {
      ...data,
      totalPrice,
    },
  });

  await logHistory(item.id, userId, "CREATION");
  return item;
};

export const updateInventoryItemService = async (userId: string, id: string, data: any) => {
  const existing = await prisma.inventoryItem.findUnique({ where: { id } });
  if (!existing || !existing.isActive) throw new AppError("Ítem no encontrado", 404);

  const quantity = data.quantity !== undefined ? data.quantity : existing.quantity;
  const unitPrice = data.unitPrice !== undefined ? data.unitPrice : existing.unitPrice;
  const totalPrice = quantity * (unitPrice ? Number(unitPrice) : 0);

  const updatedItem = await prisma.inventoryItem.update({
    where: { id },
    data: {
      ...data,
      totalPrice,
    },
  });

  // Log changes
  for (const key in data) {
    if (existing[key as keyof typeof existing] !== data[key]) {
      await logHistory(
        id,
        userId,
        "UPDATE",
        key,
        String(existing[key as keyof typeof existing] || ""),
        String(data[key] || "")
      );
    }
  }

  return updatedItem;
};

export const deleteInventoryItemService = async (userId: string, id: string) => {
  const item = await prisma.inventoryItem.findUnique({ where: { id } });
  if (!item || !item.isActive) throw new AppError("Ítem no encontrado", 404);

  const deletedItem = await prisma.inventoryItem.update({
    where: { id },
    data: { isActive: false },
  });

  await logHistory(id, userId, "DELETION");
  return deletedItem;
};

// ─── HISTORIAL ───────────────────────────────────────────────────────────────

export const reactivateInventoryItemService = async (userId: string, id: string) => {
  const item = await prisma.inventoryItem.findUnique({ where: { id } });
  if (!item || item.isActive) throw new AppError("Ítem no encontrado o ya está activo", 404);

  const reactivatedItem = await prisma.inventoryItem.update({
    where: { id },
    data: { isActive: true },
  });

  await logHistory(id, userId, "REACTIVATION");
  return reactivatedItem;
};

export const getInventoryItemHistoryService = async (id: string) => {
  const item = await prisma.inventoryItem.findUnique({ where: { id } });
  if (!item) throw new AppError("Ítem no encontrado", 404);

  return await prisma.inventoryItemHistory.findMany({
    where: { inventoryItemId: id },
    include: {
      user: {
        select: { id: true, firstName: true, lastName: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });
};

const logHistory = async (
  inventoryItemId: string,
  userId: string,
  action: string,
  field?: string,
  oldValue?: string,
  newValue?: string
) => {
  await prisma.inventoryItemHistory.create({
    data: {
      inventoryItemId,
      userId,
      action,
      field,
      oldValue,
      newValue,
    },
  });
};

// ─── MANEJO DE IMÁGENES ──────────────────────────────────────────────────────

export const uploadInventoryImageService = async (fileBuffer: Buffer, originalName: string) => {
  try {
    const processedBuffer = await sharp(fileBuffer)
      .resize(1024, 1024, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();

    return await uploadBufferToCloudStorage({
      buffer: processedBuffer,
      folder: "inventory",
      originalName,
      contentType: "image/webp",
    });
  } catch (error) {
    console.error("Error uploading image:", error);
    throw new AppError("Error al procesar y subir la imagen", 500);
  }
};
