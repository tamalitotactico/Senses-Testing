import type { Prisma } from "@prisma/client";
import { AppError } from "../../common/utils";
import prisma from "../../lib/prisma";
import {
  GetAllClinicalHistoriesInput,
  GetClinicalHistoryByIdInput,
  GetClinicalHistoryByPatientIdInput,
} from "./schema";

const clinicalProfessionalSelect = {
  id: true,
  firstName: true,
  lastName: true,
} satisfies Prisma.UserSelect;

export const getClinicalHistoryByPatientIdService = async ({
  patientId,
}: GetClinicalHistoryByPatientIdInput) => {
  const patientWithHistory = await prisma.patient.findUnique({
    where: { id: patientId },
    include: {
      clinicalHistory: {
        include: {
          patientTests: {
            include: {
              completedBy: {
                select: clinicalProfessionalSelect,
              },
              document: true,
              test: {
                include: {
                  evaluation: true,
                },
              },
            },
          },
          patient: {
            include: {
              psychologist: {
                select: clinicalProfessionalSelect,
              },
              district: {
                include: {
                  province: {
                    include: {
                      region: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!patientWithHistory) {
    throw new AppError("Paciente no encontrado", 404);
  }

  if (!patientWithHistory.clinicalHistory) {
    throw new AppError("Historia clínica del paciente no encontrado", 404);
  }

  return patientWithHistory.clinicalHistory;
};

export const getAllClinicalHistoriesService = async ({
  page,
  take,
  search,
}: GetAllClinicalHistoriesInput) => {
  const q = typeof search === "string" ? search.trim() : "";

  const where: Prisma.ClinicalHistoryWhereInput = {};
  if (q.length > 0) {
    where.patient = {
      dni: {
        contains: q,
        mode: "insensitive",
      },
    };
  }
  const clinicalHistoriesDB = await prisma.clinicalHistory.findMany({
    where,
    take: take!,
    skip: (page! - 1) * take!,
    select: {
      id: true,
      displayInt: true,
      patient: {
        select: {
          id: true,
          dni: true,
          firstName: true,
          lastName: true,
          psychologist: {
            select: clinicalProfessionalSelect,
          },
        },
      },
    },
  });

  const totalCount = await prisma.clinicalHistory.count({ where });

  const totalPages = Math.ceil(totalCount / take!);

  return {
    currentPage: page!,
    totalPages,
    clinicalHistories: clinicalHistoriesDB,
  };
};

export const getClinicalHistoryByIdService = async ({
  id,
}: GetClinicalHistoryByIdInput) => {
  const clinicalHistory = await prisma.clinicalHistory.findUnique({
    where: { id },
    include: {
      patientTests: {
        include: {
          completedBy: {
            select: clinicalProfessionalSelect,
          },
          test: {
            include: {
              evaluation: true,
            },
          },
        },
      },
      patient: {
        include: {
          psychologist: {
            select: clinicalProfessionalSelect,
          },
          district: {
            include: {
              province: {
                include: {
                  region: true,
                },
              },
            },
          },
        },
      },
    },
  });
  if (!clinicalHistory) {
    throw new AppError("Historia clínica no encontrada", 404);
  }

  return clinicalHistory;
};
