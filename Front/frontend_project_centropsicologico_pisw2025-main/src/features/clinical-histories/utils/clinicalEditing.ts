export const canEditClinicalApplication = (
  role: string | null, userId?: string, psychologistId?: string,
) => role === "PSYCHOLOGIST" && !!userId && userId === psychologistId;
