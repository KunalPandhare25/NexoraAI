import { Router, json } from "express";
import { rateLimit } from "express-rate-limit";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import trustedOrigin from "../middleware/trustedOrigin.middleware.js";
import { createShareService, ShareError } from "../services/share.service.js";

export function createShareRouter(auth, service = createShareService()) {
  const router = Router();
  const limit = count => rateLimit({
    windowMs: 60000, limit: count, standardHeaders: true, legacyHeaders: false,
    message: { message: "Too many requests. Try again shortly." },
  });
  router.use("/public", limit(20));
  router.get("/public/:token", async (req, res) => {
    res.json(await service.read(req.params.token));
  });
  router.use("/public", (_req, res) => res.status(404).json({ message: "Shared chat unavailable." }));
  router.use(createAuthMiddleware(auth), trustedOrigin);
  router.get("/", async (req, res) => {
    res.json(await service.list(req.authUser.id, Number(req.query.page ?? 1)));
  });
  router.delete("/:id", async (req, res) => {
    await service.revoke(req.authUser.id, req.params.id);
    res.sendStatus(204);
  });
  // Up to 2,500 prompt/answer ID pairs for the bounded 5,000-message history.
  router.post(["/", "/preview"], limit(15), json({ limit: "144kb" }), async (req, res) => {
    const preview = req.path.toLowerCase().startsWith("/preview");
    const allowed = ["conversationId", "branchId", "selectedVersions"];
    if (!preview) allowed.push("confirmed", "digest", "days");
    if (!req.body || Array.isArray(req.body) || Object.keys(req.body).some(key => !allowed.includes(key)))
      throw new ShareError(400, "Invalid sharing request.");
    if (preview) return res.json(await service.preview(req.authUser.id, req.body));
    res.status(201).json(await service.create(req.authUser.id, req.body));
  });
  router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.statusCode || error.status || 500;
    res.status(status).json({ message: error instanceof ShareError ? error.message : "Sharing unavailable." });
  });
  return router;
}
