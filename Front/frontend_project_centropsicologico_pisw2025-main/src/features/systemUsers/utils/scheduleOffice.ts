interface ScheduleOfficeRecord {
  officeId?: string | null;
  office?: { id?: string; name?: string; location?: { name?: string } | null } | null;
}

export interface ScheduleOfficeOption {
  value: string;
  label: string;
  location?: string;
}

export function officeOptionLabel(name: string, location?: string): string {
  return location ? `${name} · ${location}` : name;
}

export function resolveScheduleOfficeId(schedule: ScheduleOfficeRecord): string {
  return schedule.officeId || schedule.office?.id || "";
}

export function getAssignedOfficeOptions(schedules: ScheduleOfficeRecord[]): ScheduleOfficeOption[] {
  const options = new Map<string, ScheduleOfficeOption>();
  for (const schedule of schedules) {
    const id = resolveScheduleOfficeId(schedule);
    const location = schedule.office?.location?.name;
    if (id) options.set(id, { value: id, label: officeOptionLabel(schedule.office?.name || "Consultorio asignado", location), location });
  }
  return [...options.values()];
}

export function mergeScheduleOfficeOptions(
  saved: ScheduleOfficeOption[],
  searched: ScheduleOfficeOption[]
): ScheduleOfficeOption[] {
  const options = new Map(saved.map((option) => [option.value, option]));
  for (const option of searched) options.set(option.value, option);
  return [...options.values()];
}
