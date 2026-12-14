import api from "@/api/api";
import { normalizeEvaluationName } from "../utils/evaluationNames";
import type {
  CreateEvaluationPayload,
  UpdateEvaluationPayload,
} from "@/shared/interfaces/models";

export interface PaginatedQuery {
  page: number;
  take: number;
  search?: string;
}

export const getAllEvaluationsApi = async ({
  page,
  take,
  search = "",
}: PaginatedQuery) => {
  const response = await api.get(`/api/v1/evaluations/list`, {
    params: {
      page,
      take,
      search,
    },
  });
  return response.data;
};

export const getEvaluationByIdApi = async (id: string) => {
  const response = await api.get(`/api/v1/evaluations/${id}`);
  return response.data;
};

// Revisar todas las páginas, incluidas las evaluaciones inactivas.
export const evaluationNameExistsApi = async (name: string, excludingId?: string) => {
  let page = 1;
  let totalPages = 1;
  do {
    const data = await getAllEvaluationsApi({ page, take: 100 });
    if (!Array.isArray(data.evaluations) || !Number.isInteger(data.totalPages) || data.totalPages < 0) {
      throw new Error("No se pudo validar el catálogo de evaluaciones");
    }
    if (data.evaluations.some((item: { id: string; name: string }) =>
      item.id !== excludingId && normalizeEvaluationName(item.name) === normalizeEvaluationName(name))) return true;
    totalPages = data.totalPages;
    page += 1;
  } while (page <= totalPages);
  return false;
};

export const getSectionsOrdersApi = async () => {
  const response = await api.get(`/api/v1/evaluations/sections/orders`);
  return response.data;
};

interface SectionOrderUpdate {
  evaluations: { id: string; sectionOrder: number }[];
}

export const updateSectionsOrdersApi = async ({
  evaluations,
}: SectionOrderUpdate) => {
  const response = await api.put(`/api/v1/evaluations/sections/orders`, {
    evaluations,
  });
  return response.data;
};

export const createEvaluationApi = async ({
  evaluationToCreate,
}: {
  evaluationToCreate: CreateEvaluationPayload;
}) => {
  const response = await api.post(`/api/v1/evaluations`, {
    ...evaluationToCreate,
  });

  return response.data;
};

export const updateEvaluationApi = async ({
  id,
  evaluationToUpdate,
}: {
  id: string;
  evaluationToUpdate: UpdateEvaluationPayload;
}) => {
  const response = await api.put(`/api/v1/evaluations/${id}`, {
    ...evaluationToUpdate,
  });

  return response.data;
};

export const updateEvaluationStatusApi = async ({
  id,
  isActive,
}: {
  id: string;
  isActive: boolean;
}) => {
  const response = await api.put(`/api/v1/evaluations/status/${id}`, {
    isActive,
  });
  return response.data;
};

export const deleteEvaluationApi = async (id: string) => {
  const response = await api.delete(`/api/v1/evaluations/${id}`);
  return response.data;
};
