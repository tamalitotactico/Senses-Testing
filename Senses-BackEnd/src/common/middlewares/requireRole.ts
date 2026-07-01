import { Request, Response, NextFunction } from "express";
import { AppError } from "../utils";
import { RoleType } from "@prisma/client";
import prisma from "../../lib/prisma";

export const requireRole = (...roles: RoleType[]) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.authUser?.userId || req.authUser?.id;
      
      if (!userId) {
        return next(new AppError("Usuario no autenticado", 401));
      }

      // Buscar los roles del usuario en la base de datos
      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { roles: { include: { role: true } } }
      });

      if (!user) {
        return next(new AppError("Usuario no encontrado", 404));
      }

      const userRoles = user.roles.map((ur: any) => ur.role.name);
      req.authUser.roles = userRoles;
      
      const hasRole = roles.some((role) => userRoles.includes(role));
      
      if (!hasRole) {
        return next(new AppError(`Acceso denegado: se requiere uno de estos roles: ${roles.join(', ')}`, 403));
      }
      
      next();
    } catch (error) {
      next(error);
    }
  };
};
