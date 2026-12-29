import Bookmark from "../models/Bookmark.js";
import SharedConversation from "../models/SharedConversation.js";
import { getMessagesForBranch, getMessagesWithSelectedVersions, orderTurns } from "../../../shared/chatHistory.mjs";
import mongoose from "mongoose";
import { searchOwnedChats } from "./chatSearch.js";
import {
  getAutomaticConversationTitleFields,
  getConversationTitleSource,
} from "../../../shared/conversationTitle.mjs";
import { SELECTED_REFERENCE_MAX_LENGTH } from "../../../shared/chatLimits.mjs";
import Conversation from "../models/Conversation.js";
import { retrieveMemory } from "./projectMemory.js";
import ProjectFile from "../models/ProjectFile.js";
import { resolveContextOptions, validContextOptions } from "./generationMetadata.js";
import ConversationInsight from "../models/ConversationInsight.js";
import Project from "../models/Project.js";
import { retrieveKnowledge } from "./knowledge/retrieval.js";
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

// Injected repositories may already return plain records.
const readOnly = query => typeof query?.lean === "function" ? query.lean() : query;
const chatFields = "projectId excludedFromProjectMemory title titleSource isPinned pinnedAt isArchived archivedAt createdAt updatedAt lastMessageAt";
const contextFields = "conversationId role content status selectedReference branchId parentMessageId versionGroupId version createdAt";
const messageFields = contextFields + " updatedAt feedback attachments generationMetadata memorySources sources";

async function readPage(model, filter, fields, sort, page, limit) {
  const offset = (page - 1) * limit;
  const rows = await readOnly(model.find(filter, fields).sort(sort).skip(offset).limit(limit));
  // An empty page past the first cannot establish the actual total.
  const exact = rows.length < limit && (page === 1 || rows.length > 0);
  return [rows, exact ? offset + rows.length : await model.countDocuments(filter)];
}

const publicConversation = (conversation) => ({
  id: String(conversation._id),
  ...(conversation.projectId && { excludedFromProjectMemory: conversation.excludedFromProjectMemory === true }),
  projectId: conversation.projectId ? String(conversation.projectId) : null,
  title: conversation.title,
  titleSource: getConversationTitleSource(conversation),
  isPinned: conversation.isPinned ?? false,
  pinnedAt: conversation.pinnedAt ?? null,
  isArchived: conversation.isArchived === undefined ? false : conversation.isArchived,
  archivedAt: conversation.archivedAt ?? null,
  createdAt: conversation.createdAt,
  updatedAt: conversation.updatedAt,
  lastMessageAt: conversation.lastMessageAt,
});

