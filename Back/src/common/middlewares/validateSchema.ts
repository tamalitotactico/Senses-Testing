import { AnyZodObject } from "zod";
import { Request, Response, NextFunction } from "express";

export const validateSchema =
  (schema: AnyZodObject, options: { preserveBody?: boolean } = {}) =>
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = schema.parse({
        body: req.body,
        query: req.query,
        params: req.params,
      });
      // Policies and services must receive the validated fields, not arbitrary
      // Prisma fields or nested writes supplied alongside them.
      if ("body" in parsed && !options.preserveBody) {
        req.body = parsed.body;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
