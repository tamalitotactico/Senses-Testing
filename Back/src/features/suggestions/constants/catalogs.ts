import type {
  SuggestionArea,
  SuggestionChannel,
  SuggestionClosureReason,
  SuggestionImportance,
  SuggestionPriority,
  SuggestionRecordType,
  SuggestionRespondentType,
} from "@prisma/client";

// Active scope: staff only. Database enums may retain older values for history.
export const SUGGESTION_RESPONDENT_TYPES = [
  "PSYCHOLOGIST", "PSYCHOLOGIST_IN_TRAINING", "ADMINISTRATIVE_STAFF", "OTHER",
] as const satisfies readonly SuggestionRespondentType[];

export const SUGGESTION_CHANNELS = ["SYSTEM", "PHYSICAL_FORM"] as const satisfies readonly SuggestionChannel[];
export const SUGGESTION_REPORT_LIMITS = { cases: 50_000, actions: 200_000, months: 120 } as const;

export const SUGGESTION_LIMITS = {
  messageMin: 1,
  messageMax: 2000,
  improvementProposalMax: 1000,
  otherMax: 200,
  contactNameMax: 200,
  contactPhoneInputMax: 64,
  responsibleMax: 200,
  actionMax: 2000,
  expectedEvidenceMax: 1000,
  implementationEvidenceMax: 2000,
  closureJustificationMax: 1000,
  searchMax: 200,
  pageSizeMax: 100,
} as const;

export const SUGGESTION_FORM_NOTICE =
  "Puede dejar su mensaje de forma anónima. Este formulario no es un canal de emergencia. Si existe riesgo, violencia, crisis, vulneración de confidencialidad o una situación que requiera atención inmediata, comuníquese directamente con el personal de SENSES.";

const recordTypeLabels: Record<SuggestionRecordType, string> = {
  SUGGESTION: "Sugerencia",
  OBSERVATION: "Observación",
  RECOGNITION: "Reconocimiento",
  IMPROVEMENT_NEEDED: "Situación que requiere mejora",
};
const areaLabels: Record<SuggestionArea, string> = {
  PSYCHOLOGICAL_CARE: "Atención psicológica",
  ADMISSION: "Admisión",
  HUMAN_RESOURCES: "Recursos Humanos",
  INFRASTRUCTURE: "Infraestructura",
  ORGANIZATION: "Organización",
  PSYCHOLOGISTS_IN_TRAINING: "Psicólogos(as) en formación",
  OTHER: "Otro",
};
const importanceLabels: Record<SuggestionImportance, string> = {
  LOW: "Baja",
  MEDIUM: "Media",
  HIGH: "Alta",
};
const respondentTypeLabels: Record<typeof SUGGESTION_RESPONDENT_TYPES[number], string> = {
  PSYCHOLOGIST: "Psicólogo(a)",
  PSYCHOLOGIST_IN_TRAINING: "Psicólogo(a) en formación",
  ADMINISTRATIVE_STAFF: "Personal administrativo",
  OTHER: "Otro personal",
};
const priorityLabels: Record<SuggestionPriority, string> = {
  LOW: "Baja", MEDIUM: "Media", HIGH: "Alta", CRITICAL: "Crítica",
};
const channelLabels: Record<typeof SUGGESTION_CHANNELS[number], string> = {
  SYSTEM: "Sistema", PHYSICAL_FORM: "Ficha física del personal",
};
const closureReasonLabels: Record<SuggestionClosureReason, string> = {
  RESOLVED: "Resuelta",
  PARTIALLY_RESOLVED: "Parcialmente resuelta",
  UNRESOLVED: "No resuelta",
  ADMINISTRATIVE: "Cierre administrativo",
};

const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

const optionalTextField = (maxLength: number) => ({
  type: "string", required: false, nullable: true, trim: true, maxLength, emptyAsNull: true,
});

