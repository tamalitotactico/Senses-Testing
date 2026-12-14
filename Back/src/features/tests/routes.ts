import express from "express";
import {
  getAllTests,
  getTestById,
  createTest,
  updateTest,
  createTestsBatch,
  getTestsOptions
} from "./controller";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { validateSchema } from "../../common/middlewares/validateSchema";
import { RoleType } from "@prisma/client";
import { requireRole } from "../../common/middlewares/requireRole";
import {
  getAllTestsSchema,
  getTestByIdSchema,
  createTestSchema,
  updateTestSchema,
  createTestsBatchSchema,
  getTestsOptionsByEvaluationSchema
} from "./schema";

const TEST_ROUTES = {
  GET_ALL: "/tests",
  GET_BY_ID: "/tests/:id",
  CREATE: "/tests",
  UPDATE: "/tests/:id",
  CREATE_BATCH: "/tests/batch",
  GET_TESTS_OPTIONS_BY_EVALUATION: "/tests-options/:id",
};

const router = express.Router();
const testReaders = requireRole(
  RoleType.ADMIN,
  RoleType.PSYCHOLOGIST,
  RoleType.INTERNAL
);
const testManagers = requireRole(RoleType.ADMIN);

router.post(
  TEST_ROUTES.CREATE_BATCH,
  authenticateJWT,
  testManagers,
  validateSchema(createTestsBatchSchema),
  createTestsBatch
);

router.get(
  TEST_ROUTES.GET_ALL,
  authenticateJWT,
  testReaders,
  validateSchema(getAllTestsSchema),
  getAllTests
);

router.get(
  TEST_ROUTES.GET_BY_ID,
  authenticateJWT,
  testReaders,
  validateSchema(getTestByIdSchema),
  getTestById
);

router.post(
  TEST_ROUTES.CREATE,
  authenticateJWT,
  testManagers,
  validateSchema(createTestSchema),
  createTest
);

router.put(
  TEST_ROUTES.UPDATE,
  authenticateJWT,
  testManagers,
  validateSchema(updateTestSchema),
  updateTest
);

router.get(
  TEST_ROUTES.GET_TESTS_OPTIONS_BY_EVALUATION,
  authenticateJWT,
  testReaders,
  validateSchema(getTestsOptionsByEvaluationSchema),
  getTestsOptions
);

export default router;
export { TEST_ROUTES };
