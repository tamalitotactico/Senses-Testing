import { AppointmentStatus, Prisma, RoleType, WeekDay } from "@prisma/client";
import { AppError } from "../../common/utils";
import prisma from "../../lib/prisma";
import { CLINICAL_PROVIDERS } from "../../common/auth/roleAccess";
import { EmailDeliveryError, sendEmail } from "../email/service";
import { activationFrontendUrl, emailConfiguration } from "../email/config";
import { activationEmailTemplate } from "../email/templates";
import type {
  CreateUserInput,
  GetAllUsersPaginatedInput,
  GetAvailablePsychologistsByDateAndNameInput,
  GetPsychologistByNameInput,
  GetUsersByNameInput,
  UpdateUserInput,
} from "./schema";
import { generateSecureToken } from "../../common/utils/tokensAccountUtils";
import { getUrlFileByFilePath } from "../../common/utils/getUrlFileByFilePath";
import { prepareRoleAssignment } from "./roleAssignment";
import { assertWorkSchedulesAvailable } from "../workSchedules/service";

export const createUserService = async (
  data: CreateUserInput,
  effectiveRole: RoleType
) => {
  const userExists = await prisma.user.findUnique({
    where: {
      email: data.email,
    },
  });

  if (userExists) {
    throw new AppError("El usuario ya existe. Por favor, inicie sesión", 409);
  }

  const dniInUse = await prisma.user.findUnique({
    where: { dni: data.dni },
    select: { id: true },
  });

  if (dniInUse) {
    throw new AppError("Ya existe un usuario con ese DNI", 409);
  }

  // Solo Gerencia asigna roles. RR.HH. crea el usuario sin roles.
  if (effectiveRole === RoleType.ADMIN && !data.roles?.length) {
    throw new AppError("Debe asignar al menos un rol", 400);
  }

  // Fail fast on missing email settings before writing anything.
  emailConfiguration();
  const frontendUrl = activationFrontendUrl();

  // The provider call happens after the commit: a slow provider must not keep
  // the interactive transaction open (Prisma closes it after 5 s).
  const { user, activationToken } = await prisma.$transaction(async (tx) => {
    const { documents, roles = [], workSchedule, staffSchedule, ...restData } = data;
    const assignableRoleIds = roles.length > 0
      ? (await prepareRoleAssignment(tx, roles, effectiveRole)) ?? []
      : [];

    const user = await tx.user.create({
      data: {
        ...restData,
        password: "", // temporal until user verifies its account
        isActive: false,
        isEmailVerified: false,
      },
    });

    if (assignableRoleIds.length > 0) {
      const userRoles = assignableRoleIds.map((roleId) => ({
        userId: user.id,
        roleId,
      }));

      await tx.userRole.createMany({
        data: userRoles,
        skipDuplicates: true,
      });
    }

    if (documents && documents.length > 0) {
      const userDocuments = documents.map(({ name, type, filePath }) => ({
        userId: user.id,
        name,
        type,
        filePath,
      }));

      await tx.document.createMany({
        data: userDocuments,
      });
    }

    if (workSchedule && workSchedule.length > 0) {
      const userWorkSchedules = toWorkScheduleRows(workSchedule, user.id);
      await assertWorkSchedulesAvailable(tx, userWorkSchedules);

      await tx.workSchedule.createMany({
        data: userWorkSchedules,
      });
    }

    if (staffSchedule && staffSchedule.length > 0) {
      checkStaffScheduleOverlap(staffSchedule);
      const userStaffSchedules = staffSchedule.map((schedule: any) => {
        const normStart = schedule.startTime.length === 5 ? `${schedule.startTime}:00` : schedule.startTime;
        const normEnd = schedule.endTime.length === 5 ? `${schedule.endTime}:00` : schedule.endTime;
        return {
          day: schedule.day,
          userId: user.id,
          locationId: schedule.locationId ?? null,
          startTime: new Date(`1970-01-01T${normStart}Z`),
          endTime: new Date(`1970-01-01T${normEnd}Z`),
        };
      });
      await tx.staffSchedule.createMany({
        data: userStaffSchedules,
      });
    }

    const activationToken = generateSecureToken();

    await tx.authToken.create({
      data: {
        token: activationToken,
        type: "ACCOUNT_ACTIVATION",
        userId: user.id,
      },
    });

    return { user, activationToken };
  });

  const activationLink = `${frontendUrl}/auth/activate-account?token=${activationToken}`;

  try {
    await sendEmail({
      subject: "Bienvenido a Senses Psicologo S.A.C.",
      to: user.email,
      html: activationEmailTemplate(
        `${user.firstName} ${user.lastName}`,
        user.email,
        activationLink
      ),
    });
  } catch (error) {
    // Without the email the account can never be activated, so undo the
    // registration and let the operator retry with the same address.
    const code = error instanceof EmailDeliveryError ? error.code : "UNKNOWN";
    console.error(`[Users] Activation email failed (${code}); rolling back user ${user.id}`);
    await removeUnactivatedUser(user.id).catch((cleanupError) => {
      console.error(
        `[Users] Could not roll back user ${user.id}:`,
        cleanupError instanceof Error ? cleanupError.message : cleanupError
      );
    });
    throw new AppError(
      "No se pudo enviar el correo de activación, por lo que el usuario no fue creado. Inténtalo nuevamente.",
      503
    );
  }

  const { password, ...restUser } = user;
  return restUser;
};

