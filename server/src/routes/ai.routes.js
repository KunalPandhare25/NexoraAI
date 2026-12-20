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
    allowOnlyAiFields("messages"),
    guestChatValidators,
    validateRequest,
    limits.global,
    controller.guestChatStream,
  );
  router.post(
    "/chat/stream",
    authenticate,
    limits.authenticated,
    allowOnlyAiFields(
      "conversationId",
      "requestId",
      "content",
      "selectedReference",
      "action",
      "parentMessageId",
      "branchId",
    ),
    authenticatedStreamChatValidators,
    validateRequest,
    limits.global,
    controller.authenticatedChatStream,
  );

  return router;
};

export default createAiRouter;
