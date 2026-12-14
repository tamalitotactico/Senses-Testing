import { NextFunction, Request, Response } from "express";
import { RoleType } from "@prisma/client";
import { AppError } from "../utils";
import { hasAnyRole } from "./requireRole";

type OwnerId = string | null | undefined;

interface OwnershipPolicyOptions {
  bypassRoles: RoleType[];
  ownerRoles?: RoleType[];
  resolveOwnerIds: (req: Request) => Promise<OwnerId[]> | OwnerId[];
  requireAll?: boolean;
}

export const requireOwnership = ({
  bypassRoles,
  ownerRoles,
  resolveOwnerIds,
  requireAll = false,
}: OwnershipPolicyOptions) => {
  return async function requireOwnershipPolicy(
    req: Request,
    _res: Response,
    next: NextFunction
  ) {
    const principal = req.authUser;
    if (!principal) {
      return next(new AppError("Usuario no autenticado", 401));
    }

    if (principal.roles.length === 0) {
      return next(new AppError("Debe seleccionar un rol válido", 403));
    }

    if (hasAnyRole(principal.roles, bypassRoles)) {
      return next();
    }

    if (ownerRoles && !hasAnyRole(principal.roles, ownerRoles)) {
      return next(new AppError("Acceso denegado", 403));
    }

    try {
      const ownerIds = await resolveOwnerIds(req);
      const ownsResource = requireAll
        ? ownerIds.length > 0 && ownerIds.every((ownerId) => ownerId === principal.userId)
        : ownerIds.some((ownerId) => ownerId === principal.userId);

      if (!ownsResource) {
        return next(new AppError("No tiene acceso a este recurso", 403));
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
};
