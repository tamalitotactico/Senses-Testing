import { Request, Response, NextFunction } from "express";
import { env } from "../../common/config";
import { AppError } from "../../common/utils";

// CORS alone does not reject requests; enforce the origin before setting cookies.
export const requireGoogleOrigin = (req: Request, _res: Response, next: NextFunction) => {
  const origin = req.get("origin");
  if (!origin || !env.corsOrigins.includes(origin)) {
    return next(new AppError("Origen no permitido para iniciar sesión con Google", 403));
  }
  if (req.method === "POST" && !req.is("application/json")) {
    return next(new AppError("Se requiere Content-Type application/json", 415));
  }
  next();
};
