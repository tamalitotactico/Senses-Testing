import type { Prisma } from "@prisma/client";

// Explicit projections prevent unrelated profile data from reaching the API.
const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
} satisfies Prisma.UserSelect;

export const suggestionReceiptSelect = {
  id: true,
  code: true,
  status: true,
  createdAt: true,
} satisfies Prisma.SuggestionSelect;

export const suggestionListSelect = {
  ...suggestionReceiptSelect,
  recordType: true,
  area: true,
  areaOther: true,
  channel: true,
  priority: true,
  isRecurrent: true,
  responsible: true,
  message: true,
  perceivedImportance: true,
  respondentType: true,
  respondentTypeOther: true,
  isAnonymous: true,
  version: true,
  updatedAt: true,
} satisfies Prisma.SuggestionSelect;

export const suggestionDetailSelect = {
  ...suggestionListSelect,
  improvementProposal: true,
  contactConsent: true,
  contactName: true,
  contactPhone: true,
  contactConsentAt: true,
  resultScore: true,
  closureReason: true,
  closureJustification: true,
  closedAt: true,
  authorId: true,
  author: { select: personSelect },
  actions: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      action: true,
      responsible: true,
      dueDate: true,
      expectedEvidence: true,
      implementedAt: true,
      implementationEvidence: true,
      resultScore: true,
      createdAt: true,
    },
  },
  history: {
    orderBy: { version: "asc" },
    select: {
      id: true,
      fromStatus: true,
      toStatus: true,
      version: true,
      event: true,
      details: true,
      createdAt: true,
      changedBy: { select: personSelect },
    },
  },
} satisfies Prisma.SuggestionSelect;
