import express from "express";
import multer from "multer";
import { RoleType } from "@prisma/client";
import {
  getFormSubmissionById,
  getFormSubmissionByPatientTestId,
  createFormSubmission,
  updateFormSubmission,
  uploadFormSubmissionImage,
} from "./controller";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { requireRole } from "../../common/middlewares/requireRole";
import { AppError } from "../../common/utils";
import {
  createFormSubmissionPolicy,
  formSubmissionByIdPolicy,
  formSubmissionByPatientTestPolicy,
  updateFormSubmissionPolicy,
} from "../../common/middlewares/resourcePolicies";
import { validateSchema } from "../../common/middlewares/validateSchema";
import {
  getFormSubmissionByIdSchema,
  getFormSubmissionByPatientTestIdSchema,
  createFormSubmissionSchema,
  updateFormSubmissionSchema,
} from "./schema";

const FORM_SUBMISSION_ROUTES = {
  /** Obtener respuesta por PatientTest */
  GET_BY_PATIENT_TEST_ID: "/form-submissions/patient-test/:patientTestId",
  /** Subir imagen adjunta para un campo de tipo IMAGE */
  UPLOAD_IMAGE: "/form-submissions/upload-image",
  /** Obtener respuesta por ID */
  GET_BY_ID: "/form-submissions/:id",
  /** Crear nueva respuesta */
  CREATE: "/form-submissions",
  /** Actualizar respuesta existente */
  UPDATE: "/form-submissions/:id",
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new AppError("El archivo debe ser una imagen", 400));
    }
  },
});

const formImageUploaders = requireRole(
  RoleType.ADMIN,
  RoleType.PSYCHOLOGIST,
  RoleType.INTERNAL
);

const router = express.Router();

router.post(
  FORM_SUBMISSION_ROUTES.UPLOAD_IMAGE,
  authenticateJWT,
  formImageUploaders,
  upload.single("image"),
  uploadFormSubmissionImage
);

router.get(
  FORM_SUBMISSION_ROUTES.GET_BY_PATIENT_TEST_ID,
  authenticateJWT,
  validateSchema(getFormSubmissionByPatientTestIdSchema),
  formSubmissionByPatientTestPolicy,
  getFormSubmissionByPatientTestId
);

router.get(
  FORM_SUBMISSION_ROUTES.GET_BY_ID,
  authenticateJWT,
  validateSchema(getFormSubmissionByIdSchema),
  formSubmissionByIdPolicy,
  getFormSubmissionById
);

router.post(
  FORM_SUBMISSION_ROUTES.CREATE,
  authenticateJWT,
  validateSchema(createFormSubmissionSchema),
  createFormSubmissionPolicy,
  createFormSubmission
);

router.put(
  FORM_SUBMISSION_ROUTES.UPDATE,
  authenticateJWT,
  validateSchema(updateFormSubmissionSchema),
  updateFormSubmissionPolicy,
  updateFormSubmission
);

export default router;
export { FORM_SUBMISSION_ROUTES };
