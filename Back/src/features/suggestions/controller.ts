import type { Request, RequestHandler } from "express";
import { RoleType } from "@prisma/client";
import { suggestionCatalogs } from "./constants/catalogs";
import {
  createSuggestionBodySchema, createPhysicalSuggestionBodySchema,
  listSuggestionsQuerySchema, suggestionIdParamsSchema,
  updateSuggestionBodySchema, createSuggestionActionBodySchema,
  suggestionReportQuerySchema, suggestionActionParamsSchema, updateSuggestionActionBodySchema,
} from "./schema";
import * as service from "./service";
import { getSuggestionReport } from "./reports/service";
import { renderSuggestionReportPdf } from "./reports/pdf";
import { renderSuggestionReportExcel } from "./reports/excel";

const respond = (run: (req: Request) => unknown | Promise<unknown>, status = 200): RequestHandler =>
  async (req, res, next) => {
    try {
      res.status(status).json(await run(req));
    } catch (error) {
      next(error);
    }
  };

const suggestionId = (req: Request) => suggestionIdParamsSchema.parse(req.params).id;

export const getCatalogs = respond(() => suggestionCatalogs);

export const createSuggestion = respond((req) => {
  const actor = req.authUser!;
  const schema = actor.roles[0] === RoleType.HR
    ? createPhysicalSuggestionBodySchema
    : createSuggestionBodySchema;
  return service.createSuggestion(schema.parse(req.body), actor);
}, 201);

export const listSuggestions = respond((req) =>
  service.listSuggestions(listSuggestionsQuerySchema.parse(req.query)));

export const getSuggestion = respond((req) => service.getSuggestionById(suggestionId(req)));

export const updateSuggestion = respond((req) =>
  service.updateSuggestion(suggestionId(req), updateSuggestionBodySchema.parse(req.body), req.authUser!.userId));

export const addAction = respond((req) =>
  service.addSuggestionAction(suggestionId(req), createSuggestionActionBodySchema.parse(req.body), req.authUser!.userId), 201);

export const updateAction = respond((req) => {
  const { id, actionId } = suggestionActionParamsSchema.parse(req.params);
  return service.updateSuggestionAction(id, actionId, updateSuggestionActionBodySchema.parse(req.body), req.authUser!.userId);
});

export const getReport: RequestHandler = async (req, res, next) => {
  try {
    const query = suggestionReportQuerySchema.parse(req.query);
    const report = await getSuggestionReport(query);
    if (query.format === "json") { res.json(report); return; }
    // Finish rendering before sending attachment headers so failures remain JSON errors.
    const pdf = query.format === "pdf";
    const buffer = await (pdf ? renderSuggestionReportPdf(report) : renderSuggestionReportExcel(report));
    const filename = `buzon-sugerencias-${query.month ?? "reporte"}.${query.format}`;
    res.setHeader("Content-Type", pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
    res.send(buffer);
  } catch (error) { next(error); }
};
