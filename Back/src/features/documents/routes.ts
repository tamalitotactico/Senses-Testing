import express from "express";
import { 
  getAllDocuments,
  getDocumentById,
  createDocument,
  updateDocument, 
} from "./controller";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { RoleType } from "@prisma/client";
import { requireRole } from "../../common/middlewares/requireRole";
import {
  createDocumentPolicy,
  documentByIdPolicy,
  updateDocumentPolicy,
  documentFilePathPolicy,
} from "../../common/middlewares/resourcePolicies";
import { validateSchema } from "../../common/middlewares/validateSchema";
import { 
  getAllDocumentsSchema,
  getDocumentByIdSchema,
  createDocumentSchema,
  updateDocumentSchema, 
} from "./schema";

const DOCUMENT_ROUTES = {
  GET_ALL: "/documents",
  GET_BY_ID: "/documents/:id",
  CREATE: "/documents",
  UPDATE: "/documents/:id",
};

const router = express.Router();

router.get(
  DOCUMENT_ROUTES.GET_ALL,
  authenticateJWT,
  requireRole(RoleType.ADMIN),
  validateSchema(getAllDocumentsSchema),
  getAllDocuments
);

router.get(
  DOCUMENT_ROUTES.GET_BY_ID,
  authenticateJWT,
  validateSchema(getDocumentByIdSchema),
  documentByIdPolicy(),
  getDocumentById
);

router.post(
  DOCUMENT_ROUTES.CREATE,
  authenticateJWT,
  validateSchema(createDocumentSchema),
  createDocumentPolicy,
  documentFilePathPolicy,
  createDocument
);

router.put(
  DOCUMENT_ROUTES.UPDATE,
  authenticateJWT,
  validateSchema(updateDocumentSchema),
  updateDocumentPolicy,
  documentFilePathPolicy,
  updateDocument
);

export default router;
