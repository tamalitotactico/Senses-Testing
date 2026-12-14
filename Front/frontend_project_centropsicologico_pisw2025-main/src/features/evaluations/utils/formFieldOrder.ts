import type { FormFieldPayload, FormSectionPayload } from "../api/formTemplatesApi";

const isHistoryField = (field: FormFieldPayload) =>
  field.isClinicalHistory || field.id === "clinical_history_dni";
const byOrder = (a: { order: number }, b: { order: number }) =>
  (Number.isFinite(a.order) ? a.order : 0) - (Number.isFinite(b.order) ? b.order : 0);

// Asignar claves antes de ordenar evita mezclar respuestas antiguas sin ID.
export function prepareFormSections(raw: unknown): FormSectionPayload[] {
  if (!Array.isArray(raw)) return [];
  const sections: FormSectionPayload[] = raw[0]?.type !== undefined
    ? [{ id: "default_section", title: "Información General", order: 0, fields: raw }]
    : raw;
  // El formulario anterior contaba el DNI sintético antes de los campos sin ID.
  let index = (sections[0]?.fields || []).some(isHistoryField) ? 0 : 1;
  const copy = (field: FormFieldPayload) => {
    const current = index++;
    return { ...field, id: field.id || `field_${current}` };
  };
  const ordered = sections.map((section) => ({ ...section,
    fields: (section.fields || []).map(copy).sort(byOrder),
    subsections: (section.subsections || []).map((sub) => ({ ...sub,
      fields: (sub.fields || []).map(copy).sort(byOrder),
    })).sort(byOrder),
  })).sort(byOrder);
  if (!ordered.length) ordered.push({ id: "default_section", title: "Información General", order: 0, fields: [], subsections: [] });
  let history: ReturnType<typeof copy> | undefined;
  for (const section of ordered) {
    const takeHistory = (fields: ReturnType<typeof copy>[]) => fields.filter((field) => {
      if (!isHistoryField(field)) return true;
      history ??= field;
      return false;
    });
    section.fields = takeHistory(section.fields);
    for (const sub of section.subsections) sub.fields = takeHistory(sub.fields);
  }
  ordered[0].fields.unshift(history ? { ...history, isClinicalHistory: true } : { id: "clinical_history_dni", label: "Historia Clínica (DNI)",
    type: "TEXT", required: true, order: -1, isClinicalHistory: true });
  return ordered;
}
