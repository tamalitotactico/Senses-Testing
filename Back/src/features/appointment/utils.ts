import { CLINICAL_PROVIDERS } from "../../common/auth/roleAccess";
import { AppError } from "../../common/utils";
import prisma from "../../lib/prisma";
import { AppointmentFilterType } from "./service";

export const validateEntityExists = async (
  id: string,
  filterType: AppointmentFilterType
) => {
  let entity;
  let errorMessage: string;

  switch (filterType) {
    case "patient":
      entity = await prisma.patient.findUnique({ where: { id } });
      errorMessage = "El paciente no existe";
      break;
    case "office":
      entity = await prisma.office.findUnique({ where: { id } });
      errorMessage = "La oficina no existe";
      break;
    case "psychologist":
      entity = await prisma.user.findUnique({
        where: {
          id,
          roles: {
            some: {
              role: {
                name: { in: [...CLINICAL_PROVIDERS] },
              },
            },
          },
        },
      });
      errorMessage = "El psicólogo no existe";
      break;
    default:
      throw new AppError("Tipo de filtro no válido", 400);
  }

  if (!entity) {
    throw new AppError(errorMessage, 404);
  }
};

export const buildWhereClause = (
  id: string,
  filterType: AppointmentFilterType
) => {
  switch (filterType) {
    case "patient":
      return { patientId: id };
    case "office":
      return { officeId: id };
    case "psychologist":
      return {
        userId: id,
        user: { roles: { some: { role: { name: { in: [...CLINICAL_PROVIDERS] } } } } },
      };
    default:
      throw new AppError("Tipo de filtro no válido", 400);
  }
};

const CLINIC_TIME_ZONE = "America/Lima";

const clinicDateFormatter = new Intl.DateTimeFormat("es-PE", {
  timeZone: CLINIC_TIME_ZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

const clinicTimeFormatter = new Intl.DateTimeFormat("es-PE", {
  timeZone: CLINIC_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "lunes, 8 de diciembre de 2026" en hora de la clínica. */
export const formatClinicDate = (date: Date) => clinicDateFormatter.format(date);

/** "el lunes, 8 de diciembre de 2026 de 07:00 a 08:00" en hora de la clínica. */
export const formatAppointmentRange = (start: Date, end: Date) =>
  `el ${formatClinicDate(start)} de ${clinicTimeFormatter.format(start)} a ${clinicTimeFormatter.format(end)}`;
