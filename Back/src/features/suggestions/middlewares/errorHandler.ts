import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../../../common/utils";

export const suggestionErrorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  // Never log raw errors, payloads, principals or Prisma metadata. Validation
  // details remain available in production, as required by the form contract.
  if (error instanceof ZodError) {
    res.status(400).json({
      status: "error",
      message: "Error de validación",
      errors: error.issues.map(({ path, message }) => ({ path: path.join("."), message })),
    });
    return;
  }
  if (error instanceof AppError) {
    res.status(error.statusCode).json({ status: "error", message: error.message });
    return;
  }
  if (error?.type === "entity.parse.failed") {
    res.status(400).json({ status: "error", message: "JSON inválido en el cuerpo de la solicitud" });
    return;
  }
  if (error?.type === "entity.too.large") {
    res.status(413).json({ status: "error", message: "El cuerpo de la solicitud excede el tamaño permitido" });
    return;
  }
  if (error?.status === 415) {
    res.status(415).json({ status: "error", message: "Codificación de contenido no admitida" });
    return;
  }
  res.status(500).json({ status: "error", message: "No se pudo completar la operación del buzón" });
};
