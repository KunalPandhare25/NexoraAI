import { Router } from "express";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import trustedOrigin from "../middleware/trustedOrigin.middleware.js";
import bookmarkService from "../services/bookmark.service.js";

const validId = value => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);
const fields = (input, allowed) => input && typeof input === "object" && !Array.isArray(input)
  && Object.keys(input).every(key => allowed.includes(key));
const text = (value, max) => typeof value === "string" && value.length <= max && !value.includes("\0");
const positive = (value, max) => typeof value === "string" && /^[1-9]\d{0,4}$/.test(value) && Number(value) <= max;

export function createBookmarkRouter(auth, service = bookmarkService) {
  const router = Router();
  router.use(createAuthMiddleware(auth));
  const handle = operation => async (req, res) => {
    res.set("Cache-Control", "no-store");
    const invalid = () => res.status(400).json({ message: "Invalid bookmark request." });
    const { id } = req.params;
    if (id !== undefined && !validId(id)) return invalid();
    try {
      const data = await operation(req.authUser.id, id, req);
      if (data === undefined) return invalid();
      if (!data) return res.status(404).json({ message: "Saved message unavailable." });
      return res.json({ data });
    } catch {
      return res.status(503).json({ message: "Saved messages are temporarily unavailable." });
    }
  };
  router.post("/", trustedOrigin, handle((user, _, { body }) => {
    if (!fields(body, ["conversationId", "messageId", "note"]) ||
        !validId(body.conversationId) || !validId(body.messageId) ||
        (body.note !== undefined && !text(body.note, 500))) return;
    return service.save(user, body);
  }));
  router.get("/", handle((user, _, { query }) => {
    const { page = "1", limit = "12", sort = "newest", role, q = "" } = query;
    if (!fields(query, ["page", "limit", "sort", "role", "q"]) ||
        !positive(page, 10000) || !positive(limit, 50) || !text(q, 100) ||
        !["newest", "oldest"].includes(sort) || ![undefined, "assistant", "user"].includes(role)) return;
    return service.list(user, { page: Number(page), limit: Number(limit), sort, role, q: q.trim() });
  }));
  router.get("/:id", handle(async (user, id) => (await service.list(user, { id })).items[0] || null));
  router.patch("/:id", trustedOrigin, handle((user, id, { body }) => {
    if (!fields(body, ["note"]) || !text(body.note, 500)) return;
    return service.edit(user, id, body.note.trim());
  }));
  router.delete("/:id", trustedOrigin, handle((user, id) => service.remove(user, id)));
  return router;
}
