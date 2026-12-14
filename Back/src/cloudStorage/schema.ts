import { z } from "zod";

export const generateUrlSchema = z.object({
  body: z.object({
    fileName: z.string().min(1, "File name is required"),
    // En Windows sin Office el navegador no reconoce .docx y envía un tipo vacío.
    fileType: z.string().trim().optional().default(""),
    dni: z
      .string()
      .length(8, "DNI must be 8 characters long")
      .regex(/^\d+$/, "DNI must be a number"),
  }),
});

export type GenerateUrlInput = z.infer<typeof generateUrlSchema>["body"];

export const uploadFileSchema = z.object({
  body: z.object({
    fileName: z.string().trim().min(1, "El nombre del archivo es requerido").max(200),
    dni: z
      .string()
      .length(8, "DNI must be 8 characters long")
      .regex(/^\d+$/, "DNI must be a number"),
  }),
});

export type UploadFileInput = z.infer<typeof uploadFileSchema>["body"];

export const getUrlSchema = z.object({
  params: z.object({
    fileId: z.string().uuid("File ID must be a valid UUID"),
  }),
});

export type GetUrlInput = z.infer<typeof getUrlSchema>["params"];
