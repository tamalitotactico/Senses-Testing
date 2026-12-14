import express, { NextFunction, Request, Response } from "express";
import multer from "multer";
import { authenticateJWT } from "../auth/middlewares/auth.middleware";
import { validateSchema } from "../common/middlewares/validateSchema";
import { generateUrlSchema, getUrlSchema, uploadFileSchema } from "./schema";
import { generateUrl, getUrlToDownload, uploadFile } from "./controller";
import {
  documentByIdPolicy,
  requireOwnDniOrAdmin,
} from "../common/middlewares/resourcePolicies";
import { AppError } from "../common/utils";

const STORAGE_ROUTES = {
  UPLOAD: "/files/upload",
  GENERATE_URL: "/files/upload-url",
  GET_URL: "/files/:fileId/download-url",
};

const MAX_UPLOAD_MB = 15;

const singleFileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
}).single("file");

const receiveFile = (req: Request, res: Response, next: NextFunction) =>
  singleFileUpload(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      return next(
        new AppError(
          error.code === "LIMIT_FILE_SIZE"
            ? `El archivo supera el máximo de ${MAX_UPLOAD_MB} MB`
            : "No se pudo leer el archivo enviado",
          400
        )
      );
    }
    return next(error);
  });

const router = express.Router();

router.post(
  STORAGE_ROUTES.UPLOAD,
  authenticateJWT,
  receiveFile,
  requireOwnDniOrAdmin,
  validateSchema(uploadFileSchema),
  uploadFile
);

router.post(
  STORAGE_ROUTES.GENERATE_URL,
  authenticateJWT,
  requireOwnDniOrAdmin,
  validateSchema(generateUrlSchema),
  generateUrl
);

router.get(
  STORAGE_ROUTES.GET_URL,
  authenticateJWT,
  validateSchema(getUrlSchema),
  documentByIdPolicy("fileId"),
  getUrlToDownload
);

export default router;
