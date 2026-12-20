import { Router } from "express";
import { createConversationController } from "../controllers/conversation.controller.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import {
  allowOnlyConversationFields,
  conversationIdValidator,
  conversationListValidators,
  createConversationValidators,
  createMessageValidators,
  importConversationValidators,
  messageFeedbackValidators,
  messageIdValidator,
  messageListValidators,
  updateConversationValidators,
} from "../middleware/conversation.validation.js";
import validateRequest from "../middleware/validateRequest.middleware.js";
import authService from "../services/auth.service.js";
import conversationService from "../services/conversation.service.js";

export const createConversationRouter = ({
  service = conversationService,
  authenticationService = authService,
} = {}) => {
  const router = Router();
  const controller = createConversationController(service);
  const authenticate = createAuthMiddleware(authenticationService);

  router.use(authenticate);

  router.get("/", conversationListValidators, validateRequest, controller.list);
  router.post(
    "/",
    allowOnlyConversationFields("title"),
    createConversationValidators,
    validateRequest,
    controller.create,
  );
  router.post(
    "/import",
    allowOnlyConversationFields("guestImportId", "title", "messages"),
    importConversationValidators,
    validateRequest,
    controller.importGuestConversation,
  );
  router.get(
    "/:id/messages",
    conversationIdValidator,
    messageListValidators,
    validateRequest,
    controller.listMessages,
  );
  router.post(
    "/:id/messages",
    conversationIdValidator,
    allowOnlyConversationFields("content"),
    createMessageValidators,
    validateRequest,
    controller.createMessage,
  );
  router.patch(
    "/:id/messages/:messageId/feedback",
    conversationIdValidator,
    messageIdValidator,
    allowOnlyConversationFields("feedback"),
    messageFeedbackValidators,
    validateRequest,
    controller.updateMessageFeedback,
  );
  router.get(
    "/:id",
    conversationIdValidator,
    validateRequest,
    controller.get,
  );
  router.patch(
    "/:id",
    conversationIdValidator,
    allowOnlyConversationFields("title", "isPinned", "isArchived"),
    updateConversationValidators,
    validateRequest,
    controller.update,
  );
  router.delete(
    "/:id",
    conversationIdValidator,
    validateRequest,
    controller.remove,
  );

  return router;
};

export default createConversationRouter;
