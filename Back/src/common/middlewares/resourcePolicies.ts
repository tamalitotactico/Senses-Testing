import { RoleType } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import prisma from "../../lib/prisma";
import { AppError } from "../utils";
import { hasAnyRole } from "./requireRole";
import { requireOwnership } from "./resourcePolicy";
import { CLINICAL_PROVIDERS } from "../auth/roleAccess";

const clinicalRoles = [...CLINICAL_PROVIDERS];
const appointmentManagers = [RoleType.ADMIN, RoleType.ADMISSION];

export const appointmentByIdPolicy = requireOwnership({
  bypassRoles: appointmentManagers,
  ownerRoles: clinicalRoles,
  resolveOwnerIds: async (req) => {
    const appointment = await prisma.appointment.findUnique({
      where: { id: req.params.id },
      select: { userId: true },
    });
    return [appointment?.userId];
  },
});

export const appointmentBodyPolicy = requireOwnership({
  bypassRoles: appointmentManagers,
  ownerRoles: clinicalRoles,
  requireAll: true,
  resolveOwnerIds: async (req) => {
    const patient = await prisma.patient.findUnique({
      where: { id: req.body.patientId },
      select: { psychologistId: true },
    });
    return [req.body.psychologistId, patient?.psychologistId];
  },
});

export const psychologistParamPolicy = (paramName: "id" | "psychologistId") =>
  requireOwnership({
    bypassRoles: appointmentManagers,
    ownerRoles: clinicalRoles,
    resolveOwnerIds: (req) => [req.params[paramName]],
  });

export const patientByIdPolicy = requireOwnership({
  bypassRoles: appointmentManagers,
  ownerRoles: clinicalRoles,
  resolveOwnerIds: async (req) => {
    const patient = await prisma.patient.findUnique({
      where: { id: req.params.id },
      select: { psychologistId: true },
    });
    return [patient?.psychologistId];
  },
});

export const updatePatientPolicy = requireOwnership({
  bypassRoles: appointmentManagers,
  ownerRoles: clinicalRoles,
  requireAll: true,
  resolveOwnerIds: async (req) => {
    const patient = await prisma.patient.findUnique({
      where: { id: req.params.id },
      select: { psychologistId: true },
    });
    return [
      patient?.psychologistId,
      ...(req.body.psychologistId !== undefined
        ? [req.body.psychologistId]
        : []),
    ];
  },
});

export const patientByAppointmentPolicy = requireOwnership({
  bypassRoles: appointmentManagers,
  ownerRoles: clinicalRoles,
  requireAll: true,
  resolveOwnerIds: async (req) => {
    const appointment = await prisma.appointment.findUnique({
      where: { id: req.params.appointmentId },
      select: { userId: true, patient: { select: { psychologistId: true } } },
    });
    return [appointment?.userId, appointment?.patient.psychologistId];
  },
});

export const clinicalHistoryByPatientPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN],
  ownerRoles: clinicalRoles,
  resolveOwnerIds: async (req) => {
    const patient = await prisma.patient.findUnique({
      where: { id: req.params.patientId },
      select: { psychologistId: true },
    });
    return [patient?.psychologistId];
  },
});

export const clinicalHistoryByIdPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN],
  ownerRoles: clinicalRoles,
  resolveOwnerIds: async (req) => {
    const history = await prisma.clinicalHistory.findUnique({
      where: { id: req.params.id },
      select: { patient: { select: { psychologistId: true } } },
    });
    return [history?.patient?.psychologistId];
  },
});

export const scheduleBodyPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN],
  ownerRoles: clinicalRoles,
  resolveOwnerIds: (req) => [req.body.userId],
});

export const scheduleByUserPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN, RoleType.ADMISSION],
  ownerRoles: clinicalRoles,
  resolveOwnerIds: (req) => [req.params.id],
});

export const scheduleByIdPolicy = (allowAdmission: boolean) =>
  requireOwnership({
    bypassRoles: allowAdmission
      ? [RoleType.ADMIN, RoleType.ADMISSION]
      : [RoleType.ADMIN],
    ownerRoles: clinicalRoles,
    resolveOwnerIds: async (req) => {
      const schedule = await prisma.workSchedule.findUnique({
        where: { id: req.params.id },
        select: { userId: true },
      });
      return [schedule?.userId];
    },
  });