// Las horas llegan como "HH:mm:ss" y se guardan sobre una fecha fija; solo importa la hora.
const toWorkScheduleRows = (
  schedules: NonNullable<CreateUserInput["workSchedule"]>,
  userId: string
) =>
  schedules.map((schedule) => ({
    day: schedule.day,
    officeId: schedule.officeId,
    userId,
    startTime: new Date(`1970-01-01T${schedule.startTime}Z`),
    endTime: new Date(`1970-01-01T${schedule.endTime}Z`),
  }));

// StaffSchedule and AuthToken cascade; the remaining relations do not.
const removeUnactivatedUser = (userId: string) =>
  prisma.$transaction([
    prisma.userRole.deleteMany({ where: { userId } }),
    prisma.document.deleteMany({ where: { userId } }),
    prisma.workSchedule.deleteMany({ where: { userId } }),
    prisma.user.delete({ where: { id: userId } }),
  ]);

const checkStaffScheduleOverlap = (schedules: any[]) => {
  for (let i = 0; i < schedules.length; i++) {
    const s1 = schedules[i];
    const norm1Start = s1.startTime.length === 5 ? `${s1.startTime}:00` : s1.startTime;
    const norm1End = s1.endTime.length === 5 ? `${s1.endTime}:00` : s1.endTime;
    const s1Start = new Date(`1970-01-01T${norm1Start}Z`).getTime();
    const s1End = new Date(`1970-01-01T${norm1End}Z`).getTime();
    for (let j = i + 1; j < schedules.length; j++) {
      const s2 = schedules[j];
      if (s1.day !== s2.day) continue;
      const norm2Start = s2.startTime.length === 5 ? `${s2.startTime}:00` : s2.startTime;
      const norm2End = s2.endTime.length === 5 ? `${s2.endTime}:00` : s2.endTime;
      const s2Start = new Date(`1970-01-01T${norm2Start}Z`).getTime();
      const s2End = new Date(`1970-01-01T${norm2End}Z`).getTime();
      if (s1Start < s2End && s2Start < s1End) {
        throw new AppError(`Solapamiento en el horario de asistencia del día ${s1.day}`, 409);
      }
    }
  }
};

