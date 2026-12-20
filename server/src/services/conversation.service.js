import mongoose from "mongoose";
import {
  getAutomaticConversationTitleFields,
  getConversationTitleSource,
} from "../../../shared/conversationTitle.mjs";
import { SELECTED_REFERENCE_MAX_LENGTH } from "../../../shared/chatLimits.mjs";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";

const OBJECT_ID_PATTERN = /^[\da-f]{24}$/i;
const UUID_V4_PATTERN =
  /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const TITLE_MAX_LENGTH = 120;
export const MESSAGE_MAX_LENGTH = 8000;
export const IMPORT_MAX_MESSAGES = 50;
export const IMPORT_MAX_BYTES = 8000;
const AI_CONTEXT_MESSAGE_LIMIT = 12;
const AI_PENDING_LEASE_MS = 90_000;
const AI_MAX_VERSIONS = 5;
const AI_MAX_BRANCHES = 20;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

const httpError = (statusCode, message) =>
  Object.assign(new Error(message), { statusCode });

const requireObjectId = (id, label = "conversation") => {
  if (typeof id !== "string" || !OBJECT_ID_PATTERN.test(id)) {
    throw httpError(400, `Invalid ${label} ID.`);
  }
};

const requireGenerationId = (generationId) => {
  if (typeof generationId !== "string" || !UUID_V4_PATTERN.test(generationId)) {
    throw httpError(400, "Invalid AI request identifier.");
  }
};

const requireMessageId = (id) => requireObjectId(id, "message");

const normalizeTitle = (title) => {
  if (typeof title !== "string") {
    throw httpError(400, "Conversation title must be a string.");
  }
  const normalized = title.trim();
  if (!normalized || normalized.length > TITLE_MAX_LENGTH) {
    throw httpError(
      400,
      `Conversation title must be between 1 and ${TITLE_MAX_LENGTH} characters.`,
    );
  }
  return normalized;
};

const normalizeMessageContent = (content) => {
  if (typeof content !== "string") {
    throw httpError(400, "Message content must be a string.");
  }
  const normalized = content.trim();
  if (!normalized || normalized.length > MESSAGE_MAX_LENGTH) {
    throw httpError(
      400,
      `Message content must be between 1 and ${MESSAGE_MAX_LENGTH} characters.`,
    );
  }
  return normalized;
};

const normalizeSelectedReference = (reference) => {
  if (reference === undefined) return undefined;
  if (
    !reference ||
    typeof reference !== "object" ||
    Array.isArray(reference) ||
    Object.keys(reference).length !== 2 ||
    typeof reference.messageId !== "string"
  ) {
    throw httpError(400, "Selected reference is invalid.");
  }
  requireObjectId(reference.messageId, "selected reference message");
  if (
    typeof reference.text !== "string" ||
    !reference.text.trim() ||
    reference.text.trim().length > SELECTED_REFERENCE_MAX_LENGTH
  ) {
    throw httpError(400, "Selected reference text is invalid or too long.");
  }
  return {
    messageId: reference.messageId,
    text: reference.text.trim(),
  };
};

const sameSelectedReference = (left, right) =>
  (!left && !right) ||
  (left &&
    right &&
    String(left.messageId) === right.messageId &&
    left.text === right.text);

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const publicConversation = (conversation) => ({
  id: String(conversation._id),
  title: conversation.title,
  titleSource: getConversationTitleSource(conversation),
  isPinned: conversation.isPinned,
  isArchived: conversation.isArchived,
  createdAt: conversation.createdAt,
  updatedAt: conversation.updatedAt,
  lastMessageAt: conversation.lastMessageAt,
});

const publicMessage = (message) => ({
  id: String(message._id),
  conversationId: String(message.conversationId),
  role: message.role,
  content: message.content,
  status: message.status,
  feedback: message.feedback || null,
  ...(message.selectedReference
    ? {
        selectedReference: {
          messageId: String(message.selectedReference.messageId),
          text: message.selectedReference.text,
        },
      }
    : {}),
  ...(message.branchId ? { branchId: message.branchId } : {}),
  ...(message.parentMessageId
    ? { parentMessageId: String(message.parentMessageId) }
    : {}),
  ...(message.versionGroupId
    ? { versionGroupId: String(message.versionGroupId) }
    : {}),
  ...(Number.isInteger(message.version) ? { version: message.version } : {}),
  createdAt: message.createdAt,
  updatedAt: message.updatedAt,
});

const runMongoTransaction = async (operation) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

const createInSession = async (Model, document, session) => {
  const [createdDocument] = await Model.create(
    [document],
    session ? { session } : undefined,
  );
  return createdDocument;
};

const inSession = (query, session) =>
  session && typeof query?.session === "function" ? query.session(session) : query;

const serviceError = (error, logger, nodeEnv) => {
  if (error?.statusCode) return error;
  if (nodeEnv === "development") {
    const name =
      typeof error?.name === "string" &&
      /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name)
        ? error.name
        : "Error";
    const code =
      (typeof error?.code === "string" &&
        /^[A-Za-z0-9_-]{1,32}$/.test(error.code)) ||
      (typeof error?.code === "number" && Number.isSafeInteger(error.code))
        ? error.code
        : undefined;
    logger.error?.("Conversation service operation failed.", {
      name,
      ...(code === undefined ? {} : { code }),
    });
  }
  return httpError(503, "Conversation service is temporarily unavailable.");
};