const formCatalogs = {
  formNotice: SUGGESTION_FORM_NOTICE,
  recordTypes: options(recordTypeLabels),
  areas: options(areaLabels),
  perceivedImportances: options(importanceLabels),
  respondentTypes: options(respondentTypeLabels),
  fields: {
    respondentType: { type: "string", required: true, catalog: "respondentTypes" },
    respondentTypeOther: {
      ...optionalTextField(SUGGESTION_LIMITS.otherMax),
      requiredWhen: { respondentType: "OTHER" }, emptyUnless: { respondentType: "OTHER" },
    },
    recordType: { type: "string", required: true, catalog: "recordTypes" },
    area: { type: "string", required: true, catalog: "areas" },
    areaOther: {
      ...optionalTextField(SUGGESTION_LIMITS.otherMax),
      requiredWhen: { area: "OTHER" }, emptyUnless: { area: "OTHER" },
    },
    message: {
      type: "string", required: true, trim: true,
      minLength: SUGGESTION_LIMITS.messageMin, maxLength: SUGGESTION_LIMITS.messageMax,
    },
    improvementProposal: optionalTextField(SUGGESTION_LIMITS.improvementProposalMax),
    contactConsent: { type: "boolean", required: true },
    contactName: {
      ...optionalTextField(SUGGESTION_LIMITS.contactNameMax), emptyUnless: { contactConsent: true },
    },
    contactPhone: {
      ...optionalTextField(SUGGESTION_LIMITS.contactPhoneInputMax),
      emptyUnless: { contactConsent: true }, defaultCountry: "PE", storedFormat: "E.164",
      internationalPrefix: "+", extensionsAllowed: false,
    },
    perceivedImportance: { type: "string", required: true, catalog: "perceivedImportances" },
  },
  derivedFields: {
    isAnonymous: { type: "boolean", source: "notContactConsent" },
    authorId: {
      type: "string", format: "uuid", nullable: true,
      source: "authenticatedSenderOnlyWhenContactConsent", alwaysNullForPhysicalForms: true,
    },
    channel: {
      type: "string", source: "effectiveRole",
      authenticatedCollaborator: "SYSTEM", authenticatedHR: "PHYSICAL_FORM",
    },
    code: { type: "string", source: "suggestionAutoIncrement", resetsYearly: false },
    createdAt: { type: "string", format: "date-time", source: "server" },
    contactConsentAt: { type: "string", format: "date-time", nullable: true, source: "serverWhenContactConsent" },
  },
  contactRules: {
    anonymousWhenContactConsentIsFalse: true,
    anonymousPersistsNoSenderIdentity: true,
    nameOptionalWithConsent: true,
    phoneOptionalWithConsent: true,
    contactDetailsMustBeEmptyWithoutConsent: true,
    contactNameSource: "form",
  },
  limits: {
    messageMin: SUGGESTION_LIMITS.messageMin,
    messageMax: SUGGESTION_LIMITS.messageMax,
    improvementProposalMax: SUGGESTION_LIMITS.improvementProposalMax,
    otherMax: SUGGESTION_LIMITS.otherMax,
    contactNameMax: SUGGESTION_LIMITS.contactNameMax,
    contactPhoneInputMax: SUGGESTION_LIMITS.contactPhoneInputMax,
  },
};