// Operational scheduling data; deliberately excludes personnel documents and account data.
export const getPsychologistSchedulingService = async (userId: string) => {
  const user = await prisma.user.findFirst({
    where: { id: userId, roles: { some: { role: { name: { in: [...CLINICAL_PROVIDERS] } } } } },
    select: {
      id: true, firstName: true, lastName: true,
      workSchedule: {
        select: {
          id: true, day: true, startTime: true, endTime: true, officeId: true,
          office: { select: { id: true, name: true, type: true,
            location: { select: { id: true, name: true, address: true } } } },
        },
        orderBy: { day: "asc" },
      },
    },
  });
  if (!user) throw new AppError("Profesional no encontrado", 404);
  return user;
};

export const getUserByIdService = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      dni: true,
      email: true,
      csp: true,
      isActive: true,
      isEmailVerified: true,
      psychologistId: true,
      attendanceRequired: true,
      createdAt: true,
      updatedAt: true,
      psychologist: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          dni: true,
          email: true,
        },
      },
      roles: {
        select: {
          role: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
      documents: {
        where: { testId: null, patientTestId: null },
        select: {
          id: true,
          name: true,
          type: true,
          fileUrl: true,
          filePath: true,
          bucketName: true,
          createdAt: true,
          updatedAt: true,
        },
      },
      workSchedule: {
        select: {
          id: true,
          day: true,
          startTime: true,
          endTime: true,
          office: {
            select: {
              id: true,
              name: true,
              type: true,
              location: {
                select: {
                  id: true,
                  name: true,
                  address: true,
                },
              },
            },
          },
        },
        orderBy: {
          day: "asc",
        },
      },
      staffSchedules: {
        select: {
          id: true,
          day: true,
          startTime: true,
          endTime: true,
          location: { select: { id: true, name: true } },
        },
        orderBy: {
          day: "asc",
        },
      },
    },
  });

  if (!user) {
    throw new AppError("Usuario no encontrado", 404);
  }

  const documentsToReturn = await Promise.all(
    user.documents.map(async (doc) => {
      // Valida que filePath exista y no esté vacío
      if (!doc.filePath || doc.filePath.trim() === "") {
        console.warn(`⚠️ Documento ${doc.id} sin filePath`);
        return {
          ...doc,
          fileUrl: null,
        };
      }

      try {
        const fileUrl = await getUrlFileByFilePath(doc.filePath.trim());
        return {
          ...doc,
          fileUrl,
        };
      } catch (error) {
        console.error(`❌ Error obteniendo URL para ${doc.filePath}:`, error);
        return {
          ...doc,
          fileUrl: null,
        };
      }
    })
  );

  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    fullName: `${user.firstName} ${user.lastName}`,
    dni: user.dni,
    email: user.email,
    csp: user.csp,
    isActive: user.isActive,
    isEmailVerified: user.isEmailVerified,
    psychologistId: user.psychologistId,
    psychologist: user.psychologist
      ? {
          id: user.psychologist.id,
          firstName: user.psychologist.firstName,
          lastName: user.psychologist.lastName,
          fullName: `${user.psychologist.firstName} ${user.psychologist.lastName}`,
          dni: user.psychologist.dni,
          email: user.psychologist.email,
        }
      : null,
    roles: user.roles.map(({ role }) => role),
    documents: documentsToReturn.map((doc) => ({
      id: doc.id,
      name: doc.name,
      type: doc.type,
      fileUrl: doc.fileUrl,
      filePath: doc.filePath,
      bucketName: doc.bucketName,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    })),
    attendanceRequired: user.attendanceRequired,
    staffSchedule: (user.staffSchedules || []).map((schedule) => ({
      id: schedule.id,
      day: schedule.day,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      location: schedule.location,
    })),
    workSchedule: user.workSchedule.map((schedule) => ({
      id: schedule.id,
      day: schedule.day,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      office: schedule.office,
    })),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
};

