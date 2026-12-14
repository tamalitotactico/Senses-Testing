import fs from "fs";
import path from "path";
import { GenerateUrlInput, GetUrlInput, UploadFileInput } from "./schema";
import prisma from "../lib/prisma";
import { AppError } from "../common/utils";
import { env } from "../common/config";
import { bucketStorage, usesLocalStorage } from "./bucket";

const BUCKET_NAME = env.BUCKET_NAME;

export interface UploadBufferInput {
  buffer: Buffer;
  folder: string;
  originalName: string;
  contentType?: string;
}

export const uploadBufferToCloudStorage = async ({
  buffer,
  folder,
  originalName,
  contentType = "image/webp",
}: UploadBufferInput) => {
  const timestamp = Date.now();
  const sanitizedName = originalName.split(".")[0].replace(/\s+/g, "-");
  const extension = contentType === "image/webp" ? "webp" : (originalName.split(".").pop() || "bin");
  const filePath = `${folder}/${timestamp}-${sanitizedName}.${extension}`;

  if (usesLocalStorage()) {
    const fullDir = path.join(process.cwd(), "uploads", folder);
    fs.mkdirSync(fullDir, { recursive: true });
    const fullPath = path.join(process.cwd(), "uploads", filePath);
    fs.writeFileSync(fullPath, buffer);

    return {
      url: `http://localhost:5000/uploads/${filePath}`,
      filePath,
    };
  }

  await bucketStorage().putObject(filePath, buffer, contentType, "public, max-age=31536000");

  const publicUrl = `https://storage.googleapis.com/${BUCKET_NAME}/${filePath}`;

  return {
    url: publicUrl,
    filePath,
  };
};

const CONTENT_TYPES_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

const extensionOf = (name: string) => {
  const match = /\.([a-z0-9]{1,8})$/i.exec(name.trim());
  return match ? match[1].toLowerCase() : "";
};

/**
 * Sube un archivo de usuario desde el backend. Evita la carga directa del navegador
 * contra la URL firmada, que depende del CORS del bucket y de que el navegador
 * reconozca el tipo MIME (en Windows sin Office un .docx llega con tipo vacío).
 */
export const uploadUserFileService = async (
  { fileName, dni }: UploadFileInput,
  file: { buffer: Buffer; originalname: string; mimetype: string }
) => {
  const extension = extensionOf(fileName) || extensionOf(file.originalname);
  const baseName = fileName.trim().replace(/\.[a-z0-9]{1,8}$/i, "").replace(/[./\\]/g, "-") || "archivo";
  const contentType =
    (file.mimetype && file.mimetype !== "application/octet-stream" ? file.mimetype : "") ||
    CONTENT_TYPES_BY_EXTENSION[extension] ||
    "application/octet-stream";

  const { filePath } = await uploadBufferToCloudStorage({
    buffer: file.buffer,
    folder: `users/${dni}/uploads`,
    originalName: extension ? `${baseName}.${extension}` : `${baseName}.bin`,
    contentType,
  });

  return { filePath };
};

export const generateUrlService = async (data: GenerateUrlInput) => {
  const { fileName, fileType, dni } = data;
  const sanitizedFileName = fileName.replace(/\s+/g, "-");
  const filePath = `users/${dni}/uploads/${Date.now()}-${sanitizedFileName}`;

  if (usesLocalStorage()) {
    return {
      uploadUrl: `http://localhost:5000/api/v1/files/local-upload?path=${filePath}`,
      filePath,
    };
  }

  const uploadUrl = await bucketStorage().signedUploadUrl(filePath, fileType || undefined, 5 * 60); // 5 min

  return { uploadUrl, filePath };
};

export const getUrlToDownloadService = async ({ fileId }: GetUrlInput) => {
  const fileDB = await prisma.document.findUnique({
    where: { id: fileId },
  });

  if (!fileDB || !fileDB.filePath) {
    throw new AppError("File not found in DataBase", 404);
  }

  if (usesLocalStorage()) {
    return { downloadUrl: `http://localhost:5000/uploads/${fileDB.filePath}` };
  }

  const downloadUrl = await bucketStorage().signedReadUrl(fileDB.filePath, 60 * 60); // 60 min

  return { downloadUrl };
};
