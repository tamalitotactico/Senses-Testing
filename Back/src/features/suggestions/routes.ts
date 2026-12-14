import express from "express";
import { authenticateJWT } from "../../auth/middlewares/auth.middleware";
import { requireRole } from "../../common/middlewares/requireRole";
import { SUGGESTION_MANAGERS, SUGGESTION_SENDERS } from "../../common/auth/roleAccess";
import * as controller from "./controller";
import { suggestionErrorHandler } from "./middlewares/errorHandler";

const router = express.Router();

// Mount before the global body parser: malformed JSON and Prisma errors must
// never reach the verbose global handler, which can log identifying payloads.
router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
const requireJson: express.RequestHandler = (req, res, next) => {
  if ((req.method === "POST" || req.method === "PATCH") && !req.is("application/json")) {
    res.status(415).json({ status: "error", message: "Use Content-Type: application/json" });
    return;
  }
  next();
};
const jsonBody = [requireJson, express.json({ limit: "64kb" })];
router.use(authenticateJWT);
router.use(...jsonBody);

router.get("/catalogs", requireRole(...SUGGESTION_SENDERS, ...SUGGESTION_MANAGERS), controller.getCatalogs);
router.post("/", requireRole(...SUGGESTION_SENDERS, ...SUGGESTION_MANAGERS), controller.createSuggestion);
router.get("/", requireRole(...SUGGESTION_MANAGERS), controller.listSuggestions);
router.get("/report", requireRole(...SUGGESTION_MANAGERS), controller.getReport);
router.get("/:id", requireRole(...SUGGESTION_MANAGERS), controller.getSuggestion);
router.patch("/:id", requireRole(...SUGGESTION_MANAGERS), controller.updateSuggestion);
router.post("/:id/actions", requireRole(...SUGGESTION_MANAGERS), controller.addAction);
router.patch("/:id/actions/:actionId", requireRole(...SUGGESTION_MANAGERS), controller.updateAction);

// Do not fall through into another module's routes or error handling.
router.use((_req, res) => {
  res.status(404).json({ status: "error", message: "Ruta no encontrada" });
});

router.use(suggestionErrorHandler);

export default router;
