import { availableMemory } from "../services/projectMemory.js";
import { Router } from "express";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import trustedOrigin from "../middleware/trustedOrigin.middleware.js";
import { createProjectService } from "../services/project.service.js";
import { createFileRouter } from "./projectFiles.routes.js";
import { createProjectFileService } from "../services/projectFiles.service.js";

function pagination({ page = "1", limit = "20" }) {
  if (![page, limit].every(v => typeof v === "string" && /^[1-9]\d{0,5}$/.test(v)) || Number(limit) > 50)
    throw Object.assign(new Error("Invalid pagination."), { statusCode: 400 });
  return { page: Number(page), limit: Number(limit) };
}

export function createProjectRouter(auth, service = createProjectService(), files = createProjectFileService()) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  }, createAuthMiddleware(auth), trustedOrigin);
  const send = (res, data, code = 200) => res.status(code).json({ status: "success", data });
  router.use("/:id/files", createFileRouter(files));
  router.post("/sources/status", async (req, res) => {
    const keys = req.body?.keys;
    if (!Array.isArray(keys) || !keys.length || keys.length > 6 ||
        keys.some(key => typeof key !== "string" || !/^[a-f0-9-]{36}$/.test(key)))
      return res.status(400).json({ message: "Invalid source references." });
    send(res, { available: await files.available(req.authUser.id, keys) });
  });
  router.post("/", async (req, res) => {
    send(res, { project: await service.create(req.authUser.id, req.body) }, 201);
  });
  router.get("/", async (req, res) => {
    send(res, await service.list(req.authUser.id, pagination(req.query)));
  });
  router.get("/:id", async (req, res) => {
    send(res, { project: await service.get(req.authUser.id, req.params.id) });
  });
  router.patch("/:id", async (req, res) => {
    send(res, { project: await service.update(req.authUser.id, req.params.id, req.body) });
  });
  router.post("/:id/search", async (req, res) => {
    send(res, await service.search(req.authUser.id, req.params.id, req.body));
  });
  router.patch("/:id/memory", async (req, res) => {
    send(res, await service.updateMemory(req.authUser.id, req.params.id, req.body));
  });
  router.post("/:id/memory/status", async (req, res) => {
    send(res, { available: await availableMemory(req.authUser.id, req.params.id, req.body?.references) });
  });
  router.patch("/:id/instructions", async (req, res) => {
    send(res, await service.updateInstructions(req.authUser.id, req.params.id, req.body));
  });
  router.delete("/:id", async (req, res) => {
    await service.remove(req.authUser.id, req.params.id);
    res.sendStatus(204);
  });
  router.get("/:id/conversations", async (req, res) => {
    const { search = "", isArchived = "false" } = req.query;
    if (typeof search !== "string" || search.length > 100 || !["true", "false"].includes(isArchived))
      return res.status(400).json({ status: "error", message: "Invalid project conversation filters." });
    send(res, await service.chats(req.authUser.id, req.params.id, {
      ...pagination(req.query), search, isArchived: isArchived === "true",
    }));
  });
  router.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.code === 11000)
      return res.status(409).json({ status: "error", message: "You already have a project with that name." });
    const status = error.statusCode || 500;
    res.status(status).json({ status: "error", message: status >= 500 ? "Project request failed." : error.message });
  });
  return router;
}
