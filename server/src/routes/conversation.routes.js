import trustedOrigin from "../middleware/trustedOrigin.middleware.js";
import { Router } from "express";
import { body } from "express-validator";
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

  router.get("/:id/context-options", conversationIdValidator, validateRequest, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      res.json({ data: await service.contextAvailability(req.authUser.id, req.params.id) });
    } catch (error) {
      res.status(error.statusCode === 404 ? 404 : 500).json({ message: "Conversation context unavailable." });
    }
  });

  router.post("/search", trustedOrigin, controller.search);
  router.get("/:id/messages/:messageId", conversationIdValidator, messageIdValidator,
    validateRequest, controller.searchMessage);

  router.get("/", conversationListValidators, validateRequest, controller.list);
  router.post(
    "/",
    trustedOrigin,
    allowOnlyConversationFields("title", "projectId"),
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
    "/:id/project",
    trustedOrigin,
    conversationIdValidator,
    allowOnlyConversationFields("projectId"),
    body("projectId").custom(value => value === null ||
      (typeof value === "string" && /^[a-f\d]{24}$/i.test(value))).withMessage("Invalid project ID."),
    validateRequest,
    controller.moveProject,
  );
  router.patch(
    "/:id/archive",
    trustedOrigin,
    conversationIdValidator,
    allowOnlyConversationFields("isArchived"),
    updateConversationValidators,
    validateRequest,
    controller.update,
  );
  router.patch(
    "/:id/pin",
    trustedOrigin,
    conversationIdValidator,
    allowOnlyConversationFields("isPinned"),
    updateConversationValidators,
    validateRequest,
    controller.update,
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
