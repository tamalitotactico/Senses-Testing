import { randomUUID } from "node:crypto";
import { Prisma, RoleType, SuggestionChannel, SuggestionHistoryEvent, SuggestionRecordType, SuggestionStatus } from "@prisma/client";
import prisma from "../../lib/prisma";
import { AppError } from "../../common/utils";
import { SUGGESTION_SENDERS } from "../../common/auth/roleAccess";
import type {
  CreatePhysicalSuggestionInput, ListSuggestionsQuery,
  UpdateSuggestionInput, CreateSuggestionActionInput, UpdateSuggestionActionInput,
} from "./schema";
import { suggestionDetailSelect, suggestionListSelect, suggestionReceiptSelect } from "./constants/selects";
import { buildSuggestionWhere } from "./utils/filters";

type SuggestionActor = { userId: string; roles: RoleType[] };
type SuggestionDetail = Prisma.SuggestionGetPayload<{ select: typeof suggestionDetailSelect }>;
type Mutation = {
  data: Prisma.SuggestionUpdateManyMutationInput;
  event: SuggestionHistoryEvent;
  details: Prisma.InputJsonObject;
  action?: Prisma.SuggestionActionCreateWithoutSuggestionInput;
  actionUpdate?: { id: string; data: Prisma.SuggestionActionUpdateManyMutationInput };
};

const consistentRead = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead };
const codePrefixes: Record<SuggestionRecordType, string> = {
  SUGGESTION: "SUG", OBSERVATION: "OBS", RECOGNITION: "REC", IMPROVEMENT_NEEDED: "SIT",
};
const versionConflict = () => new AppError("La sugerencia fue modificada. Actualice el detalle antes de continuar", 409);

async function findSuggestion(tx: Prisma.TransactionClient, id: string) {
  const suggestion = await tx.suggestion.findUnique({ where: { id }, select: suggestionDetailSelect });
  if (!suggestion) throw new AppError("Sugerencia no encontrada", 404);
  return suggestion;
}

function requireOpen(suggestion: SuggestionDetail) {
  if (suggestion.status === SuggestionStatus.CLOSED) {
    throw new AppError("Reabra el registro antes de modificarlo", 409);
  }
}

function suggestionCode(type: SuggestionRecordType, date: Date, number: number) {
  const year = new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "America/Lima" }).format(date);
  return `${codePrefixes[type]}-${year}-${String(number).padStart(3, "0")}`;
}

async function receiveSuggestion(
  input: CreatePhysicalSuggestionInput,
  channel: typeof SuggestionChannel.SYSTEM | typeof SuggestionChannel.PHYSICAL_FORM,
  userId: string,
) {
  const now = new Date();
  const isAnonymous = !input.contactConsent;
  return prisma.$transaction(async (tx) => {
    const suggestion = await tx.suggestion.create({
      data: {
        // The temporary code stays inside this transaction until number is available.
        code: randomUUID(), channel, recordType: input.recordType, area: input.area, areaOther: input.areaOther,
        respondentType: input.respondentType, respondentTypeOther: input.respondentTypeOther,
        message: input.message, improvementProposal: input.improvementProposal,
        perceivedImportance: input.perceivedImportance ?? null, isAnonymous,
        authorId: !isAnonymous && channel === SuggestionChannel.SYSTEM ? userId : null,
        contactConsent: input.contactConsent,
        contactName: isAnonymous ? null : input.contactName,
        contactPhone: isAnonymous ? null : input.contactPhone,
        contactConsentAt: input.contactConsent ? now : null,
        status: SuggestionStatus.NEW, version: 1, createdAt: now,
      },
      select: { id: true, number: true },
    });
    const receipt = await tx.suggestion.update({
      where: { id: suggestion.id },
      data: { code: suggestionCode(input.recordType, now, suggestion.number), updatedAt: now },
      select: suggestionReceiptSelect,
    });
    await tx.suggestionStatusHistory.create({
      data: {
        suggestionId: receipt.id, event: SuggestionHistoryEvent.RECEIVED,
        fromStatus: SuggestionStatus.NEW, toStatus: SuggestionStatus.NEW, version: 1,
        // Audit only the staff member transcribing paper, never an anonymous sender.
        changedById: channel === SuggestionChannel.PHYSICAL_FORM ? userId : null,
        details: { channel }, createdAt: now,
      },
    });
    return receipt;
  });
}

