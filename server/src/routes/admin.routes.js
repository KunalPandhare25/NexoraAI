import { securityRouter } from "./security.routes.js";
import { systemRouter } from "./system.routes.js";
import { usageReport, usageCsv } from "../services/usageReport.js";
import { userRouter } from "./adminUsers.js";
import { analytics } from "../services/adminAnalytics.js";
import { Router } from "express";
import { createAuthMiddleware, requireRole } from "../middleware/auth.middleware.js";
import trustedOrigin from "../middleware/trustedOrigin.middleware.js";
import users from "../models/User.js";
import conversations from "../models/Conversation.js";
import messages from "../models/Message.js";
import projects from "../models/Project.js";
import projectFiles from "../models/ProjectFile.js";
import savedMessages from "../models/Bookmark.js";
import sharedConversations from "../models/SharedConversation.js";

const collections = { users, conversations, messages, projects, projectFiles, savedMessages, sharedConversations };

export function adminRouter(auth, models = collections) {
  const router = Router();
  // One platform report can fan out to 13 concurrent database operations.
  // Limit expensive reports independently of user management and health.
  let reporting = 0;
  const report = async operation => {
    if (reporting >= 4) throw Object.assign(Error("Reports busy"), { statusCode: 503 });
    reporting++;
    try {
      return await operation();
    } finally {
      reporting--;
    }
  };
  // authenticateAccessToken loads the active account from Mongo on every request.
  router.use(trustedOrigin, createAuthMiddleware(auth), requireRole("admin"));
  router.use(securityRouter(models));
  router.use("/users", userRouter(auth, models));
  router.use("/system", systemRouter(models.system));
  router.get(["/ai-analytics", "/ai-analytics/export.csv"], async (req, res) => {
    try {
      const data = await report(() => usageReport(req.query, models.usage));
      if (/\/export\.csv\/?$/i.test(req.path))
        return res.attachment("nexora-ai-usage.csv").type("text/csv").send(usageCsv(data));
      res.json({ status: "success", data });
    } catch (error) {
      if (error.statusCode === 422) return res.status(422).json({ status: "error", message: "Narrow the reporting period." });
      if (error.statusCode !== 400) throw error;
      res.status(400).json({ status: "error", message: "Invalid AI usage filters or date range." });
    }
  });
  router.get("/me", (req, res) => {
    res.json({ status: "success", data: { role: req.authUser.role } });
  });
  router.get("/analytics", async (req, res) => {
    try {
      res.json({ status: "success", data: await report(() => analytics(models, req.query)) });
    } catch (err) {
      if (err.statusCode !== 400) throw err;
      res.status(400).json({ status: "error", message: "Use 7, 30, 90 or up to 90 custom UTC dates through today." });
    }
  });
  router.get("/overview", async (_req, res) => {
    const counts = await report(() => Promise.all(Object.keys(collections).map(async key => [
      key, await models[key].countDocuments({}).hint("_id_").maxTimeMS(5000),
    ])));
    res.json({ status: "success", data: Object.fromEntries(counts) });
  });
  router.use((err, _req, res, _next) => {
    const code = [401, 403].includes(err.statusCode) ? err.statusCode : 503;
    res.status(code).json({ status: "error", message: code === 503
      ? "Administration temporarily unavailable." : code === 401 ? "Authentication required." : "Access denied." });
  });
  return router;
}