export const updateSchedulePolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN],
  ownerRoles: clinicalRoles,
  requireAll: true,
  resolveOwnerIds: async (req) => {
    const schedule = await prisma.workSchedule.findUnique({
      where: { id: req.params.id },
      select: { userId: true },
    });
    return [
      schedule?.userId,
      ...(req.body.userId !== undefined ? [req.body.userId] : []),
    ];
  },
});

export const updateAppointmentPolicy = requireOwnership({
  bypassRoles: appointmentManagers,
  ownerRoles: clinicalRoles,
  requireAll: true,
  resolveOwnerIds: async (req) => {
    const appointment = await prisma.appointment.findUnique({
      where: { id: req.params.id },
      select: { userId: true },
    });
    const patient = req.body.patientId
      ? await prisma.patient.findUnique({
          where: { id: req.body.patientId },
          select: { psychologistId: true },
        })
      : null;
    return [
      appointment?.userId,
      ...(req.body.psychologistId !== undefined
        ? [req.body.psychologistId]
        : []),
      ...(req.body.patientId !== undefined
        ? [patient?.psychologistId]
        : []),
    ];
  },
});

const patientTestOwnerIds = async (patientTestId: string) => {
  const patientTest = await prisma.patientTest.findUnique({
    where: { id: patientTestId },
    select: {
      clinicalHistory: {
        select: { patient: { select: { psychologistId: true } } },
      },
    },
  });
  // Clinical access follows the patient's current assignment, not historical
  // authorship of a test after that patient has been reassigned.
  return [patientTest?.clinicalHistory.patient?.psychologistId];
};

export const patientTestByIdPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN],
  ownerRoles: clinicalRoles,
  resolveOwnerIds: (req) => patientTestOwnerIds(req.params.id),
});

export const patientTestsByAppointmentPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN],
  ownerRoles: clinicalRoles,
  requireAll: true,
  resolveOwnerIds: async (req) => {
    const appointment = await prisma.appointment.findUnique({
      where: { id: req.params.appointmentId },
      select: { userId: true, patient: { select: { psychologistId: true } } },
    });
    return [appointment?.userId, appointment?.patient.psychologistId];
  },
});

export const createPatientTestPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN],
  ownerRoles: clinicalRoles,
  requireAll: true,
  resolveOwnerIds: async (req) => {
    const history = await prisma.clinicalHistory.findUnique({
      where: { id: req.body.clinicalHistoryId },
      select: { patient: { select: { id: true, psychologistId: true } } },
    });
    const appointment = req.body.appointmentId
      ? await prisma.appointment.findUnique({
          where: { id: req.body.appointmentId },
          select: { userId: true, patientId: true },
        })
      : null;
    if (appointment && appointment.patientId !== history?.patient?.id) {
      throw new AppError("La cita no corresponde al paciente de la historia clínica", 403);
    }
    return [
      req.body.completedById,
      history?.patient?.psychologistId,
      ...(req.body.appointmentId ? [appointment?.userId] : []),
    ];
  },
});

const formSubmissionOwnerIds = async (id: string) => {
  const submission = await prisma.formSubmission.findUnique({
    where: { id },
    select: { completedById: true, patientTestId: true },
  });
  return submission?.patientTestId
    ? patientTestOwnerIds(submission.patientTestId)
    : [submission?.completedById];
};

export const formSubmissionByIdPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN],
  ownerRoles: clinicalRoles,
  resolveOwnerIds: (req) => formSubmissionOwnerIds(req.params.id),
});

export const updateFormSubmissionPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN],
  ownerRoles: clinicalRoles,
  requireAll: true,
  resolveOwnerIds: async (req) => [
    ...(await formSubmissionOwnerIds(req.params.id)),
    ...(req.body.patientTestId
      ? await patientTestOwnerIds(req.body.patientTestId)
      : []),
  ],
});

export const formSubmissionByPatientTestPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN],
  ownerRoles: clinicalRoles,
  resolveOwnerIds: (req) => patientTestOwnerIds(req.params.patientTestId),
});

export const createFormSubmissionPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN],
  ownerRoles: clinicalRoles,
  requireAll: true,
  resolveOwnerIds: async (req) => [
    req.body.completedById,
    ...(req.body.patientTestId
      ? await patientTestOwnerIds(req.body.patientTestId)
      : []),
  ],
});