export const createConversationService = ({
  ConversationModel = Conversation,
  MessageModel = Message,
  withTransaction = runMongoTransaction,
  logger = console,
  nodeEnv = process.env.NODE_ENV,
} = {}) => {
  const handleServiceError = (error) => serviceError(error, logger, nodeEnv);

  const findOwnedConversation = async (userId, conversationId, session) => {
    const query = ConversationModel.findOne({
      _id: conversationId,
      userId,
    });
    return inSession(query, session);
  };

  const automaticTitleUpdates = async (
    conversation,
    conversationId,
    content,
    session,
    excludedMessageId,
  ) => {
    if (
      !["default", "provisional"].includes(
        getConversationTitleSource(conversation),
      )
    ) {
      return {};
    }

    const historyQuery = inSession(
      MessageModel.find({ conversationId, role: "user" }),
      session,
    );
    const history = await historyQuery
      .sort({ createdAt: 1, _id: 1 })
      .limit(100);
    const previousMessages = history
      .filter(
        (message) =>
          message.status !== "failed" &&
          (!excludedMessageId ||
            String(message._id) !== String(excludedMessageId)),
      )
      .map(({ content: messageContent }) => messageContent);
    return getAutomaticConversationTitleFields(conversation, [
      ...previousMessages,
      content,
    ]);
  };

  const loadImportedConversation = async (userId, guestImportId) => {
    const conversation = await ConversationModel.findOne({
      userId,
      guestImportId,
    });
    if (!conversation) return null;

    const messages = await MessageModel.find({
      conversationId: conversation._id,
    })
      .sort({ createdAt: 1, _id: 1 })
      .limit(IMPORT_MAX_MESSAGES);

    return {
      conversation: publicConversation(conversation),
      messages: messages.map(publicMessage),
      alreadyImported: true,
    };
  };

  const listMessagesForConversation = async (conversationId) =>
    MessageModel.find({ conversationId })
      .sort({ createdAt: 1, _id: 1 })
      .limit(IMPORT_MAX_MESSAGES);

  const findGenerationMessage = (conversationId, generationId, role, session) =>
    inSession(
      MessageModel.findOne({ conversationId, generationId, role }),
      session,
    );

  const addTrustedMessage = async (
    userId,
    conversationId,
    content,
    role,
    { generationId, completeAiTurn = false } = {},
  ) => {
    requireObjectId(conversationId);
    const normalizedContent = normalizeMessageContent(content);
    if (generationId) requireGenerationId(generationId);

    try {
      return await withTransaction(async (session) => {
        const conversation = await findOwnedConversation(
          userId,
          conversationId,
          session,
        );
        if (!conversation) {
          throw httpError(404, "Conversation not found.");
        }

        if (generationId) {
          const existingAssistant = await findGenerationMessage(
            conversationId,
            generationId,
            "assistant",
            session,
          );
          if (existingAssistant) {
            return {
              message: publicMessage(existingAssistant),
              conversation: publicConversation(conversation),
              alreadyCompleted: true,
            };
          }
        }

        if (completeAiTurn) {
          const userMessage = await findGenerationMessage(
            conversationId,
            generationId,
            "user",
            session,
          );
          if (!userMessage || userMessage.status === "failed") {
            throw httpError(409, "AI request is no longer active.");
          }
          if (userMessage.status !== "complete") {
            const completedUserMessage = await inSession(
              MessageModel.findOneAndUpdate(
                {
                  _id: userMessage._id,
                  conversationId,
                  generationId,
                  role: "user",
                  status: "pending",
                },
                { $set: { status: "complete" } },
                { returnDocument: "after", runValidators: true },
              ),
              session,
            );
            if (!completedUserMessage) {
              throw httpError(409, "AI request is no longer active.");
            }
          }
        }

        const titleUpdates =
          role === "user"
            ? await automaticTitleUpdates(
                conversation,
                conversationId,
                normalizedContent,
                session,
              )
            : {};
        const message = await createInSession(
          MessageModel,
          {
            conversationId,
            role,
            content: normalizedContent,
            status: "complete",
            ...(generationId ? { generationId } : {}),
          },
          session,
        );
        const updatedConversation = await ConversationModel.findOneAndUpdate(
          { _id: conversationId, userId },
          {
            $set: {
              lastMessageAt: message.createdAt || new Date(),
              ...titleUpdates,
            },
          },
          {
            returnDocument: "after",
            runValidators: true,
            ...(session ? { session } : {}),
          },
        );
        if (!updatedConversation) {
          throw httpError(404, "Conversation not found.");
        }

        return {
          message: publicMessage(message),
          conversation: publicConversation(updatedConversation),
        };
      });
    } catch (error) {
      throw handleServiceError(error);
    }
  };

  const startAiTurn = async (
    userId,
    conversationId,
    { generationId, content, selectedReference },
  ) => {
    requireObjectId(conversationId);
    requireGenerationId(generationId);
    const normalizedContent = normalizeMessageContent(content);
    const normalizedReference = normalizeSelectedReference(selectedReference);

    try {
      return await withTransaction(async (session) => {
        let conversation = await findOwnedConversation(
          userId,
          conversationId,
          session,
        );
        if (!conversation) {
          throw httpError(404, "Conversation not found.");
        }

        if (normalizedReference) {
          const referencedMessage = await inSession(
            MessageModel.findOne({
              _id: normalizedReference.messageId,
              conversationId,
              role: "assistant",
              status: "complete",
            }),
            session,
          );
          if (!referencedMessage) {
            throw httpError(
              400,
              "Selected text must come from a completed response in this conversation.",
            );
          }
        }

        let userMessage = await findGenerationMessage(
          conversationId,
          generationId,
          "user",
          session,
        );
        if (
          userMessage &&
          (userMessage.content !== normalizedContent ||
            !sameSelectedReference(
              userMessage.selectedReference,
              normalizedReference,
            ))
        ) {
          throw httpError(409, "AI request identifier was already used.");
        }

        const titleUpdates = await automaticTitleUpdates(
          conversation,
          conversationId,
          normalizedContent,
          session,
          userMessage?._id,
        );
        const existingAssistant = await findGenerationMessage(
          conversationId,
          generationId,
          "assistant",
          session,
        );
        if (existingAssistant) {
          if (Object.keys(titleUpdates).length) {
            conversation = await inSession(
              ConversationModel.findOneAndUpdate(
                { _id: conversationId, userId },
                { $set: titleUpdates },
                { returnDocument: "after", runValidators: true },
              ),
              session,
            );
            if (!conversation) {
              throw httpError(404, "Conversation not found.");
            }
          }
          return {
            completed: true,
            assistantMessage: publicMessage(existingAssistant),
            conversation: publicConversation(conversation),
          };
        }

        if (userMessage) {
          const pendingAge =
            Date.now() -
            new Date(userMessage.updatedAt || userMessage.createdAt).getTime();
          if (
            userMessage.status === "pending" &&
            pendingAge < AI_PENDING_LEASE_MS
          ) {
            throw httpError(409, "AI request is already being processed.");
          }

          userMessage = await inSession(
            MessageModel.findOneAndUpdate(
              {
                _id: userMessage._id,
                conversationId,
                generationId,
                role: "user",
              },
              { $set: { status: "pending" } },
              { returnDocument: "after", runValidators: true },
            ),
            session,
          );
          if (Object.keys(titleUpdates).length) {
            conversation = await inSession(
              ConversationModel.findOneAndUpdate(
                { _id: conversationId, userId },
                { $set: titleUpdates },
                { returnDocument: "after", runValidators: true },
              ),
              session,
            );
            if (!conversation) {
              throw httpError(404, "Conversation not found.");
            }
          }
        } else {
          userMessage = await createInSession(
            MessageModel,
            {
              conversationId,
              generationId,
              role: "user",
              content: normalizedContent,
              status: "pending",
              ...(normalizedReference
                ? { selectedReference: normalizedReference }
                : {}),
            },
            session,
          );
          const updatedConversation = await inSession(
            ConversationModel.findOneAndUpdate(
              { _id: conversationId, userId },
              {
                $set: {
                  lastMessageAt: userMessage.createdAt || new Date(),
                  ...titleUpdates,
                },
              },
              { returnDocument: "after", runValidators: true },
            ),
            session,
          );
          if (!updatedConversation) {
            throw httpError(404, "Conversation not found.");
          }
          conversation = updatedConversation;
        }

        if (!userMessage) {
          throw httpError(409, "AI request could not be started.");
        }

        const contextQuery = inSession(
          MessageModel.find({
            conversationId,
            $or: [
              { status: "complete" },
              {
                generationId,
                role: "user",
                status: "pending",
              },
            ],
          }),
          session,
        );
        const history = await contextQuery
          .sort({ createdAt: -1, _id: -1 })
          .limit(AI_CONTEXT_MESSAGE_LIMIT);

        return {
          completed: false,
          userMessageId: String(userMessage._id),
          conversation: publicConversation(conversation),
          messages: history
            .reverse()
            .map(({ role, content, selectedReference }) => ({
              role,
              content,
              ...(selectedReference
                ? {
                    selectedReference: {
                      messageId: String(selectedReference.messageId),
                      text: selectedReference.text,
                    },
                  }
                : {}),
            })),
        };
      });
    } catch (error) {
      throw handleServiceError(error);
    }
  };

  const startStreamingAiTurn = async (
    userId,
    conversationId,
    {
      generationId,
      action = "normal",
      content,
      selectedReference,
      parentMessageId,
      branchId,
    },
  ) => {
    requireObjectId(conversationId);
    requireGenerationId(generationId);
    if (!["normal", "regenerate", "edit"].includes(action)) {
      throw httpError(400, "Invalid AI stream action.");
    }
    if (action !== "regenerate") {
      content = normalizeMessageContent(content);
    }
    generationId = generationId.toLowerCase();
    branchId = branchId?.toLowerCase();
    parentMessageId = parentMessageId?.toLowerCase();
    let normalizedReference =
      action === "regenerate"
        ? undefined
        : normalizeSelectedReference(selectedReference);
    if (normalizedReference) {
      normalizedReference.messageId = normalizedReference.messageId.toLowerCase();
    }
    if (action !== "normal") requireMessageId(parentMessageId);
    if (action === "edit" || (action === "normal" && branchId)) {
      requireGenerationId(branchId);
    }

    try {
      return await withTransaction(async (session) => {
        let conversation = await findOwnedConversation(
          userId,
          conversationId,
          session,
        );
        if (!conversation) throw httpError(404, "Conversation not found.");

        const existingAssistant = await findGenerationMessage(
          conversationId,
          generationId,
          "assistant",
          session,
        );
        if (existingAssistant) {
          if (existingAssistant.status !== "complete") {
            throw httpError(409, "AI request identifier was already used.");
          }
          let replayUser;
          let replayParent;
          if (action === "regenerate") {
            requireMessageId(parentMessageId);
            replayParent = await inSession(
              MessageModel.findOne({
                _id: parentMessageId,
                conversationId,
                role: "user",
                status: "complete",
              }),
              session,
            );
            if (
              !replayParent ||
              String(existingAssistant.parentMessageId || "") !==
                String(replayParent._id)
            ) {
              throw httpError(409, "AI request identifier was already used.");
            }
          } else {
            replayUser = await findGenerationMessage(
              conversationId,
              generationId,
              "user",
              session,
            );
            if (
              !replayUser ||
              replayUser.content !== content ||
              !sameSelectedReference(
                replayUser.selectedReference,
                normalizedReference,
              ) ||
              (replayUser.branchId || undefined) !== branchId ||
              (action === "edit" &&
                String(replayUser.parentMessageId || "") !==
                  String(parentMessageId))
            ) {
              throw httpError(409, "AI request identifier was already used.");
            }
          }
          return {
            completed: true,
            assistantMessage: publicMessage(existingAssistant),
            conversation: publicConversation(conversation),
            ...(replayUser ? { userMessage: publicMessage(replayUser) } : {}),
            metadata: {
              userMessageId: String(
                replayUser?._id || replayParent?._id ||
                  existingAssistant.parentMessageId,
              ),
              assistantMessageId: String(existingAssistant._id),
              parentMessageId: String(
                existingAssistant.parentMessageId ||
                  replayParent?._id ||
                  replayUser?._id,
              ),
              versionGroupId: String(
                existingAssistant.versionGroupId ||
                  replayParent?._id ||
                  replayUser?._id,
              ),
              ...(existingAssistant.branchId || replayUser?.branchId
                ? {
                    branchId:
                      existingAssistant.branchId || replayUser.branchId,
                  }
                : {}),
              version: existingAssistant.version || 1,
            },
          };
        }

        let parent;
        if (action !== "normal") {
          parent = await inSession(
            MessageModel.findOne({
              _id: parentMessageId,
              conversationId,
              role: "user",
              status: "complete",
            }),
            session,
          );
          if (!parent) throw httpError(404, "Parent message not found.");
          if (action === "regenerate") {
            content = parent.content;
            normalizedReference = parent.selectedReference
              ? normalizeSelectedReference({
                  messageId: String(parent.selectedReference.messageId),
                  text: parent.selectedReference.text,
                })
              : undefined;
          }
        }

        if (normalizedReference) {
          const referencedMessage = await inSession(
            MessageModel.findOne({
              _id: normalizedReference.messageId,
              conversationId,
              role: "assistant",
              status: "complete",
            }),
            session,
          );
          if (!referencedMessage) {
            throw httpError(
              400,
              "Selected text must come from a completed response in this conversation.",
            );
          }
        }

        let userMessage;
        let versionGroupId;
        let version;
        let effectiveBranchId;
        let assistantParentMessageId;
        let branchBaseParent;

        if (action === "normal") {
          effectiveBranchId = branchId;
          if (effectiveBranchId) {
            const branchMessage = await inSession(
              MessageModel.findOne({
                conversationId,
                branchId: effectiveBranchId,
              }),
              session,
            );
            if (!branchMessage) throw httpError(404, "Branch not found.");
            const roots = await inSession(
              MessageModel.find({
                conversationId,
                branchId: effectiveBranchId,
                role: "user",
              }),
              session,
            );
            const root = roots.sort(
              (left, right) =>
                new Date(left.createdAt).getTime() -
                new Date(right.createdAt).getTime(),
            )[0];
            if (root?.parentMessageId) {
              branchBaseParent = await inSession(
                MessageModel.findOne({
                  _id: root.parentMessageId,
                  conversationId,
                  role: "user",
                }),
                session,
              );
            }
          }
          userMessage = await findGenerationMessage(
            conversationId,
            generationId,
            "user",
            session,
          );
          if (
            userMessage &&
            (userMessage.content !== content ||
              !sameSelectedReference(
                userMessage.selectedReference,
                normalizedReference,
              ) ||
              (userMessage.branchId || undefined) !== effectiveBranchId)
          ) {
            throw httpError(409, "AI request identifier was already used.");
          }
          if (userMessage?.status === "pending") {
            const age =
              Date.now() -
              new Date(userMessage.updatedAt || userMessage.createdAt).getTime();
            if (age < AI_PENDING_LEASE_MS) {
              throw httpError(409, "AI request is already being processed.");
            }
          }
          if (!userMessage) {
            const titleUpdates = await automaticTitleUpdates(
              conversation,
              conversationId,
              content,
              session,
            );
            userMessage = await createInSession(
              MessageModel,
              {
                conversationId,
                generationId,
                role: "user",
                content,
                status: "pending",
                ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
                ...(normalizedReference
                  ? { selectedReference: normalizedReference }
                  : {}),
              },
              session,
            );
            const updatedConversation = await inSession(
              ConversationModel.findOneAndUpdate(
                { _id: conversationId, userId },
                {
                  $set: {
                    lastMessageAt: userMessage.createdAt || new Date(),
                    ...titleUpdates,
                  },
                },
                { returnDocument: "after", runValidators: true },
              ),
              session,
            );
            if (!updatedConversation) {
              throw httpError(404, "Conversation not found.");
            }
            conversation = updatedConversation;
          } else {
            userMessage = await inSession(
              MessageModel.findOneAndUpdate(
                { _id: userMessage._id, conversationId, generationId, role: "user" },
                { $set: { status: "pending" } },
                { returnDocument: "after", runValidators: true },
              ),
              session,
            );
          }
          versionGroupId = userMessage._id;
          version = 1;
          assistantParentMessageId = userMessage._id;
        } else if (action === "regenerate") {
          const versions = await inSession(
            MessageModel.find({
              conversationId,
              role: "assistant",
              versionGroupId: parent._id,
            }),
            session,
          );
          let originalAssistant = parent.generationId
            ? await findGenerationMessage(
                conversationId,
                parent.generationId,
                "assistant",
                session,
              )
            : null;
          const originalIsGrouped =
            originalAssistant &&
            String(originalAssistant.versionGroupId || "") ===
              String(parent._id);
          const versionCount =
            versions.length + (originalAssistant && !originalIsGrouped ? 1 : 0);
          if (versionCount >= AI_MAX_VERSIONS) {
            throw httpError(409, "This response has reached its version limit.");
          }
          if (originalAssistant && !originalIsGrouped) {
            originalAssistant = await inSession(
              MessageModel.findOneAndUpdate(
                { _id: originalAssistant._id, conversationId, role: "assistant" },
                {
                  $set: {
                    parentMessageId: parent._id,
                    versionGroupId: parent._id,
                    version: 1,
                  },
                },
                { returnDocument: "after", runValidators: true },
              ),
              session,
            );
          }
          versionGroupId = parent._id;
          version = versionCount + 1;
          effectiveBranchId = parent.branchId;
          assistantParentMessageId = parent._id;
          userMessage = parent;
        } else {
          effectiveBranchId = branchId;
          const repeatedUser = await findGenerationMessage(
            conversationId,
            generationId,
            "user",
            session,
          );
          if (repeatedUser) {
            if (
              repeatedUser.content !== content ||
              repeatedUser.branchId !== branchId ||
              String(repeatedUser.parentMessageId || "") !==
                String(parent._id) ||
              !sameSelectedReference(
                repeatedUser.selectedReference,
                normalizedReference,
              )
            ) {
              throw httpError(409, "AI request identifier was already used.");
            }
            if (repeatedUser.status === "pending") {
              const age =
                Date.now() -
                new Date(
                  repeatedUser.updatedAt || repeatedUser.createdAt,
                ).getTime();
              if (age < AI_PENDING_LEASE_MS) {
                throw httpError(409, "AI request is already being processed.");
              }
            }
            userMessage = await inSession(
              MessageModel.findOneAndUpdate(
                {
                  _id: repeatedUser._id,
                  conversationId,
                  generationId,
                  role: "user",
                },
                { $set: { status: "pending" } },
                { returnDocument: "after", runValidators: true },
              ),
              session,
            );
          } else {
            const branchMessages = await inSession(
              MessageModel.find({ conversationId, branchId }),
              session,
            );
            if (branchMessages.length) {
              throw httpError(409, "Branch identifier is already in use.");
            }
            const allBranchMessages = await inSession(
              MessageModel.find({ conversationId }),
              session,
            );
            const knownBranches = new Set(
              allBranchMessages
                .map((message) => message.branchId)
                .filter(Boolean),
            );
            if (knownBranches.size >= AI_MAX_BRANCHES) {
              throw httpError(409, "This conversation has reached its branch limit.");
            }
            userMessage = await createInSession(
              MessageModel,
              {
                conversationId,
                generationId,
                role: "user",
                content,
                status: "pending",
                branchId,
                isBranchRoot: true,
                parentMessageId: parent._id,
                ...(normalizedReference
                  ? { selectedReference: normalizedReference }
                  : {}),
              },
              session,
            );
            const titleUpdates = await automaticTitleUpdates(
              conversation,
              conversationId,
              content,
              session,
              parent._id,
            );
            const updatedConversation = await inSession(
              ConversationModel.findOneAndUpdate(
                { _id: conversationId, userId },
                {
                  $set: {
                    lastMessageAt: userMessage.createdAt || new Date(),
                    ...titleUpdates,
                  },
                },
                { returnDocument: "after", runValidators: true },
              ),
              session,
            );
            if (!updatedConversation) throw httpError(404, "Conversation not found.");
            conversation = updatedConversation;
          }
          versionGroupId = userMessage._id;
          version = 1;
          assistantParentMessageId = userMessage._id;
        }

        if (!userMessage) throw httpError(409, "AI request could not be started.");
        const assistantMessageId = new mongoose.Types.ObjectId();
        const recent = await inSession(
          MessageModel.find({ conversationId, status: "complete" }),
          session,
        );
        const sortedRecent = recent
          .sort((left, right) => {
            const timeDelta =
              new Date(left.createdAt).getTime() -
              new Date(right.createdAt).getTime();
            return timeDelta || String(left._id).localeCompare(String(right._id));
          })
          .filter((message) => {
            if (action === "regenerate" || action === "edit") {
              if (message.branchId && message.branchId !== parent.branchId) {
                return false;
              }
              const parentTime = new Date(parent.createdAt).getTime();
              const messageTime = new Date(message.createdAt).getTime();
              return (
                messageTime < parentTime ||
                (messageTime === parentTime &&
                  String(message._id) < String(parent._id))
              );
            }
            if (!effectiveBranchId) return !message.branchId;
            if (message.branchId === effectiveBranchId) return true;
            const baseBranchId = branchBaseParent?.branchId;
            if (effectiveBranchId) {
              if (message.branchId && message.branchId !== baseBranchId) {
                return false;
              }
              if (!branchBaseParent) return !message.branchId;
              const parentTime = new Date(branchBaseParent.createdAt).getTime();
              const messageTime = new Date(message.createdAt).getTime();
              return (
                messageTime < parentTime ||
                (messageTime === parentTime &&
                  String(message._id) < String(branchBaseParent._id))
              );
            }
            return !message.branchId;
          })
          .slice(-AI_CONTEXT_MESSAGE_LIMIT);
        const context = sortedRecent.map((message) => ({
          role: message.role,
          content: message.content,
          ...(message.selectedReference
            ? {
                selectedReference: {
                  messageId: String(message.selectedReference.messageId),
                  text: message.selectedReference.text,
                },
              }
            : {}),
        }));
        context.push({
          role: "user",
          content,
          ...(normalizedReference
            ? { selectedReference: normalizedReference }
            : {}),
        });

        return {
          completed: false,
          ...(action === "regenerate"
            ? {}
            : { userMessage: publicMessage(userMessage) }),
          messages: context.slice(-AI_CONTEXT_MESSAGE_LIMIT),
          metadata: {
            userMessageId: String(userMessage._id),
            assistantMessageId: String(assistantMessageId),
            ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
            parentMessageId: String(assistantParentMessageId),
            versionGroupId: String(versionGroupId),
            version,
          },
        };
      });
    } catch (error) {
      throw handleServiceError(error);
    }
  };

  const finishStreamingAiTurn = async (
    userId,
    conversationId,
    {
      generationId,
      assistantMessageId,
      text,
      status,
      userMessageId,
      ...metadata
    },
  ) => {
    requireObjectId(conversationId);
    requireGenerationId(generationId);
    if (assistantMessageId) requireMessageId(assistantMessageId);
    const normalizedText = text ? normalizeMessageContent(text) : "";
    if (!["complete", "failed", "stopped"].includes(status)) {
      throw httpError(400, "Invalid AI generation status.");
    }
    try {
      return await withTransaction(async (session) => {
        let conversation = await findOwnedConversation(
          userId,
          conversationId,
          session,
        );
        if (!conversation) throw httpError(404, "Conversation not found.");
        const existing = await findGenerationMessage(
          conversationId,
          generationId,
          "assistant",
          session,
        );
        if (existing) {
          return {
            message: publicMessage(existing),
            conversation: publicConversation(conversation),
            alreadyCompleted: true,
          };
        }

        const user = userMessageId
          ? await inSession(
              MessageModel.findOne({
                _id: userMessageId,
                conversationId,
                role: "user",
              }),
              session,
            )
          : null;
        if (user && user.status === "pending") {
          await inSession(
            MessageModel.findOneAndUpdate(
              { _id: user._id, conversationId, status: "pending" },
              {
                $set: {
                  status:
                    status === "failed"
                      ? "failed"
                      : status === "stopped" && !normalizedText
                        ? "stopped"
                        : "complete",
                },
              },
              { returnDocument: "after", runValidators: true },
            ),
            session,
          );
        }

        let message;
        if (normalizedText) {
          message = await createInSession(
            MessageModel,
            {
              ...(assistantMessageId
                ? { _id: assistantMessageId }
                : {}),
              conversationId,
              generationId,
              role: "assistant",
              content: normalizedText,
              status:
                status === "stopped"
                  ? "partial"
                  : status === "failed"
                    ? "failed"
                    : "complete",
              ...(metadata.branchId ? { branchId: metadata.branchId } : {}),
              ...(metadata.parentMessageId
                ? { parentMessageId: metadata.parentMessageId }
                : {}),
              ...(metadata.versionGroupId
                ? { versionGroupId: metadata.versionGroupId }
                : {}),
              ...(metadata.version ? { version: metadata.version } : {}),
            },
            session,
          );
        }
        const updatedConversation = await inSession(
          ConversationModel.findOneAndUpdate(
            { _id: conversationId, userId },
            {
              $set: {
                lastMessageAt:
                  message?.createdAt || user?.createdAt || new Date(),
              },
            },
            { returnDocument: "after", runValidators: true },
          ),
          session,
        );
        if (!updatedConversation) throw httpError(404, "Conversation not found.");
        conversation = updatedConversation;
        return {
          ...(message ? { message: publicMessage(message) } : {}),
          conversation: publicConversation(conversation),
        };
      });
    } catch (error) {
      throw handleServiceError(error);
    }
  };

  const failAiTurn = async (userId, conversationId, generationId) => {
    requireObjectId(conversationId);
    requireGenerationId(generationId);

    try {
      await withTransaction(async (session) => {
        const conversation = await findOwnedConversation(
          userId,
          conversationId,
          session,
        );
        if (!conversation) {
          throw httpError(404, "Conversation not found.");
        }
        await inSession(
          MessageModel.findOneAndUpdate(
            {
              conversationId,
              generationId,
              role: "user",
              status: "pending",
            },
            { $set: { status: "failed" } },
            { returnDocument: "after", runValidators: true },
          ),
          session,
        );
      });
    } catch (error) {
      throw handleServiceError(error);
    }
  };

  return {
    async createConversation(userId, { title = "New conversation" } = {}) {
      const normalizedTitle = normalizeTitle(title);
      try {
        const conversation = await ConversationModel.create({
          userId,
          title: normalizedTitle,
          titleSource:
            normalizedTitle === "New conversation" ? "default" : "manual",
        });
        return publicConversation(conversation);
      } catch (error) {
        throw handleServiceError(error);
      }
    },

    async listConversations(
      userId,
      { search = "", isArchived = false, page = 1, limit = DEFAULT_PAGE_SIZE } = {},
    ) {
      if (
        typeof search !== "string" ||
        search.length > 100 ||
        typeof isArchived !== "boolean" ||
        !Number.isInteger(page) ||
        page < 1 ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > MAX_PAGE_SIZE
      ) {
        throw httpError(400, "Invalid conversation list options.");
      }

      const filter = { userId, isArchived };
      if (search.trim()) {
        filter.title = {
          $regex: escapeRegExp(search.trim()),
          $options: "i",
        };
      }

      try {
        const [conversations, total] = await Promise.all([
          ConversationModel.find(filter)
            .sort({
              isPinned: -1,
              lastMessageAt: -1,
              updatedAt: -1,
              _id: -1,
            })
            .skip((page - 1) * limit)
            .limit(limit),
          ConversationModel.countDocuments(filter),
        ]);
        const totalPages = Math.ceil(total / limit);

        return {
          conversations: conversations.map(publicConversation),
          pagination: {
            page,
            limit,
            total,
            totalPages,
            hasNextPage: page < totalPages,
            hasPreviousPage: page > 1,
          },
        };
      } catch (error) {
        throw handleServiceError(error);
      }
    },

    async getConversation(userId, conversationId) {
      requireObjectId(conversationId);
      try {
        const conversation = await findOwnedConversation(userId, conversationId);
        if (!conversation) {
          throw httpError(404, "Conversation not found.");
        }
        return publicConversation(conversation);
      } catch (error) {
        throw handleServiceError(error);
      }
    },

    async updateConversation(userId, conversationId, changes) {
      requireObjectId(conversationId);
      const updates = {};

      if (Object.hasOwn(changes, "title")) {
        updates.title = normalizeTitle(changes.title);
        updates.titleSource = "manual";
      }
      for (const field of ["isPinned", "isArchived"]) {
        if (Object.hasOwn(changes, field)) {
          if (typeof changes[field] !== "boolean") {
            throw httpError(400, `${field} must be a boolean.`);
          }
          updates[field] = changes[field];
        }
      }
      if (!Object.keys(updates).length) {
        throw httpError(400, "Provide a title or conversation setting to update.");
      }

      try {
        const conversation = await ConversationModel.findOneAndUpdate(
          { _id: conversationId, userId },
          { $set: updates },
          { returnDocument: "after", runValidators: true },
        );
        if (!conversation) {
          throw httpError(404, "Conversation not found.");
        }
        return publicConversation(conversation);
      } catch (error) {
        throw handleServiceError(error);
      }
    },

    async deleteConversation(userId, conversationId) {
      requireObjectId(conversationId);
      try {
        await withTransaction(async (session) => {
          const conversation = await findOwnedConversation(
            userId,
            conversationId,
            session,
          );
          if (!conversation) {
            throw httpError(404, "Conversation not found.");
          }

          await MessageModel.deleteMany(
            { conversationId },
            session ? { session } : undefined,
          );
          const deletion = await ConversationModel.deleteOne(
            { _id: conversationId, userId },
            session ? { session } : undefined,
          );
          if (deletion.deletedCount !== 1) {
            throw httpError(404, "Conversation not found.");
          }
        });
      } catch (error) {
        throw handleServiceError(error);
      }
    },

    async listMessages(
      userId,
      conversationId,
      { page = 1, limit = 50 } = {},
    ) {
      requireObjectId(conversationId);
      if (
        !Number.isInteger(page) ||
        page < 1 ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > MAX_PAGE_SIZE
      ) {
        throw httpError(400, "Invalid message pagination options.");
      }

      try {
        const conversation = await findOwnedConversation(userId, conversationId);
        if (!conversation) {
          throw httpError(404, "Conversation not found.");
        }
        const filter = { conversationId };
        const [messages, total] = await Promise.all([
          MessageModel.find(filter)
            .sort({ createdAt: 1, _id: 1 })
            .skip((page - 1) * limit)
            .limit(limit),
          MessageModel.countDocuments(filter),
        ]);
        const totalPages = Math.ceil(total / limit);

        return {
          messages: messages.map(publicMessage),
          pagination: {
            page,
            limit,
            total,
            totalPages,
            hasNextPage: page < totalPages,
            hasPreviousPage: page > 1,
          },
        };
      } catch (error) {
        throw handleServiceError(error);
      }
    },

    async updateMessageFeedback(userId, conversationId, messageId, feedback) {
      requireObjectId(conversationId);
      requireObjectId(messageId, "message");
      if (feedback !== null && !["up", "down"].includes(feedback)) {
        throw httpError(400, "Feedback must be up, down, or null.");
      }

      try {
        return await withTransaction(async (session) => {
          const conversation = await findOwnedConversation(
            userId,
            conversationId,
            session,
          );
          if (!conversation) {
            throw httpError(404, "Conversation not found.");
          }

          const update =
            feedback === null
              ? { $unset: { feedback: 1 } }
              : { $set: { feedback } };
          const message = await inSession(
            MessageModel.findOneAndUpdate(
              {
                _id: messageId,
                conversationId,
                role: "assistant",
                status: "complete",
              },
              update,
              { returnDocument: "after", runValidators: true },
            ),
            session,
          );
          if (!message) {
            throw httpError(404, "Message not found.");
          }
          return publicMessage(message);
        });
      } catch (error) {
        throw handleServiceError(error);
      }
    },

    addUserMessage(userId, conversationId, content) {
      return addTrustedMessage(userId, conversationId, content, "user");
    },

    addAssistantMessage(userId, conversationId, content, options = {}) {
      return addTrustedMessage(
        userId,
        conversationId,
        content,
        "assistant",
        options,
      );
    },

    startAiTurn,
    startStreamingAiTurn,
    finishStreamingAiTurn,

    completeAiTurn(userId, conversationId, generationId, content) {
      return addTrustedMessage(
        userId,
        conversationId,
        content,
        "assistant",
        { generationId, completeAiTurn: true },
      );
    },

    failAiTurn,

    async importGuestConversation(userId, input) {
      const { guestImportId, title, messages } = input;
      if (typeof guestImportId !== "string" || !UUID_V4_PATTERN.test(guestImportId)) {
        throw httpError(400, "Invalid guest conversation identifier.");
      }
      const normalizedTitle = normalizeTitle(title);
      if (
        !Array.isArray(messages) ||
        messages.length < 1 ||
        messages.length > IMPORT_MAX_MESSAGES
      ) {
        throw httpError(
          400,
          `A guest import must contain 1 to ${IMPORT_MAX_MESSAGES} messages.`,
        );
      }

      let totalBytes = 0;
      const importedMessages = messages.map((message) => {
        if (
          !message ||
          typeof message !== "object" ||
          Array.isArray(message) ||
          Object.keys(message).some((key) => !["role", "content"].includes(key)) ||
          message.role !== "user"
        ) {
          throw httpError(400, "Guest imports may contain user messages only.");
        }
        const content = normalizeMessageContent(message.content);
        totalBytes += Buffer.byteLength(content, "utf8");
        return content;
      });

      if (totalBytes > IMPORT_MAX_BYTES) {
        throw httpError(
          400,
          `Guest import messages must total ${IMPORT_MAX_BYTES} bytes or fewer.`,
        );
      }

      try {
        return await withTransaction(async (session) => {
          const existing = await inSession(
            ConversationModel.findOne({ userId, guestImportId }),
            session,
          );
          if (existing) {
            const existingMessages = await listMessagesForConversation(
              existing._id,
            );
            return {
              conversation: publicConversation(existing),
              messages: existingMessages.map(publicMessage),
              alreadyImported: true,
            };
          }

          const importedAt = Date.now();
          const messageDocuments = importedMessages.map((content, index) => {
            const createdAt = new Date(importedAt + index);
            return {
              conversationId: undefined,
              role: "user",
              content,
              status: "complete",
              createdAt,
              updatedAt: createdAt,
            };
          });
          const lastMessageAt =
            messageDocuments[messageDocuments.length - 1].createdAt;
          const conversation = await createInSession(
            ConversationModel,
            {
              userId,
              title: normalizedTitle,
              titleSource: "manual",
              guestImportId,
              lastMessageAt,
            },
            session,
          );

          for (const message of messageDocuments) {
            message.conversationId = conversation._id;
          }
          const createdMessages = await MessageModel.insertMany(
            messageDocuments,
            session ? { session } : undefined,
          );

          return {
            conversation: publicConversation(conversation),
            messages: createdMessages.map(publicMessage),
            alreadyImported: false,
          };
        });
      } catch (error) {
        if (error?.code === 11000) {
          try {
            const existing = await loadImportedConversation(userId, guestImportId);
            if (existing) return existing;
          } catch (lookupError) {
            throw handleServiceError(lookupError);
          }
        }
        throw handleServiceError(error);
      }
    },
  };
};

const conversationService = createConversationService();

export default conversationService;
