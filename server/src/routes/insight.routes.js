import { Router } from "express";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import trustedOrigin from "../middleware/trustedOrigin.middleware.js";
import { authenticatedAiRateLimit, globalAiUsageLimit } from "../middleware/aiRateLimit.middleware.js";
import { createInsightService } from "../services/insight.service.js";
import { InsightError, selection } from "../services/insightAnalysis.js";

export function insightRouter(auth, service = createInsightService(), limits) {
  const router = Router({ mergeParams: true });
  router.use((_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  }, createAuthMiddleware(auth), trustedOrigin);
  router.get("/", async (req, res) => {
    let choice;
    if (Object.keys(req.query).length) {
      if (Object.keys(req.query).length !== 1 || typeof req.query.selection !== "string")
        throw new InsightError(400, "Invalid selection.");
      try { choice = selection(JSON.parse(req.query.selection)); }
      catch { throw new InsightError(400, "Invalid selection."); }
    }
    const insight = await service.get(req.authUser.id, req.params.id, choice);
    res.json({ data: { insight } });
  });
  router.post("/", limits?.authenticated || authenticatedAiRateLimit, limits?.global || globalAiUsageLimit,
    async (req, res) => {
      const insight = await service.generate(req.authUser.id, req.params.id, req.body ?? {}, req.get("X-Time-Zone"));
      res.json({ data: { insight } });
    });
  router.patch("/items/:itemId", async (req, res) => {
    const item = await service.update(req.authUser.id, req.params.id, req.params.itemId, req.body);
    res.json({ data: { item } });
  });
  router.delete("/", async (req, res) => {
    await service.remove(req.authUser.id, req.params.id);
    res.sendStatus(204);
  });
  router.use((error, _req, res, next) => {
    if (res.headersSent || [401, 403].includes(error.statusCode)) return next(error);
    if (error instanceof InsightError) return res.status(error.status).json({ message: error.message });
    res.status(500).json({ message: "Could not access conversation insights." });
  });
  return router;
}