export function createSuggestion(input: CreatePhysicalSuggestionInput, actor: SuggestionActor) {
  const role = actor.roles[0];
  if (actor.roles.length !== 1 || (role !== RoleType.HR && !SUGGESTION_SENDERS.some((sender) => sender === role))) {
    throw new AppError("Debe seleccionar un rol habilitado para enviar sugerencias", 403);
  }
  const channel = role === RoleType.HR ? SuggestionChannel.PHYSICAL_FORM : SuggestionChannel.SYSTEM;
  return receiveSuggestion(input, channel, actor.userId);
}

export async function listSuggestions(query: ListSuggestionsQuery) {
  const { page, take, ...filters } = query;
  const where = buildSuggestionWhere(filters);
  const [data, total] = await prisma.$transaction([
    prisma.suggestion.findMany({ where, select: suggestionListSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * take, take }),
    prisma.suggestion.count({ where }),
  ], consistentRead);
  return { data, meta: { page, take, total, totalPages: Math.ceil(total / take) } };
}

export function getSuggestionById(id: string) {
  return prisma.$transaction((tx) => findSuggestion(tx, id), consistentRead);
}

// Every management operation shares one version check, transaction and audit trail.
async function mutateSuggestion(
  id: string, expectedVersion: number, actorId: string,
  prepare: (current: SuggestionDetail) => Mutation | null,
) {
  try {
    return await prisma.$transaction(async (tx) => {
      const current = await findSuggestion(tx, id);
      if (current.version !== expectedVersion) throw versionConflict();
      const mutation = prepare(current);
      if (!mutation) return current;
      const updated = await tx.suggestion.updateMany({
        where: { id, version: expectedVersion, status: current.status },
        data: { ...mutation.data, version: { increment: 1 } },
      });
      if (updated.count !== 1) throw versionConflict();
      if (mutation.actionUpdate) {
        const changed = await tx.suggestionAction.updateMany({
          where: { id: mutation.actionUpdate.id, suggestionId: id }, data: mutation.actionUpdate.data,
        });
        if (changed.count !== 1) throw new AppError("Acción no encontrada", 404);
      }
      const action = mutation.action
        ? await tx.suggestionAction.create({ data: { ...mutation.action, suggestion: { connect: { id } } } })
        : null;
      const next = await tx.suggestion.findUniqueOrThrow({ where: { id }, select: { status: true } });
      await tx.suggestionStatusHistory.create({
        data: {
          suggestionId: id, fromStatus: current.status, toStatus: next.status,
          version: expectedVersion + 1, changedById: actorId, event: mutation.event,
          details: { ...mutation.details, ...(action ? { actionId: action.id } : {}) },
        },
      });
      return findSuggestion(tx, id);
    }, consistentRead);
  } catch (error) {
    // A competing write invalidates the snapshot: request a fresh version, never replay it.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") throw versionConflict();
    throw error;
  }
}