export const suggestionCatalogs = {
  ...formCatalogs,
  statuses: options({
    NEW: "Nuevo", IN_ANALYSIS: "En análisis", ACTION_PLANNED: "Con plan de acción",
    FOLLOW_UP: "En seguimiento", CLOSED: "Cerrado",
  }),
  priorities: options(priorityLabels),
  channels: options(channelLabels),
  closureReasons: options(closureReasonLabels),
  resultScores: [
    { value: 1, label: "No mejoró" },
    { value: 2, label: "Mejoró parcialmente" },
    { value: 3, label: "Mejoró significativamente" },
  ],
  managementFields: {
    expectedVersion: { type: "integer", required: true, minimum: 1, maximum: 2147483647 },
    priority: { type: "string", required: false, nullable: true, catalog: "priorities" },
    responsible: optionalTextField(SUGGESTION_LIMITS.responsibleMax),
    isRecurrent: {
      type: "boolean", required: false, nullable: true, nullMeaning: "Sin evaluar",
      allowedRecordTypes: ["OBSERVATION", "IMPROVEMENT_NEEDED"],
    },
    status: {
      type: "string", required: false, values: ["NEW", "IN_ANALYSIS", "ACTION_PLANNED", "FOLLOW_UP", "CLOSED"],
      closureRequiresResultAndReason: true, reopenStatus: "IN_ANALYSIS",
    },
    action: { type: "string", required: true, trim: true, minLength: 1, maxLength: SUGGESTION_LIMITS.actionMax },
    dueDate: { type: "string", format: "date", required: false, nullable: true },
    expectedEvidence: optionalTextField(SUGGESTION_LIMITS.expectedEvidenceMax),
    resultScore: {
      type: "integer", requiredOnClosure: true, minimum: 1, maximum: 3, catalog: "resultScores",
      allowedWhen: { status: "CLOSED" },
    },
    closureReason: {
      type: "string", requiredOnClosure: true, catalog: "closureReasons", allowedWhen: { status: "CLOSED" },
    },
    closureJustification: {
      ...optionalTextField(SUGGESTION_LIMITS.closureJustificationMax),
      requiredWhen: { closureReason: "ADMINISTRATIVE" },
      allowedWhen: { status: "CLOSED" },
    },
  },
  physicalForm: {
    channel: "PHYSICAL_FORM", perceivedImportanceRequired: false, perceivedImportanceNullable: true,
    senderIdentityFromSession: false,
  },
  actionTrackingFields: {
    expectedVersion: { type: "integer", required: true, minimum: 1, maximum: 2147483647, owner: "suggestion" },
    implemented: { type: "boolean", required: false, falseClearsMeasurement: true },
    implementationEvidence: {
      type: "string", required: false, nullable: true, trim: true, minLength: 1,
      maxLength: SUGGESTION_LIMITS.implementationEvidenceMax, requiredWhenImplemented: true,
    },
    resultScore: { type: "integer", required: false, nullable: true, minimum: 1, maximum: 3, catalog: "resultScores" },
    implementedAt: { type: "string", format: "date-time", serverGenerated: true, acceptedInBody: false },
    requiresOpenCase: true, minimumChanges: 1,
  },
  report: {
    formats: ["json", "pdf", "xlsx"], defaultFormat: "json", timezone: "America/Lima",
    month: { type: "string", format: "YYYY-MM", minimumYear: 1, maximumYear: 9998, incompatibleWith: ["dateFrom", "dateTo"] },
    filters: ["q", "recordType", "area", "status", "priority", "channel", "respondentType", "perceivedImportance", "isAnonymous", "dateFrom", "dateTo"],
    rejectedPagination: ["page", "take"], defaultPeriod: "all_matching", managerRole: "HR",
    scope: "received_cohort_current_state", aggregatedOnly: true, limits: SUGGESTION_REPORT_LIMITS,
  },
  filters: {
    q: { type: "string", minLength: 1, maxLength: SUGGESTION_LIMITS.searchMax, matches: ["code", "message"] },
    recordType: { catalog: "recordTypes" },
    area: { catalog: "areas" },
    status: { catalog: "statuses" },
    priority: { catalog: "priorities", unassignedValue: "UNASSIGNED" },
    channel: { catalog: "channels" },
    respondentType: { catalog: "respondentTypes" },
    perceivedImportance: { catalog: "perceivedImportances" },
    isAnonymous: { type: "boolean", queryValues: ["true", "false"] },
    dateFrom: { type: "string", format: "date-time", timezoneRequired: true, inclusive: true },
    dateTo: { type: "string", format: "date-time", timezoneRequired: true, inclusive: true },
    page: { type: "integer", default: 1, minimum: 1 },
    take: { type: "integer", default: 20, minimum: 1, maximum: SUGGESTION_LIMITS.pageSizeMax },
  },
  limits: SUGGESTION_LIMITS,
};