const publicMessage = (message) => ({
  id: String(message._id),
  conversationId: String(message.conversationId),
  role: message.role,
  content: message.content === undefined ? "" : message.content,
  status: message.status === undefined ? "complete" : message.status,
  feedback: message.feedback || null,
  ...(message.role === "assistant" && message.status === "complete" && message.generationMetadata &&
    { generationMetadata: message.generationMetadata }),
  ...(message.role === "assistant" && message.memorySources?.length && { memorySources: message.memorySources }),
  ...(message.role === "assistant" && message.sources?.length ? {
    sources: message.sources.map(({ sourceKey, name, excerpt, pageNumber, section, line, chunkIndex }) =>
      ({ sourceKey, name, excerpt, pageNumber, section, line, chunkIndex })),
  } : {}),
  ...(message.attachments?.length ? {
    attachments: message.attachments.map(({ name, size, mimeType }) => ({ name, size, mimeType })),
  } : {}),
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

export const runMongoTransaction = async (operation) => {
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

// All permanent message removals share the caller's ownership check and transaction.
export async function deleteMessages(MessageModel, BookmarkModel, conversationId, session, messageId) {
  const options = session ? { session } : undefined;
  await MessageModel.deleteMany({ conversationId, ...(messageId && { _id: messageId }) }, options);
  await BookmarkModel.deleteMany({ conversationId, ...(messageId && { messageId }) }, options);
}

export const createConversationService = ({
  retrieve = retrieveKnowledge,
  ProjectModel = Project,
  FileModel = ProjectFile,
  memorySearch = retrieveMemory,
  InsightModel = ConversationInsight,
  ShareModel = SharedConversation,
  BookmarkModel = Bookmark,
  ConversationModel = Conversation,
  MessageModel = Message,
  withTransaction = runMongoTransaction,
  logger = console,
  nodeEnv = process.env.NODE_ENV,
} = {}) => {
  const handleServiceError = (error) => serviceError(error, logger, nodeEnv);

  const withBookmarks = async (userId, conversationId, messages) => {
    if (!messages.length) return [];
    const saved = await readOnly(BookmarkModel.find({
      userId, conversationId, messageId: { $in: messages.map(message => message._id) },
    }, "messageId"));
    const ids = new Map(saved.map(row => [String(row.messageId), String(row._id)]));
    return messages.map(message => ({
      ...publicMessage(message), bookmarkId: ids.get(String(message._id)) || null,
    }));
  };

  const ownsConversation = (userId, _id) => readOnly(ConversationModel.findOne({ _id, userId }, "_id"));

  const findOwnedConversation = async (userId, conversationId, session) => {
    const query = ConversationModel.findOne({
      _id: conversationId,
      userId,
    });
    return inSession(query, session);
  };

  // Private turn input only. Never put this in message data or generation metadata.
  const projectContext = async (userId, conversation, session, query, options) => {
    if (!conversation.projectId) return {};
    const project = await inSession(ProjectModel.findOne(
      { _id: conversation.projectId, userId },
      { customInstructions: 1, instructionsEnabled: 1, memoryEnabled: 1, _id: 0 },
    ), session);
    if (!project) throw httpError(404, "Conversation not found.");
    const input = { userId, projectId: conversation.projectId, query, session };
    const contextOptions = resolveContextOptions(project, options);
    const knowledge = contextOptions.useProjectKnowledge ? await retrieve(input) : undefined;
    const projectInstructions = contextOptions.useProjectInstructions ? project.customInstructions.trim() : "";
    const resolved = { knowledge, projectInstructions, contextOptions };
    if (!contextOptions.useProjectMemory || !query?.trim()) return resolved;
    // Reserve 12k for normalized history/request and 4k for preferences.
    // Evidence shares the remaining 12,400 characters, documents first.
    let remaining = 12400 - (knowledge ?? []).reduce((sum, item) => sum + item.text.length, 0);
    const candidates = await memorySearch({ ...input, conversationId: conversation._id });
    const memory = candidates.filter(item => {
      if (item.text.length > remaining) return false;
      remaining -= item.text.length;
      return true;
    });
    return { ...resolved, memory, contextTruncated: memory.length < candidates.length };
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
      MessageModel.find({ conversationId, role: "user" }, "content status"),
      session,
    );
    const history = await readOnly(historyQuery
      .sort({ createdAt: 1, _id: 1 })
      .limit(100));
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
    const conversation = await readOnly(ConversationModel.findOne({
      userId,
      guestImportId,
    }, chatFields));
    if (!conversation) return null;

    const messages = await readOnly(MessageModel.find({
      conversationId: conversation._id,
    }, messageFields)
      .sort({ createdAt: 1, _id: 1 })
      .limit(IMPORT_MAX_MESSAGES));

    return {
      conversation: publicConversation(conversation),
      messages: messages.map(publicMessage),
      alreadyImported: true,
    };
  };

  const listMessagesForConversation = async (conversationId) =>
    readOnly(MessageModel.find({ conversationId }, messageFields)
      .sort({ createdAt: 1, _id: 1 })
      .limit(IMPORT_MAX_MESSAGES));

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
    { generationId, completeAiTurn = false, sources, memorySources, generationMetadata } = {},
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
            ...(completeAiTurn && generationMetadata && { generationMetadata }),
            ...(completeAiTurn && memorySources?.length ? { memorySources } : {}),
            ...(completeAiTurn && sources?.length ? { sources } : {}),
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
            branchId: { $exists: false },
            $or: [
              { status: "complete" },
              {
                generationId,
                role: "user",
                status: "pending",
              },
            ],
          }, contextFields),
          session,
        );
        const history = await readOnly(contextQuery
          .sort({ createdAt: -1, _id: -1 })
          .limit(AI_CONTEXT_MESSAGE_LIMIT + 1));
        const project = await projectContext(userId, conversation, session, normalizedContent);

        return {
          completed: false,
          ...project,
          contextTruncated: Boolean(project.contextTruncated || history.length > AI_CONTEXT_MESSAGE_LIMIT),
          userMessageId: String(userMessage._id),
          conversation: publicConversation(conversation),
          messages: getMessagesWithSelectedVersions(history.slice(0, AI_CONTEXT_MESSAGE_LIMIT).reverse().map(publicMessage))
            .filter(message => message.content)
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
      selectedResponseIds = [],
      contextOptions,
      attachments,
    },
  ) => {
    requireObjectId(conversationId);
    requireGenerationId(generationId);
    if (contextOptions !== undefined && (action !== "regenerate" || !validContextOptions(contextOptions))) {
      throw httpError(400, "Invalid context options.");
    }
    if (!["normal", "regenerate", "edit"].includes(action)) {
      throw httpError(400, "Invalid AI stream action.");
    }
    if (action === "normal" && attachments?.length &&
        (content === undefined || (typeof content === "string" && !content.trim()))) {
      content = "";
    } else if (action !== "regenerate") {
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
              replayUser.attachments?.length ||
              attachments?.length ||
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
          if (parent.attachments?.length)
            throw httpError(409, "Reattach the original files in a new message.");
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
          }
          userMessage = await findGenerationMessage(
            conversationId,
            generationId,
            "user",
            session,
          );
          if (
            userMessage &&
            (userMessage.attachments?.length || attachments?.length ||
              userMessage.content !== content ||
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
                ...(attachments?.length ? {
                  attachments: attachments.map(({ name, size, mimeType }) => ({ name, size, mimeType })),
                } : {}),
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
            const allBranchMessages = await readOnly(inSession(
              MessageModel.find({ conversationId }, "branchId -_id"),
              session,
            ));
            const knownBranches = new Set(allBranchMessages.map(row => row.branchId).filter(Boolean));
            if (knownBranches.has(branchId)) {
              throw httpError(409, "Branch identifier is already in use.");
            }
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
        const recent = await readOnly(inSession(
          MessageModel.find({ conversationId, status: "complete" }, contextFields),
          session,
        ));
        const history = orderTurns(recent.sort((left, right) =>
          new Date(left.createdAt) - new Date(right.createdAt) ||
          String(left._id).localeCompare(String(right._id))
        ).map(publicMessage));
        // An edit forks at its source prompt, before the new branch exists.
        const path = getMessagesForBranch(history, parent ? parent.branchId : effectiveBranchId);
        const end = parent ? path.findIndex(m => m.id === String(parent._id)) : path.length;
        if (end < 0) throw httpError(404, "Parent message not found.");
        const prefix = parent ? path.slice(0, end) : path;
        const answers = new Map();
        if (selectedResponseIds.length) {
          for (const message of prefix) {
            if (message.role === "assistant" && message.versionGroupId) answers.set(message.id, message);
          }
        }
        const selected = {};
        for (const id of selectedResponseIds) {
          const answer = answers.get(id);
          if (!answer || selected[answer.versionGroupId]) {
            throw httpError(400, "Invalid response selection.");
          }
          selected[answer.versionGroupId] = id;
        }
        const selectedHistory = getMessagesWithSelectedVersions(prefix, selected);
        const sortedRecent = selectedHistory.slice(-AI_CONTEXT_MESSAGE_LIMIT);
        const context = sortedRecent.filter(message => message.content).map((message) => ({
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

        const project = await projectContext(userId, conversation, session, content, contextOptions);
        return {
          completed: false,
          ...project,
          contextTruncated: Boolean(project.contextTruncated || selectedHistory.length > sortedRecent.length ||
            context.length > AI_CONTEXT_MESSAGE_LIMIT),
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
                    status === "failed" && !normalizedText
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
              ...(status === "complete" && metadata.generationMetadata && { generationMetadata: metadata.generationMetadata }),
              ...(metadata.memorySources?.length ? { memorySources: metadata.memorySources } : {}),
              ...(metadata.sources?.length ? { sources: metadata.sources } : {}),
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
    async contextAvailability(userId, conversationId) {
      requireObjectId(conversationId);
      const chat = await readOnly(ConversationModel.findOne({ _id: conversationId, userId }, "projectId"));
      if (!chat) throw httpError(404, "Conversation not found.");
      if (!chat.projectId) return { projectId: null, files: [] };
      const project = await ProjectModel.findOne({ userId, _id: chat.projectId },
        { customInstructions: 1, instructionsEnabled: 1, memoryEnabled: 1 });
      if (!project) throw httpError(404, "Conversation not found.");
      const files = await FileModel.find({ userId, projectId: chat.projectId, status: "ready" },
        "sourceKey").limit(20).maxTimeMS(800).lean();
      return {
        projectId: String(chat.projectId),
        options: { ...resolveContextOptions(project), useProjectKnowledge: files.length > 0 },
        files: files.map(file => ({ sourceKey: file.sourceKey, fileId: String(file._id) })),
      };
    },

    async createConversation(userId, { title = "New conversation", projectId = null } = {}) {
      const normalizedTitle = normalizeTitle(title);
      if (projectId !== null) requireObjectId(projectId, "project");
      try {
        const fields = {
          userId,
          title: normalizedTitle,
          titleSource:
            normalizedTitle === "New conversation" ? "default" : "manual",
        };
        if (!projectId) return publicConversation(await ConversationModel.create(fields));
        return await withTransaction(async session => {
          // Serialize new chats with deletion so a folder cannot acquire orphaned chats.
          const project = await ProjectModel.findOneAndUpdate(
            { _id: projectId, userId }, { $inc: { __v: 1 } }, { session, timestamps: false },
          );
          if (!project) throw httpError(404, "Project not found.");
          return publicConversation(await createInSession(ConversationModel, { ...fields, projectId }, session));
        });
      } catch (error) {
        throw handleServiceError(error);
      }
    },

    async searchConversations(userId, options) {
      try {
        return await searchOwnedChats(ConversationModel, MessageModel, userId, options);
      } catch (error) {
        throw handleServiceError(error);
      }
    },

    async getSearchMessage(userId, conversationId, messageId) {
      requireObjectId(conversationId);
      requireMessageId(messageId);
      try {
        if (!await ownsConversation(userId, conversationId))
          throw httpError(404, "Conversation not found.");
        const message = await readOnly(MessageModel.findOne({ _id: messageId, conversationId }, messageFields));
        if (!message) throw httpError(404, "Message not found.");
        return (await withBookmarks(userId, conversationId, [message]))[0];
      } catch (error) {
        throw handleServiceError(error);
      }
    },

    async listConversations(
      userId,
      { search = "", isArchived = false, page = 1, limit = DEFAULT_PAGE_SIZE, sidebar = false, projectId } = {},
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
      if (projectId !== undefined) {
        requireObjectId(projectId, "project");
        filter.projectId = projectId;
      } else if (sidebar && !isArchived) {
        filter.$or = [{ projectId: null }, { isPinned: true }];
      }
      if (search.trim()) {
        filter.title = {
          $regex: escapeRegExp(search.trim()),
          $options: "i",
        };
      }

      try {
        const [conversations, total] = await readPage(ConversationModel, filter, chatFields,
          isArchived ? { archivedAt: -1, _id: -1 } : {
            isPinned: -1, pinnedAt: -1, lastMessageAt: -1, updatedAt: -1, _id: -1,
          }, page, limit);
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
        const conversation = await readOnly(ConversationModel.findOne({ _id: conversationId, userId }, chatFields));
        if (!conversation) {
          throw httpError(404, "Conversation not found.");
        }
        return publicConversation(conversation);
      } catch (error) {
        throw handleServiceError(error);
      }
    },

    async moveProject(userId, conversationId, projectId, previous) {
      requireObjectId(conversationId);
      if (projectId !== null) requireObjectId(projectId, "project");
      if (previous != null) requireObjectId(previous, "project");
      const destination = projectId?.toLowerCase() ?? null;
      try {
        return await withTransaction(async session => {
          const chat = await findOwnedConversation(userId, conversationId, session);
          if (!chat) throw httpError(404, "Conversation not found.");
          const source = chat.projectId ? String(chat.projectId) : null;
          if (source === destination) return publicConversation(chat);
          if (previous !== undefined && source !== previous)
            throw httpError(409, "The conversation has moved. Refresh and try again.");

          // Write both folders in stable order so deletion and moves serialize.
          // Counts are derived from conversations; Mongoose updates folder activity.
          for (const id of [source, destination].filter(Boolean).sort()) {
            const folder = await ProjectModel.findOneAndUpdate(
              { _id: id, userId }, { $inc: { __v: 1 } }, { session },
            );
            if (!folder) throw httpError(404, "Project not found.");
          }
          const moved = await ConversationModel.findOneAndUpdate(
            { _id: conversationId, userId, projectId: source },
            { $set: { projectId: destination } },
            { session, timestamps: false, returnDocument: "after", runValidators: true },
          );
          if (!moved) throw httpError(409, "The conversation has changed.");
          return publicConversation(moved);
        });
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
        const owner = { _id: conversationId, userId };
        const options = { returnDocument: "after", runValidators: true };
        if (Object.hasOwn(updates, "isArchived")) {
          if (updates.isPinned) {
            throw httpError(400, "Restore a conversation before pinning it.");
          }
          const { isArchived, ...other } = updates;
          // Only a state transition writes the date. The same atomic update
          // clears both pin fields, including legacy pins on restored chats.
          const changed = await ConversationModel.findOneAndUpdate(
            { ...owner, ...(isArchived
              ? { $or: [{ isArchived: false }, { isPinned: true }] }
              : { isArchived: true }) },
            { $set: {
              ...updates, archivedAt: isArchived ? new Date() : null,
              isPinned: false, pinnedAt: null,
            } },
            options,
          );
          if (changed) return publicConversation(changed);
          if (!Object.keys(other).length) {
            const existing = await ConversationModel.findOne(owner);
            if (!existing) throw httpError(404, "Conversation not found.");
            return publicConversation(existing);
          }
          delete updates.isArchived;
        }
        if (Object.hasOwn(updates, "isPinned")) {
          // Only the first concurrent transition sets the timestamp. Legacy
          // pins without a date get one on their next explicit pin request.
          const { isPinned, ...other } = updates;
          const transition = isPinned
            ? { isArchived: false, $or: [{ isPinned: false }, { pinnedAt: null }] }
            : { isPinned: true };
          const changed = await ConversationModel.findOneAndUpdate(
            { ...owner, ...transition },
            { $set: { ...updates, pinnedAt: isPinned ? new Date() : null } },
            options,
          );
          if (changed) return publicConversation(changed);
          const existing = await ConversationModel.findOne(owner);
          if (!existing) throw httpError(404, "Conversation not found.");
          if (isPinned && existing.isArchived) {
            throw httpError(409, "Restore this chat before pinning it.");
          }
          if (!Object.keys(other).length) return publicConversation(existing);
          // Keep combined title/settings updates compatible without repinning.
          delete updates.isPinned;
        }
        const conversation = await ConversationModel.findOneAndUpdate(
          owner, { $set: updates }, options,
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

          await deleteMessages(MessageModel, BookmarkModel, conversationId, session);
          await InsightModel.deleteMany({ conversationId, userId }, { session });
          await ShareModel.deleteMany({ conversationId, userId }, { session });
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
        if (!await ownsConversation(userId, conversationId)) {
          throw httpError(404, "Conversation not found.");
        }
        const [messages, total] = await readPage(MessageModel, { conversationId }, messageFields,
          { createdAt: 1, _id: 1 }, page, limit);
        const totalPages = Math.ceil(total / limit);

        return {
          messages: await withBookmarks(userId, conversationId, messages),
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

    completeAiTurn(userId, conversationId, generationId, content, sources, memorySources, generationMetadata) {
      return addTrustedMessage(
        userId,
        conversationId,
        content,
        "assistant",
        { generationId, completeAiTurn: true, sources, memorySources, generationMetadata },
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