const documentOwnerIds = async (documentId: string, req?: Request) => {
  const document = await prisma.document.findUnique({
    where: { id: documentId },
    select: {
      userId: true,
      testId: true,
      employeeLeave: { select: { userId: true } },
      patientTestId: true,
    },
  });
  if (document?.testId) return [undefined];
  if (document?.patientTestId) {
    if (req && !hasAnyRole(req.authUser!.roles, clinicalRoles)) return [undefined];
    return patientTestOwnerIds(document.patientTestId);
  }
  if (req && (document?.userId || document?.employeeLeave)
    && hasAnyRole(req.authUser!.roles, [RoleType.HR])) return [req.authUser!.userId];
  if (document?.employeeLeave) return [document.employeeLeave.userId];
  return [document?.userId];
};

export const patientTestDocumentPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN],
  ownerRoles: clinicalRoles,
  requireAll: true,
  resolveOwnerIds: (req) => req.body.documentId
    ? documentOwnerIds(req.body.documentId)
    : [req.authUser?.userId],
});

export const documentByIdPolicy = (paramName: "id" | "fileId" = "id") =>
  requireOwnership({
    bypassRoles: [RoleType.ADMIN],
    resolveOwnerIds: async (req) => {
      const document = await prisma.document.findUnique({
        where: { id: req.params[paramName] },
        select: { testId: true, patientTestId: true, employeeLeaveId: true, userId: true },
      });
      // Clinicians may download blank test templates, never edit them.
      if (document?.testId && !document.patientTestId && !document.employeeLeaveId
        && !document.userId && hasAnyRole(req.authUser!.roles, clinicalRoles)) {
        return [req.authUser!.userId];
      }
      return documentOwnerIds(req.params[paramName], req);
    },
  });

export const createDocumentPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN],
  requireAll: true,
  resolveOwnerIds: async (req) => {
    const owners: Array<string | null | undefined> = [];
    const isHR = hasAnyRole(req.authUser!.roles, [RoleType.HR]);
    if (req.body.userId) owners.push(isHR ? req.authUser!.userId : req.body.userId);
    if (req.body.patientTestId) {
      if (!hasAnyRole(req.authUser!.roles, clinicalRoles)) return [null];
      owners.push(...(await patientTestOwnerIds(req.body.patientTestId)));
    }
    if (req.body.employeeLeaveId) {
      const leave = await prisma.employeeLeave.findUnique({
        where: { id: req.body.employeeLeaveId },
        select: { userId: true },
      });
      owners.push(leave && isHR ? req.authUser!.userId : leave?.userId);
    }
    if (req.body.testId || owners.length === 0) {
      owners.push(null);
    }
    return owners;
  },
});

export const updateDocumentPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN],
  requireAll: true,
  resolveOwnerIds: async (req) => {
    const owners = await documentOwnerIds(req.params.id, req);
    const isHR = hasAnyRole(req.authUser!.roles, [RoleType.HR]);
    if (req.body.userId) owners.push(isHR ? req.authUser!.userId : req.body.userId);
    if (req.body.patientTestId) {
      if (!hasAnyRole(req.authUser!.roles, clinicalRoles)) return [null];
      owners.push(...(await patientTestOwnerIds(req.body.patientTestId)));
    }
    if (req.body.employeeLeaveId) {
      const leave = await prisma.employeeLeave.findUnique({
        where: { id: req.body.employeeLeaveId },
        select: { userId: true },
      });
      owners.push(leave && isHR ? req.authUser!.userId : leave?.userId);
    }
    if (req.body.testId) owners.push(null);
    return owners;
  },
});

const assertOwnedUpload = async (filePath: string, req: Request) => {
  const principal = req.authUser!;
  if (!filePath.startsWith(`users/${principal.dni}/uploads/`)) {
    throw new AppError("No puede vincular archivos cargados por otro usuario", 403);
  }
  // An upload may now belong to a reassigned patient. Creating a second
  // document for the same object must not restore the former owner's access.
  const references = await prisma.document.findMany({
    where: { filePath }, select: { id: true },
  });
  for (const reference of references) {
    const owners = await documentOwnerIds(reference.id, req);
    if (!owners.includes(principal.userId)) {
      throw new AppError("No tiene acceso al archivo vinculado", 403);
    }
  }
};