export const getAllUsersService = async ({
  page,
  take,
  search,
}: GetAllUsersPaginatedInput) => {
  console.log({ page, take, search });
  const usersDB = await prisma.user.findMany({
    take: take!,
    skip: (page! - 1) * take!,
    where: {
      dni: {
        startsWith: search,
      },
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      isActive: true,
      attendanceRequired: true,
      roles: {
        select: {
          role: {
            select: {
              name: true,
            },
          },
        },
      },
      workSchedule: { select: { office: { select: { location: { select: { name: true } } } } } },
      staffSchedules: { select: { location: { select: { name: true } } } },
    },
  });

  const users = usersDB.map(({ workSchedule, staffSchedules, ...user }) => ({
    ...user,
    // Sedes del usuario: las de sus consultorios (psicólogo/interno) y las de sus bloques de asistencia.
    locations: [
      ...new Set([
        ...workSchedule.map(({ office }) => office.location.name),
        ...staffSchedules.flatMap(({ location }) => (location ? [location.name] : [])),
      ]),
    ],
  }));

  const totalPages = Math.ceil(
    (await prisma.user.count({
      where: {
        dni: {
          startsWith: search,
        },
      },
    })) / take!
  );

  return {
    currentPage: page!,
    totalPages,
    users,
  };
};
export const getAllPsychologistSmallService = async (
  { page, take, search = "" }: GetAllUsersPaginatedInput,
  effectiveRole: RoleType
) => {
  const isCashier = effectiveRole === RoleType.CASHIER;
  const where: Prisma.UserWhereInput = {
    roles: {
      some: { role: { name: { in: [...CLINICAL_PROVIDERS] } } },
    },
    // Caja must not infer a hidden DNI by probing successive prefixes.
    ...(isCashier
      ? {
          OR: [
            { firstName: { contains: search, mode: "insensitive" } },
            { lastName: { contains: search, mode: "insensitive" } },
          ],
        }
      : { dni: { startsWith: search } }),
  };
  const psychologistDb = await prisma.user.findMany({
    take: take!,
    skip: (page! - 1) * take!,
    where,
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: !isCashier,
      isActive: !isCashier,
      // La sede se deduce de los consultorios de su horario laboral (puede atender en varias).
      workSchedule: {
        select: { office: { select: { location: { select: { id: true, name: true } } } } },
      },
    },
  });

  const totalPages = Math.ceil(
    (await prisma.user.count({ where })) / take!
  );

  return {
    currentPage: page!,
    totalPages,
    psychologists: psychologistDb.map(({ workSchedule, ...psychologist }) => ({
      ...psychologist,
      locations: [
        ...new Map(
          workSchedule.map(({ office }) => [office.location.id, office.location])
        ).values(),
      ].sort((a, b) => a.name.localeCompare(b.name, "es")),
    })),
  };
};

