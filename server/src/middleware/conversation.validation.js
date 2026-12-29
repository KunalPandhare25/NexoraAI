import { body, param, query } from "express-validator";
import {
  IMPORT_MAX_BYTES,
  IMPORT_MAX_MESSAGES,
  MESSAGE_MAX_LENGTH,
} from "../services/conversation.service.js";

export const allowOnlyConversationFields = (...allowedFields) => (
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

  if (
    request.method === "PATCH" &&
    !Object.keys(bodyValue).some((field) => allowedFields.includes(field))
  ) {
    return response.status(400).json({
      status: "error",
      message: "Provide at least one supported field.",
    });
  }

  next();
};

export const conversationIdValidator = [
  param("id")
    .matches(/^[\da-f]{24}$/i)
    .withMessage("Invalid conversation ID."),
];

export const messageIdValidator = [
  param("messageId")
    .matches(/^[\da-f]{24}$/i)
    .withMessage("Invalid message ID."),
];

export const conversationListValidators = [
  query("sidebar").optional().isIn(["true", "false"]).withMessage("Invalid sidebar filter."),
  query("search")
    .optional()
    .isString()
    .withMessage("Search must be a string.")
    .bail()
    .trim()
    .isLength({ max: 100 })
    .withMessage("Search must be 100 characters or fewer."),
  query("isArchived")
    .optional()
    .isIn(["true", "false"])
    .withMessage("isArchived must be true or false."),
  query("page")
    .optional()
    .isInt({ min: 1, max: 1000000 })
    .withMessage("Page must be a positive integer.")
    .bail()
    .toInt(),
  query("limit")
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage("Limit must be between 1 and 100.")
    .bail()
    .toInt(),
];

export const messageListValidators = [
  query("page")
    .optional()
    .isInt({ min: 1, max: 1000000 })
    .withMessage("Page must be a positive integer.")
    .bail()
    .toInt(),
  query("limit")
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage("Limit must be between 1 and 100.")
    .bail()
    .toInt(),
];

export const createConversationValidators = [
  body("projectId").optional({ values: "null" }).isString().bail().isMongoId().withMessage("Invalid project ID."),
  body("title")
    .optional()
    .isString()
    .withMessage("Title must be a string.")
    .bail()
    .trim()
    .isLength({ min: 1, max: 120 })
    .withMessage("Title must be between 1 and 120 characters."),
];

export const updateConversationValidators = [
  body("title")
    .optional()
    .isString()
    .withMessage("Title must be a string.")
    .bail()
    .trim()
    .isLength({ min: 1, max: 120 })
    .withMessage("Title must be between 1 and 120 characters."),
  body("isPinned")
    .optional()
    .custom((value) => typeof value === "boolean")
    .withMessage("isPinned must be a boolean."),
  body("isArchived")
    .optional()
    .custom((value) => typeof value === "boolean")
    .withMessage("isArchived must be a boolean."),
];

export const createMessageValidators = [
  body("content")
    .isString()
    .withMessage("Message content must be a string.")
    .bail()
    .trim()
    .isLength({ min: 1, max: MESSAGE_MAX_LENGTH })
    .withMessage(
      `Message content must be between 1 and ${MESSAGE_MAX_LENGTH} characters.`,
    ),
];

export const messageFeedbackValidators = [
  body("feedback")
    .custom((value) => value === null || value === "up" || value === "down")
    .withMessage("Feedback must be up, down, or null."),
];

const isValidGuestMessage = (message) =>
  message &&
  typeof message === "object" &&
  !Array.isArray(message) &&
  Object.keys(message).length === 2 &&
  Object.hasOwn(message, "role") &&
  Object.hasOwn(message, "content") &&
  message.role === "user" &&
  typeof message.content === "string" &&
  message.content.trim().length > 0 &&
  message.content.trim().length <= MESSAGE_MAX_LENGTH;

export const importConversationValidators = [
  body("guestImportId")
    .isUUID(4)
    .withMessage("Guest conversation identifier must be a UUID."),
  body("title")
    .isString()
    .withMessage("Title must be a string.")
    .bail()
    .trim()
    .isLength({ min: 1, max: 120 })
    .withMessage("Title must be between 1 and 120 characters."),
  body("messages")
    .isArray({ min: 1, max: IMPORT_MAX_MESSAGES })
    .withMessage(
      `Guest imports must contain 1 to ${IMPORT_MAX_MESSAGES} messages.`,
    )
    .bail()
    .custom((messages) => {
      if (!messages.every(isValidGuestMessage)) return false;
      const totalBytes = messages.reduce(
        (total, message) => total + Buffer.byteLength(message.content.trim(), "utf8"),
        0,
      );
      return totalBytes <= IMPORT_MAX_BYTES;
    })
    .withMessage(
      `Guest imports accept user messages only and are limited to ${IMPORT_MAX_BYTES} bytes.`,
    ),
];