export const documentFilePathPolicy = async (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  const principal = req.authUser;
  if (!principal) return next(new AppError("Usuario no autenticado", 401));
  if (hasAnyRole(principal.roles, [RoleType.ADMIN]) || req.body.filePath === undefined) {
    return next();
  }
  try {
    if (req.params.id) {
      const existing = await prisma.document.findUnique({
        where: { id: req.params.id }, select: { filePath: true },
      });
      if (existing?.filePath === req.body.filePath) return next();
    }
    await assertOwnedUpload(req.body.filePath, req);
    return next();
  } catch (error) {
    return next(error);
  }
};

export const personnelDocumentUploadsPolicy = async (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  const principal = req.authUser;
  if (!principal) return next(new AppError("Usuario no autenticado", 401));
  if (hasAnyRole(principal.roles, [RoleType.ADMIN])) return next();
  try {
    for (const document of req.body.documents ?? []) {
      if (document.filePath.startsWith(`users/${principal.dni}/uploads/`)) {
        await assertOwnedUpload(document.filePath, req);
        continue;
      }
      const existing = req.params.id && await prisma.document.findFirst({
        where: { userId: req.params.id, filePath: document.filePath, testId: null, patientTestId: null },
        select: { id: true },
      });
      if (!existing) throw new AppError("No puede vincular archivos cargados por otro usuario", 403);
    }
    return next();
  } catch (error) {
    return next(error);
  }
};

export const accountingExpenseByIdPolicy = requireOwnership({
  bypassRoles: [RoleType.ADMIN, RoleType.CASHIER],
  ownerRoles: [RoleType.ADMISSION],
  resolveOwnerIds: async (req) => {
    const expense = await prisma.accountingExpense.findUnique({
      where: { id: req.params.id },
      select: { registeredById: true },
    });
    return [expense?.registeredById];
  },
});

export const admissionOwnExpensePayloadPolicy = (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  const principal = req.authUser;
  if (!principal) {
    return next(new AppError("Usuario no autenticado", 401));
  }

  if (!hasAnyRole(principal.roles, [RoleType.ADMISSION])) {
    return next();
  }

  if (
    (req.body.responsibleId && req.body.responsibleId !== principal.userId) ||
    req.body.monthlyCloseId
  ) {
    return next(
      new AppError("Admisión solo puede registrar y editar sus propios gastos", 403)
    );
  }

  return next();
};

/**
 * Al editarse a sí mismo:
 * - Si reenvía los mismos roles que ya tiene (el formulario siempre los manda),
 *   se acepta y se guardan los demás datos.
 * - Gerencia (ADMIN) puede agregarse o quitarse roles, menos el de Gerente.
 * - Cualquier otro rol no puede cambiar sus propios roles.
 */
export const forbidSelfRoleAssignment = async (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  const principal = req.authUser;
  if (!principal) {
    return next(new AppError("Usuario no autenticado", 401));
  }

  if (req.params.id !== principal.userId || req.body.roles === undefined) {
    return next();
  }

  try {
    const requestedIds = [
      ...new Set((req.body.roles as { roleId: string }[]).map(({ roleId }) => roleId)),
    ];
    const current = await prisma.userRole.findMany({
      where: { userId: principal.userId },
      select: { roleId: true, role: { select: { name: true } } },
    });
    const unchanged =
      current.length === requestedIds.length &&
      current.every(({ roleId }) => requestedIds.includes(roleId));
    if (unchanged) return next();

    if (!hasAnyRole(principal.roles, [RoleType.ADMIN])) {
      return next(new AppError("No puede modificar sus propios roles", 403));
    }

    const adminRoleIds = current
      .filter(({ role }) => role.name === RoleType.ADMIN)
      .map(({ roleId }) => roleId);
    if (!adminRoleIds.every((roleId) => requestedIds.includes(roleId))) {
      return next(new AppError("No puede quitarse su propio rol de Gerente", 403));
    }

    return next();
  } catch (error) {
    return next(error);
  }
};

export const requireOwnDniOrAdmin = (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  const principal = req.authUser;
  if (!principal) {
    return next(new AppError("Usuario no autenticado", 401));
  }
  if (hasAnyRole(principal.roles, [RoleType.ADMIN])) {
    return next();
  }
  // Non-admins also upload on behalf of others (HR for a new employee,
  // clinicians for a patient's test). Keep new objects under the uploader's
  // identity: the document links the recipient, and documentFilePathPolicy only
  // lets non-admins link files under their own users/<dni>/uploads/ prefix.
  req.body = { ...req.body, dni: principal.dni };
  return next();
};