export const updateUserService = async (
  data: UpdateUserInput,
  effectiveRole: RoleType
) => {
  const { id } = data.params;

  const userExists = await prisma.user.findUnique({
    where: { id },
  });
  if (!userExists) {
    throw new AppError("Usuario no encontrado", 404);
  }
  const updatedUser = await prisma.$transaction(async (tx) => {
    const { documents, roles, workSchedule, staffSchedule, ...restData } = data.body;
    const assignableRoleIds = roles === undefined
      ? undefined
      : await prepareRoleAssignment(tx, roles, effectiveRole, id);
    const user = await tx.user.update({
      where: { id },
      data: restData,
      include: {
        roles: {
          select: {
            role: true,
          },
        },
        documents: { where: { testId: null, patientTestId: null } },
      },
    });
    if (assignableRoleIds !== undefined) {
      const userRoles = assignableRoleIds.map((roleId) => ({
        userId: user.id,
        roleId,
      }));
      // Solo llega aquí Gerencia: prepareRoleAssignment rechaza cambios de RR.HH.
      await tx.userRole.deleteMany({ where: { userId: user.id } });
      if (userRoles.length > 0) {
        await tx.userRole.createMany({
          data: userRoles,
          skipDuplicates: true,
        });
      }
      user.roles = await tx.userRole.findMany({
        where: { userId: user.id },
        select: { role: true },
      });
    }
    if (documents && documents.length > 0) {
      const userDocuments = documents.map(({ name, type, filePath }) => ({
        userId: user.id,
        name,
        type,
        filePath,
      }));
      const namesToDelete = documents.map((doc) => doc.name);

      await tx.document.deleteMany({
        where: {
          userId: user.id,
          name: { in: namesToDelete },
          testId: null,
          patientTestId: null,
        },
      });

      await tx.document.createMany({
        data: userDocuments,
        skipDuplicates: true,
      });
    }

    if (workSchedule) {
      const userWorkSchedules = toWorkScheduleRows(workSchedule, user.id);
      // Los horarios propios se reemplazan completos, así que solo cuentan los de otros profesionales.
      await assertWorkSchedulesAvailable(tx, userWorkSchedules, { excludeUserId: id });

      // eliminar todos los horarios de trabajo existentes para este usuario
      await tx.workSchedule.deleteMany({
        where: { userId: user.id },
      });

      if (userWorkSchedules.length > 0) {
        await tx.workSchedule.createMany({
          data: userWorkSchedules,
        });
      }
    }

    if (staffSchedule !== undefined) {
      checkStaffScheduleOverlap(staffSchedule);
      await tx.staffSchedule.deleteMany({
        where: { userId: user.id },
      });
      if (staffSchedule.length > 0) {
        const userStaffSchedules = staffSchedule.map((schedule: any) => {
          const normStart = schedule.startTime.length === 5 ? `${schedule.startTime}:00` : schedule.startTime;
          const normEnd = schedule.endTime.length === 5 ? `${schedule.endTime}:00` : schedule.endTime;
          return {
            day: schedule.day,
            userId: user.id,
            locationId: schedule.locationId ?? null,
            startTime: new Date(`1970-01-01T${normStart}Z`),
            endTime: new Date(`1970-01-01T${normEnd}Z`),
          };
        });
        await tx.staffSchedule.createMany({
          data: userStaffSchedules,
        });
      }
    }

    const { password, ...restUser } = user;
    return restUser;
  });
  return updatedUser;
};

export const getPsychologistsByNameService = async ({
  searchQuery,
}: GetPsychologistByNameInput) => {
  try {
    const psychologistsFound = await prisma.user.findMany({
      where: {
        isActive: true,

        roles: {
          some: {
            role: {
              name: { in: [...CLINICAL_PROVIDERS] },
            },
          },
        },

        ...(searchQuery && {
          OR: [
            {
              firstName: {
                contains: searchQuery,
                mode: "insensitive", // No distingue entre mayúsculas y minúsculas
              },
            },
            {
              lastName: {
                contains: searchQuery,
                mode: "insensitive",
              },
            },
          ],
        }),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        dni: true,
        roles: {
          where: { role: { name: { in: [...CLINICAL_PROVIDERS] } } },
          select: {
            role: {
              select: {
                name: true,
              },
            },
          },
        },
      },
      orderBy: [
        {
          firstName: "asc",
        },
        {
          lastName: "asc",
        },
      ],
    });

    return psychologistsFound.map((user) => ({
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      dni: user.dni,
      roles: user.roles,
    }));
  } catch (error) {
    // Manejo de errores consistente con tus otros servicios
    console.error("Error fetching psychologists by name:", error);
    throw new AppError("Error en la consulta de psicólogos");
  }
};

