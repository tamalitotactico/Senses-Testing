import { Prisma, RoleType } from "@prisma/client";
import { AppError } from "../../common/utils";

/**
 * Solo Gerencia (ADMIN) asigna o modifica roles.
 *
 * Devuelve los roleIds a escribir, o undefined si no hay que tocar los roles.
 * RR.HH. puede editar los demás datos de un usuario: si su petición reenvía los
 * mismos roles que ya tiene el usuario, se aceptan sin cambios; cualquier
 * diferencia se rechaza.
 */
export const prepareRoleAssignment = async (
  tx: Prisma.TransactionClient,
  requestedRoles: { roleId: string }[],
  effectiveRole: RoleType,
  userId?: string
): Promise<string[] | undefined> => {
  const requestedIds = [...new Set(requestedRoles.map(({ roleId }) => roleId))];

  if (effectiveRole === RoleType.ADMIN) {
    const existing = await tx.role.count({ where: { id: { in: requestedIds } } });
    if (existing !== requestedIds.length) {
      throw new AppError("Uno o más roles no existen", 400);
    }
    return requestedIds;
  }

  if (effectiveRole === RoleType.HR && userId) {
    const current = await tx.userRole.findMany({
      where: { userId },
      select: { roleId: true },
    });
    const unchanged =
      current.length === requestedIds.length &&
      current.every(({ roleId }) => requestedIds.includes(roleId));
    if (unchanged) return undefined;
  }

  throw new AppError("Solo Gerencia puede asignar o modificar roles", 403);
};
