import { validContextOptions } from "../services/generationMetadata.js";
import { body } from "express-validator";
import { SELECTED_REFERENCE_MAX_LENGTH } from "../../../shared/chatLimits.mjs";

const MAX_GUEST_MESSAGES = 10;
const MAX_MESSAGE_LENGTH = 4000;
const MAX_GUEST_CONTEXT_BYTES = 8000;
const MESSAGE_ID_PATTERN =
  /^(?:[\da-f]{24}|[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12})$/i;

const isValidSelectedReference = (reference) =>
  reference &&
  typeof reference === "object" &&
  !Array.isArray(reference) &&
  Object.keys(reference).length === 2 &&
  typeof reference.messageId === "string" &&
  MESSAGE_ID_PATTERN.test(reference.messageId) &&
  typeof reference.text === "string" &&
  reference.text.trim().length > 0 &&
  reference.text.trim().length <= SELECTED_REFERENCE_MAX_LENGTH;

export const allowOnlyAiFields = (...allowedFields) => (
  request,
  response,
  next,
) => {
  const bodyValue = request.body;

  if (
    !bodyValue ||
    typeof bodyValue !== "object" ||
    Array.isArray(bodyValue) ||
    Object.keys(bodyValue).some((field) => !allowedFields.includes(field))
  ) {
    return response.status(400).json({
      status: "error",
      message: "Request contains unsupported fields.",
    });
  }

  next();
};

const isAllowedGuestMessage = (message, allowEmpty) =>
  message &&
  typeof message === "object" &&
  !Array.isArray(message) &&
  Object.keys(message).every((key) =>
    ["role", "content", "selectedReference"].includes(key),
  ) &&
  Object.keys(message).length >= 2 &&
  Object.hasOwn(message, "role") &&
  Object.hasOwn(message, "content") &&
  ["user", "assistant"].includes(message.role) &&
  typeof message.content === "string" &&
  (message.content.trim().length > 0 || allowEmpty) &&
  message.content.trim().length <= MAX_MESSAGE_LENGTH &&
  (!Object.hasOwn(message, "selectedReference") ||
    (message.role === "user" &&
      isValidSelectedReference(message.selectedReference)));

export const guestChatValidators = [
  body("messages")
    .isArray({ min: 1, max: MAX_GUEST_MESSAGES })
    .withMessage(
      `Guest context must contain 1 to ${MAX_GUEST_MESSAGES} messages.`,
    )
    .bail()
    .custom((messages, { req }) => {
      if (!messages.every((message, index) => isAllowedGuestMessage(
        message, index === messages.length - 1 && Boolean(req.attachments?.length),
      ))) return false;
      if (messages[messages.length - 1].role !== "user") return false;
      const contextBytes = messages.reduce(
        (total, message) =>
          total +
          Buffer.byteLength(message.content.trim(), "utf8") +
          (message.selectedReference
            ? Buffer.byteLength(message.selectedReference.text.trim(), "utf8")
            : 0),
        0,
      );
      return contextBytes <= MAX_GUEST_CONTEXT_BYTES;
    })
    .withMessage(
      "Guest context must contain valid user/assistant messages and fit within 8000 bytes.",
    ),
];

export const authenticatedChatValidators = [
  body("conversationId")
    .matches(/^[\da-f]{24}$/i)
    .withMessage("Invalid conversation ID."),
  body("requestId")
    .isUUID(4)
    .withMessage("AI request identifier must be a UUID."),
  body("content")
    .isString()
    .withMessage("Message content must be a string.")
    .bail()
    .trim()
    .isLength({ min: 1, max: MAX_MESSAGE_LENGTH })
    .withMessage(
      `Message content must be between 1 and ${MAX_MESSAGE_LENGTH} characters.`,
    ),
  body("selectedReference")
    .optional()
    .custom(isValidSelectedReference)
    .withMessage("Selected reference must contain a message ID and valid text."),
];

export const authenticatedStreamChatValidators = [
  body("conversationId")
    .matches(/^[\da-f]{24}$/i)
    .withMessage("Invalid conversation ID."),
  body("requestId")
    .isUUID(4)
    .withMessage("AI request identifier must be a UUID."),
  body("action")
    .optional()
    .isIn(["regenerate", "edit"])
    .withMessage("Action must be regenerate or edit."),
  body("content")
    .optional()
    .isString()
    .withMessage("Message content must be a string.")
    .bail()
    .trim()
    .isLength({ max: MAX_MESSAGE_LENGTH })
    .withMessage("Message content is too long."),
  body("parentMessageId")
    .optional()
    .matches(/^[\da-f]{24}$/i)
    .withMessage("Invalid parent message ID."),
  body("contextOptions").optional()
    .custom((value, { req }) => req.body.action === "regenerate" && validContextOptions(value))
    .withMessage("Invalid context options."),
  body("selectedResponseIds")
    .optional()
    .custom(ids => Array.isArray(ids) && ids.length <= 100 &&
      ids.every(id => typeof id === "string" && /^[a-f0-9]{24}$/.test(id)))
    .withMessage("Invalid response selection."),
  body("branchId")
    .optional()
    .isUUID(4)
    .withMessage("Branch identifier must be a UUID."),
  body("selectedReference")
    .optional()
    .custom(isValidSelectedReference)
    .withMessage("Selected reference must contain a message ID and valid text."),
  body().custom((bodyValue, { req }) => {
    if (!bodyValue.action) return Boolean(bodyValue.content || req.attachments?.length);
    if (!bodyValue.parentMessageId) return false;
    if (bodyValue.action === "edit") {
      return Boolean(bodyValue.content && bodyValue.branchId);
    }
    return !bodyValue.selectedReference && !bodyValue.branchId;
  }).withMessage("The selected stream action has missing or incompatible fields."),
];