export function updateSuggestion(id: string, input: UpdateSuggestionInput, actorId: string) {
  return mutateSuggestion(id, input.expectedVersion, actorId, (current) => {
    if (current.status === SuggestionStatus.CLOSED && input.status !== SuggestionStatus.IN_ANALYSIS) {
      throw new AppError("Un registro cerrado solo puede reabrirse con el estado IN_ANALYSIS", 409);
    }
    const data: Prisma.SuggestionUpdateManyMutationInput = {};
    const details: Record<string, Prisma.InputJsonValue> = {};
    if (input.isRecurrent != null && current.recordType !== "OBSERVATION" && current.recordType !== "IMPROVEMENT_NEEDED") {
      throw new AppError("La recurrencia solo se evalúa en observaciones o situaciones que requieren mejora", 400);
    }
    for (const field of ["priority", "responsible", "status", "isRecurrent"] as const) {
      const value = input[field];
      if (value !== undefined && value !== current[field]) {
        Object.assign(data, { [field]: value });
        details[field] = { before: current[field], after: value };
      }
    }
    if (current.status === SuggestionStatus.CLOSED) {
      return {
        data: { ...data, resultScore: null, closureReason: null, closureJustification: null, closedAt: null },
        event: SuggestionHistoryEvent.REOPENED,
        details: {
          ...details,
          previousClosure: {
            resultScore: current.resultScore, closureReason: current.closureReason,
            closureJustification: current.closureJustification, closedAt: current.closedAt?.toISOString() ?? null,
          },
        },
      };
    }
    if (input.status === SuggestionStatus.CLOSED) {
      // The request schema requires both values whenever status is CLOSED.
      const resultScore = input.resultScore!;
      const closureReason = input.closureReason!;
      const closureJustification = input.closureJustification ?? null;
      const closedAt = new Date();
      return {
        data: { ...data, resultScore, closureReason, closureJustification, closedAt },
        event: SuggestionHistoryEvent.CLOSED,
        details: { ...details, resultScore, closureReason, closureJustification, closedAt: closedAt.toISOString() },
      };
    }
    const changes = Object.keys(data);
    if (!changes.length) return null;
    const event = changes.length === 1 && changes[0] === "status"
      ? SuggestionHistoryEvent.STATUS_CHANGED : SuggestionHistoryEvent.CLASSIFIED;
    return { data, details, event };
  });
}

export function addSuggestionAction(id: string, input: CreateSuggestionActionInput, actorId: string) {
  return mutateSuggestion(id, input.expectedVersion, actorId, (current) => {
    requireOpen(current);
    const { expectedVersion: _version, ...action } = input;
    const status = current.status === SuggestionStatus.NEW || current.status === SuggestionStatus.IN_ANALYSIS
      ? SuggestionStatus.ACTION_PLANNED : current.status;
    return {
      data: { status }, event: SuggestionHistoryEvent.ACTION_ADDED, action,
      details: { action: action.action, responsible: action.responsible ?? null,
        dueDate: action.dueDate?.toISOString().slice(0, 10) ?? null, expectedEvidence: action.expectedEvidence ?? null },
    };
  });
}

export function updateSuggestionAction(id: string, actionId: string, input: UpdateSuggestionActionInput, actorId: string) {
  return mutateSuggestion(id, input.expectedVersion, actorId, (current) => {
    const action = current.actions.find((item) => item.id === actionId);
    if (!action) throw new AppError("Acción no encontrada", 404);
    requireOpen(current);
    const before = {
      implementedAt: action.implementedAt?.toISOString() ?? null,
      implementationEvidence: action.implementationEvidence, resultScore: action.resultScore,
    };
    const implementedAt = input.implemented === false ? null
      : action.implementedAt ?? (input.implemented === true ? new Date() : null);
    const implementationEvidence = input.implemented === false ? null
      : input.implementationEvidence === undefined ? action.implementationEvidence : input.implementationEvidence;
    const resultScore = input.implemented === false ? null
      : input.resultScore === undefined ? action.resultScore : input.resultScore;
    if (implementedAt && !implementationEvidence) {
      throw new AppError("Una acción implementada requiere evidencia real no vacía", 400);
    }
    if (!implementedAt && (implementationEvidence !== null || resultScore !== null)) {
      throw new AppError("Acredite la implementación antes de registrar evidencia o resultado", 400);
    }
    const after = { implementedAt: implementedAt?.toISOString() ?? null, implementationEvidence, resultScore };
    if (before.implementedAt === after.implementedAt && before.implementationEvidence === after.implementationEvidence
      && before.resultScore === after.resultScore) return null;
    return {
      data: {}, event: SuggestionHistoryEvent.ACTION_UPDATED,
      actionUpdate: { id: actionId, data: { implementedAt, implementationEvidence, resultScore } },
      details: { actionId, before, after },
    };
  });
}
