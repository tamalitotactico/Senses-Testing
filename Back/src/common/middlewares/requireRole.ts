import { Request, Response, NextFunction } from "express";
import { AppError } from "../utils";
import { RoleType } from "@prisma/client";

export const hasAnyRole = (
  userRoles: readonly RoleType[],
  requiredRoles: readonly RoleType[]
) => requiredRoles.some((role) => userRoles.includes(role));

export const requireRole = (...roles: RoleType[]) => {
  return function requireRoleMiddleware(
    req: Request,
    _res: Response,
    next: NextFunction
  ) {
    if (!req.authUser) {
      return next(new AppError("Usuario no autenticado", 401));
    }

    if (
      req.authUser.roles.length === 0 &&
      req.authUser.assignedRoles.length > 1
    ) {
      return next(
        new AppError("Debe seleccionar un rol antes de acceder a este recurso", 403)
      );
    }

    if (!hasAnyRole(req.authUser.roles, roles)) {
      return next(
        new AppError(
          `Acceso denegado: se requiere uno de estos roles: ${roles.join(", ")}`,
          403
        )
      );
    }

    return next();
  };
};
