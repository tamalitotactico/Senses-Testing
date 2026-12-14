import { z } from "zod";

// HU29: filtro opcional por sede. Si se omite, las métricas consideran todas las sedes.
const locationId = z.string().uuid("ID de sede inválido").optional();

export const dashboardQuerySchema = z.object({
  query: z.object({ locationId }),
});

export const dashboardRangeQuerySchema = z.object({
  query: z.object({
    locationId,
    from: z.coerce.date({ errorMap: () => ({ message: "Fecha 'from' inválida" }) }).optional(),
    to: z.coerce.date({ errorMap: () => ({ message: "Fecha 'to' inválida" }) }).optional(),
  }),
});
