import { body } from "express-validator";
import { analyzeSnapshot, parseAnalysis, InsightError } from "../services/insightAnalysis.js";
import { receiveAttachments } from "../middleware/attachments.js";
import trustedOrigin from "../middleware/trustedOrigin.middleware.js";
import { Router } from "express";
import { createAiController } from "../controllers/ai.controller.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import {
  allowOnlyAiFields,
  authenticatedChatValidators,
  authenticatedStreamChatValidators,
  guestChatValidators,
} from "../middleware/ai.validation.middleware.js";
import {
  authenticatedAiRateLimit,
  globalAiUsageLimit,
  guestAiRateLimit,
} from "../middleware/aiRateLimit.middleware.js";
import validateRequest from "../middleware/validateRequest.middleware.js";
import authService from "../services/auth.service.js";
import geminiService from "../services/gemini.service.js";

export const createAiRouter = ({
  service = geminiService,
  authenticationService = authService,
  streamTimeouts,
  limits = {
    guest: guestAiRateLimit,
    authenticated: authenticatedAiRateLimit,
    global: globalAiUsageLimit,
  },
} = {}) => {
  const router = Router();
  const controller = createAiController(service, streamTimeouts);
  const authenticate = createAuthMiddleware(authenticationService);

  router.post("/guest/insights", limits.guest, trustedOrigin, allowOnlyAiFields("messages"),
    guestChatValidators, validateRequest, limits.global, async (req, res) => {
      res.set("Cache-Control", "private, no-store");
      // The last user turn requests analysis and is never treated as evidence.
      const rows = req.body.messages.slice(0, -1).map(({ role, content }, i) =>
        ({ _id: String(i), role, content, status: "complete" }));
      try {
        const snapshot = analyzeSnapshot(rows, {});
        const response = await service.generateInsights(snapshot.text, { messages: snapshot.messages, timeZone: req.get("X-Time-Zone") });
        const insight = response.analysis ?? parseAnalysis(response.text, snapshot.messages);
        res.json({ data: { insight: { ...insight, generatedAt: new Date() } } });
      } catch (error) {
        if (error instanceof InsightError) return res.status(error.status).json({ message: error.message });
        res.status(502).json({ message: "Insights generation failed. Please try again." });
      }
    });

  router.post(
    "/guest/chat",
    limits.guest,
    allowOnlyAiFields("messages"),
    guestChatValidators,
    validateRequest,
    limits.global,
    controller.guestChat,
  );
  router.post(
    "/chat",
    authenticate,
    limits.authenticated,
    allowOnlyAiFields(
      "conversationId",
      "requestId",
      "content",
      "selectedReference",
    ),
    authenticatedChatValidators,
    validateRequest,
    limits.global,
    controller.authenticatedChat,
  );
  router.post(
    "/guest/chat/stream",
    limits.guest,
    trustedOrigin,
    receiveAttachments,
    allowOnlyAiFields("messages", "requestId", "action"),
    body("requestId").optional().isString().isUUID(4),
    body("action").optional().isString().isIn(["edit", "regenerate"]),
    guestChatValidators,
    validateRequest,
    limits.global,
    controller.guestChatStream,
  );
  router.post(
    "/chat/stream",
    authenticate,
    limits.authenticated,
    trustedOrigin,
    receiveAttachments,
    allowOnlyAiFields(
      "conversationId",
      "requestId",
      "content",
      "selectedReference",
      "action",
      "parentMessageId",
      "branchId",
      "selectedResponseIds",
      "contextOptions",
    ),
    authenticatedStreamChatValidators,
    validateRequest,
    limits.global,
    controller.authenticatedChatStream,
  );

  return router;
};

export default createAiRouter;