export const getAvailablePsychologistsByDateAndNameService = async ({
  endDate,
  startDate,
  searchQuery,
  currentAppointmentId,
}: GetAvailablePsychologistsByDateAndNameInput) => {
  try {
    console.log("Raw input (UTC):", { startDate, endDate, searchQuery });

    // Obtener los días de la semana del rango de fechas (ajustar a GMT-5 solo para determinar el día)
    const getWeekDaysFromRange = (start: Date, end: Date): WeekDay[] => {
      const weekDays: WeekDay[] = [];

      // Convertir a hora local SOLO para determinar qué día de la semana es
      const PERU_OFFSET = -5 * 60 * 60 * 1000;
      const startLocal = new Date(start.getTime() + PERU_OFFSET);
      const endLocal = new Date(end.getTime() + PERU_OFFSET);

      const current = new Date(startLocal);

      while (current <= endLocal) {
        const dayIndex = current.getDay();
        const weekDayMap: { [key: number]: WeekDay } = {
          1: WeekDay.MONDAY,
          2: WeekDay.TUESDAY,
          3: WeekDay.WEDNESDAY,
          4: WeekDay.THURSDAY,
          5: WeekDay.FRIDAY,
        };

        const weekDay = weekDayMap[dayIndex];
        if (weekDay && !weekDays.includes(weekDay)) {
          weekDays.push(weekDay);
        }

        current.setDate(current.getDate() + 1);
      }

      return weekDays;
    };

    const requiredWeekDays = getWeekDaysFromRange(
      new Date(startDate),
      new Date(endDate)
    );

    console.log("Required weekdays:", requiredWeekDays);

    const availablePsychologists = await prisma.user.findMany({
      where: {
        roles: {
          some: {
            role: {
              name: { in: [...CLINICAL_PROVIDERS] },
            },
          },
        },
        isActive: true,
        ...(searchQuery && {
          OR: [
            {
              firstName: {
                contains: searchQuery,
                mode: "insensitive",
              },
            },
            {
              lastName: {
                contains: searchQuery,
                mode: "insensitive",
              },
            },
          ],
        }),
        // NO tener permisos de ausencia activos en el rango de fechas
        employeeLeaves: {
          none: {
            isActive: true,
            OR: [
              {
                startDate: {
                  gte: new Date(startDate),
                  lte: new Date(endDate),
                },
              },
              {
                endDate: {
                  gte: new Date(startDate),
                  lte: new Date(endDate),
                },
              },
              {
                AND: [
                  {
                    startDate: {
                      lte: new Date(startDate),
                    },
                  },
                  {
                    endDate: {
                      gte: new Date(endDate),
                    },
                  },
                ],
              },
            ],
          },
        },
        // NO tener citas programadas en el rango de fechas
        appointments: {
          none: {
            status: {
              not: AppointmentStatus.CANCELED,
            },
            ...(currentAppointmentId && { id: { not: currentAppointmentId } }),
            OR: [
              {
                startDate: {
                  gte: new Date(startDate),
                  lt: new Date(endDate),
                },
              },
              {
                endDate: {
                  gt: new Date(startDate),
                  lte: new Date(endDate),
                },
              },
              {
                AND: [
                  {
                    startDate: {
                      lte: new Date(startDate),
                    },
                  },
                  {
                    endDate: {
                      gte: new Date(endDate),
                    },
                  },
                ],
              },
            ],
          },
        },
        // TENER días de trabajo habilitados para los días requeridos
        workSchedule: {
          some: {
            day: {
              in: requiredWeekDays,
            },
          },
        },
      },
      select: {
        firstName: true,
        id: true,
        lastName: true,
        dni: true,
        workSchedule: {
          select: { day: true, startTime: true, endTime: true },
        },
      },
      orderBy: [
        {
          firstName: "asc",
        },
        {
          lastName: "asc",
        },
      ],
    });

    console.log("Found psychologists:", availablePsychologists.length);

    // Filtrar por horarios de trabajo - COMPARAR TODO EN UTC
    const startDateObj = new Date(startDate);
    const endDateObj = new Date(endDate);

    const requestStartTime =
      startDateObj.getUTCHours() * 60 + startDateObj.getUTCMinutes();
    const requestEndTime =
      endDateObj.getUTCHours() * 60 + endDateObj.getUTCMinutes();

    // Detectar si el request cruza medianoche
    const crossesMidnight = requestEndTime < requestStartTime;

    console.log("Request time range (UTC minutes):", {
      requestStartTime,
      requestEndTime,
      crossesMidnight,
    });

    const filteredPsychologists = availablePsychologists.filter(
      (psychologist) => {
        const hasValidSchedule = psychologist.workSchedule.some((schedule) => {
          // Comparar horarios en UTC (minutos desde medianoche UTC)
          const scheduleStartTime =
            schedule.startTime.getUTCHours() * 60 +
            schedule.startTime.getUTCMinutes();
          const scheduleEndTime =
            schedule.endTime.getUTCHours() * 60 +
            schedule.endTime.getUTCMinutes();

          const dayMatches = requiredWeekDays.includes(schedule.day);

          let timeMatches = false;

          // Detectar si el horario del psicólogo cruza medianoche
          const scheduleCrossesMidnight = scheduleEndTime < scheduleStartTime;

          if (crossesMidnight && scheduleCrossesMidnight) {
            // Ambos cruzan medianoche - verificar solapamiento complejo
            timeMatches =
              scheduleStartTime <= requestStartTime ||
              scheduleEndTime >= requestEndTime;
          } else if (crossesMidnight && !scheduleCrossesMidnight) {
            // Solo el request cruza medianoche, el schedule no
            // El schedule debe cubrir desde requestStart hasta el final del día
            timeMatches =
              scheduleStartTime <= requestStartTime &&
              scheduleEndTime >= requestStartTime;
          } else if (!crossesMidnight && scheduleCrossesMidnight) {
            // Solo el schedule cruza medianoche, el request no
            // Verificar si el request cae dentro del rango del schedule
            timeMatches =
              (scheduleStartTime <= requestStartTime &&
                scheduleStartTime <= requestEndTime) ||
              (scheduleEndTime >= requestStartTime &&
                scheduleEndTime >= requestEndTime) ||
              (scheduleStartTime <= requestStartTime &&
                scheduleEndTime >= requestEndTime);
          } else {
            // Ninguno cruza medianoche - comparación simple
            timeMatches =
              scheduleStartTime <= requestStartTime &&
              scheduleEndTime >= requestEndTime;
          }

          console.log(`Schedule check for ${psychologist.firstName}:`, {
            day: schedule.day,
            dayMatches,
            scheduleStartTime: `${Math.floor(scheduleStartTime / 60)}:${(
              scheduleStartTime % 60
            )
              .toString()
              .padStart(2, "0")} UTC`,
            scheduleEndTime: `${Math.floor(scheduleEndTime / 60)}:${(
              scheduleEndTime % 60
            )
              .toString()
              .padStart(2, "0")} UTC`,
            requestStartTime: `${Math.floor(requestStartTime / 60)}:${(
              requestStartTime % 60
            )
              .toString()
              .padStart(2, "0")} UTC`,
            requestEndTime: `${Math.floor(requestEndTime / 60)}:${(
              requestEndTime % 60
            )
              .toString()
              .padStart(2, "0")} UTC`,
            crossesMidnight,
            scheduleCrossesMidnight,
            timeMatches,
            valid: dayMatches && timeMatches,
          });

          return dayMatches && timeMatches;
        });

        return hasValidSchedule;
      }
    );

    console.log("Filtered psychologists:", filteredPsychologists.length);

    return filteredPsychologists.map((user) => ({
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      dni: user.dni,
    }));
  } catch (error) {
    console.error("Error fetching available psychologists:", error);
    throw new AppError("Error al obtener psicólogos disponibles");
  }
};
export const getUsersByNameService = async ({
  searchQuery,
}: GetUsersByNameInput) => {
  try {
    const usersFound = await prisma.user.findMany({
      where: {
        isActive: true,
        ...(searchQuery && {
          OR: [
            {
              firstName: {
                contains: searchQuery,
                mode: "insensitive",
              },
            },
            {
              lastName: {
                contains: searchQuery,
                mode: "insensitive",
              },
            },
          ],
        }),
      },
      select: {
        firstName: true,
        id: true,
        lastName: true,
        dni: true,
      },
      orderBy: [
        {
          firstName: "asc",
        },
        {
          lastName: "asc",
        },
      ],
    });

    return usersFound.map((user) => ({
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      dni: user.dni,
    }));
  } catch (error) {
    console.error("Error fetching available psychologists:", error);
    throw new AppError("Error al obtener psicólogos disponibles");
  }
};
