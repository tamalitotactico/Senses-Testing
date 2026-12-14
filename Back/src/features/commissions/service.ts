import prisma from "../../lib/prisma";
import { AppError } from "../../common/utils";
import type { 
  SetCommissionRateInput,
  GetActiveRatesPaginatedInput,
  GetCommissionsPaginatedInput,
  GetCommissionsReportInput,
} from "./schema";

export const setCommissionRateService = async (configuredById: string, data: SetCommissionRateInput) => {
  const validFrom = data.validFrom || new Date();

  // Validate psychologist
  const user = await prisma.user.findUnique({
    where: { id: data.psychologistId },
    include: { roles: { include: { role: true } } },
  });

  if (!user || !user.isActive) {
    throw new AppError("El usuario seleccionado no existe o no está activo", 400);
  }

  const isPsychologist = user.roles.some((r) => r.role.name === "PSYCHOLOGIST");
  if (!isPsychologist) {
    throw new AppError("El usuario seleccionado no tiene el rol PSYCHOLOGIST", 400);
  }

  return await prisma.$transaction(async (tx) => {
    // Buscar si hay un porcentaje activo
    const activeRate = await tx.psychologistCommissionRate.findFirst({
      where: {
        psychologistId: data.psychologistId,
        isActive: true,
      },
    });

    if (activeRate) {
      // Si validFrom de la nueva tarifa es anterior a validFrom de la tarifa activa, error (o se puede manejar)
      if (validFrom <= activeRate.validFrom) {
        throw new AppError("La fecha de validez no puede ser anterior o igual a la tarifa actualmente activa", 400);
      }

      // Cerrar la tarifa activa
      await tx.psychologistCommissionRate.update({
        where: { id: activeRate.id },
        data: {
          isActive: false,
          validTo: validFrom,
        },
      });
    }

    // Crear la nueva tarifa
    const newRate = await tx.psychologistCommissionRate.create({
      data: {
        percentage: data.percentage,
        validFrom,
        isActive: true,
        psychologistId: data.psychologistId,
        configuredById,
      },
    });

    await tx.accountingAuditLog.create({
      data: {
        entityType: "PsychologistCommissionRate",
        entityId: newRate.id,
        action: "CREATE",
        performedById: configuredById,
        previousData: activeRate ? { percentage: activeRate.percentage.toString() } : {},
        newData: { percentage: newRate.percentage.toString(), validFrom: newRate.validFrom.toISOString() },
        reason: "Configuración de nueva tasa de comisión",
      }
    });

    return newRate;
  });
};

export const getCommissionRatesService = async (psychologistId: string) => {
  return await prisma.psychologistCommissionRate.findMany({
    where: { psychologistId },
    orderBy: { validFrom: "desc" },
    include: {
      configuredBy: { select: { id: true, firstName: true, lastName: true } },
    }
  });
};

export const getActiveCommissionRatesService = async (params: GetActiveRatesPaginatedInput) => {
  const page = params.page ? Number(params.page) : 1;
  const take = params.take ? Number(params.take) : 10;
  const skip = (page - 1) * take;

  const where = { isActive: true };

  const [rates, total] = await Promise.all([
    prisma.psychologistCommissionRate.findMany({
      where,
      skip,
      take,
      orderBy: { psychologist: { firstName: 'asc' } },
      include: {
        psychologist: { select: { id: true, firstName: true, lastName: true, email: true } },
        configuredBy: { select: { id: true, firstName: true, lastName: true } },
      }
    }),
    prisma.psychologistCommissionRate.count({ where }),
  ]);

  return {
    data: rates,
    meta: {
      total,
      page,
      take,
      totalPages: Math.ceil(total / take),
    },
  };
};

export const getCommissionsService = async (params: GetCommissionsPaginatedInput) => {
  const page = params.page ? Number(params.page) : 1;
  const take = params.take ? Number(params.take) : 10;
  const skip = (page - 1) * take;

  const where: any = {};
  if (params.status) where.paymentStatus = params.status;
  if (params.monthlyCloseId) where.monthlyCloseId = params.monthlyCloseId;

  const [commissions, total] = await Promise.all([
    prisma.psychologistCommission.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        psychologist: { select: { id: true, firstName: true, lastName: true } },
        paidBy: { select: { id: true, firstName: true, lastName: true } },
        monthlyClose: { select: { id: true, month: true, year: true, status: true } },
      }
    }),
    prisma.psychologistCommission.count({ where }),
  ]);

  return {
    data: commissions,
    meta: {
      total,
      page,
      take,
      totalPages: Math.ceil(total / take),
    },
  };
};

export const getPsychologistCommissionsService = async (psychologistId: string, status?: string) => {
  const where: any = { psychologistId };
  if (status) where.paymentStatus = status;

  return await prisma.psychologistCommission.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include: {
      paidBy: { select: { id: true, firstName: true, lastName: true } },
      monthlyClose: { select: { id: true, month: true, year: true, status: true } },
    }
  });
};

export const payCommissionService = async (commissionId: string, paidById: string) => {
  return await prisma.$transaction(async (tx) => {
    const commission = await tx.psychologistCommission.findUnique({
      where: { id: commissionId },
    });

    if (!commission) {
      throw new AppError("Comisión no encontrada", 404);
    }

    if (commission.paymentStatus === "PAID") {
      throw new AppError("Esta comisión ya ha sido pagada", 400);
    }

    if (commission.paymentStatus === "PENDING") {
      throw new AppError("Solo una comisión lista para pago puede marcarse como pagada", 400);
    }

    if (commission.paymentStatus !== "READY_FOR_PAYMENT") {
      throw new AppError("Solo una comisión lista para pago puede marcarse como pagada", 400);
    }

    const updated = await tx.psychologistCommission.update({
      where: { id: commissionId },
      data: {
        paymentStatus: "PAID",
        paidById,
        paidAt: new Date(),
      },
    });

    await tx.accountingAuditLog.create({
      data: {
        entityType: "PsychologistCommission",
        entityId: commissionId,
        action: "PAY",
        performedById: paidById,
        previousData: { paymentStatus: "READY_FOR_PAYMENT" },
        newData: { paymentStatus: "PAID" },
        reason: "Comisión marcada como pagada",
      },
    });

    return updated;
  });
};
