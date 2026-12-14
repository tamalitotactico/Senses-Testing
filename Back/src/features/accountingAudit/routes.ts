import express from "express";
import { 
  getCashFlow,
  getAccountingAuditLogs,
  getAccountingAuditLogById,
  getAccountingAuditLogsByEntity,
  getAccountingAuditLogsByUser
} from "./controller";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { RoleType } from "@prisma/client";
import { requireRole } from "../../common/middlewares/requireRole";
import { validateSchema } from "../../common/middlewares/validateSchema";
import { 
  getAuditDataPaginatedSchema,
  getAccountingAuditLogsSchema,
  getAccountingAuditLogByIdSchema,
  getAccountingAuditLogsByEntitySchema,
  getAccountingAuditLogsByUserSchema
} from "./schema";

const router = express.Router();
router.use(["/accounting-audit", "/accounting/cash-flow"], authenticateJWT, requireRole(RoleType.ADMIN));

// This endpoint stays here for convenience, accessible via /api/v1/accounting-audit/cash-flow (or we keep the previous behavior if mounted at /api/v1)
router.get(
  "/accounting/cash-flow",
  validateSchema(getAuditDataPaginatedSchema),
  getCashFlow
);

router.get(
  "/accounting-audit",
  validateSchema(getAccountingAuditLogsSchema),
  getAccountingAuditLogs
);

router.get(
  "/accounting-audit/entity/:entityType/:entityId",
  validateSchema(getAccountingAuditLogsByEntitySchema),
  getAccountingAuditLogsByEntity
);

router.get(
  "/accounting-audit/user/:userId",
  validateSchema(getAccountingAuditLogsByUserSchema),
  getAccountingAuditLogsByUser
);

router.get(
  "/accounting-audit/:id",
  validateSchema(getAccountingAuditLogByIdSchema),
  getAccountingAuditLogById
);

export { router as AccountingAuditRouter };
