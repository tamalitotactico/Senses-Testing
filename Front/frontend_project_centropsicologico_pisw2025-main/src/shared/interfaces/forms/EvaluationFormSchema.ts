import { z } from "zod";
import { duplicateTestIndex } from "@/features/evaluations/utils/evaluationNames";

export const evaluationFormSchema = z.object({
  name: z.string().trim().min(1, "El nombre es requerido"),
  description: z
    .string()
    .max(255, "La descripción no puede exceder los 255 caracteres")
    .optional(),
  isActive: z.boolean().optional(),
  openNewSection: z.boolean().optional(),
  psychologicalTests: z.array(
    z.object({
      id: z.string().optional(),
      testGroupId: z.string().optional(),
      name: z.string().trim().min(1, "El nombre del test es requerido"),
      description: z.string().optional(),
      filename: z.string(),
      fileurl: z.string().optional(),
      testFile: z.instanceof(File).optional(),
      isNew: z.boolean().optional(),
      templateContent: z.string().optional(),
    })
  ),
}).superRefine((data, ctx) => {
  const index = duplicateTestIndex(data.psychologicalTests);
  if (index >= 0) ctx.addIssue({ code: z.ZodIssueCode.custom,
    path: ["psychologicalTests", index, "name"], message: "Ya existe una prueba con este nombre en la evaluación" });
});

export type EvaluationFormSchema = z.infer<typeof evaluationFormSchema>;
