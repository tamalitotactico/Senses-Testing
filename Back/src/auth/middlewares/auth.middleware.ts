import { Request, Response, NextFunction } from "express";
import { RoleType } from "@prisma/client";
import { AppError } from "../../common/utils";
import prisma from "../../lib/prisma";
import { verifyToken } from "../utils/jwt";

export interface AuthenticatedPrincipal {
  userId: string;
  roleId?: string;
  selectedRole?: RoleType;
  roles: RoleType[];
  assignedRoles: RoleType[];
  dni: string;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedPrincipal;
    }
  }
}

export const authenticateJWT = async (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next(new AppError("Authorization header is missing", 401));
  }

  const token = authHeader.split(" ")[1];

  let decoded: ReturnType<typeof verifyToken>;

  try {
    decoded = verifyToken(token, "access");
  } catch (err: any) {
    if (err.name === "TokenExpiredError" || err.name === "JsonWebTokenError") {
      return next(new AppError("Invalid token or expired ", 401));
    }

    return next(new AppError("Authentication error", 401));
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        dni: true,
        isActive: true,
        isEmailVerified: true,
        roles: {
          select: {
            roleId: true,
            role: { select: { name: true } },
          },
        },
      },
    });

    if (!user || !user.isActive || !user.isEmailVerified) {
      return next(new AppError("Usuario no autorizado o inactivo", 401));
    }

    const selectedUserRole = decoded.roleId
      ? user.roles.find(({ roleId }) => roleId === decoded.roleId)
      : undefined;

    if (decoded.roleId && !selectedUserRole) {
      return next(new AppError("El rol seleccionado ya no pertenece al usuario", 403));
    }

    const assignedRoles = user.roles.map(({ role }) => role.name);
    const effectiveRoles = selectedUserRole
      ? [selectedUserRole.role.name]
      : assignedRoles.length === 1
        ? assignedRoles
        : [];

    req.authUser = {
      userId: user.id,
      roleId: decoded.roleId,
      selectedRole: selectedUserRole?.role.name,
      roles: effectiveRoles,
      assignedRoles,
      dni: user.dni,
    };

    return next();
  } catch (error) {
    return next(error);
  }
};
