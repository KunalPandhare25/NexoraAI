import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  DEFAULT_CONVERSATION_TITLE,
  getAutomaticConversationTitleFields,
  getConversationTitleSource,
} from "../../../shared/conversationTitle.mjs";
import useAuth from "../hooks/useAuth.js";
import { getApiErrorMessage } from "../services/api.js";
import conversationApi from "../services/conversationApi.js";

const ConversationContext = createContext(null);
const CONVERSATION_PAGE_SIZE = 20;
const MESSAGE_PAGE_SIZE = 50;
const IMPORT_MAX_MESSAGES = 50;
const IMPORT_MAX_BYTES = 8000;

const toPersistentConversation = (
  conversation,
  { messages = [], messagesLoaded = false } = {},
) => ({
  ...conversation,
  titleSource: getConversationTitleSource(conversation),
  source: "persistent",
  messages,
  messagesLoaded,
  loadingMessages: false,
  messageError: null,
  messagePagination: null,
});

const mergePersistentConversation = (existing, incoming) => ({
  ...existing,
  ...incoming,
  source: "persistent",
  messages: incoming.messages ?? existing?.messages ?? [],
  messagesLoaded: incoming.messagesLoaded ?? existing?.messagesLoaded ?? false,
  loadingMessages: existing?.loadingMessages ?? false,
  messageError: existing?.messageError ?? null,
  messagePagination:
    incoming.messagePagination ?? existing?.messagePagination ?? null,
});

const updateConversation = (conversations, conversationId, updater) =>
  conversations.map((conversation) =>
    conversation.id === conversationId ? updater(conversation) : conversation,
  );

export function ConversationProvider({ children }) {
  const { isAuthenticated } = useAuth();
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [historyConversationIds, setHistoryConversationIds] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyPagination, setHistoryPagination] = useState({
    page: 1,
    limit: CONVERSATION_PAGE_SIZE,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPreviousPage: false,
  });
  const historyRequestId = useRef(0);
  const messageRequestId = useRef(0);
  const messageRequests = useRef(new Map());
  const messageLoader = useRef(null);
  const activeConversationIdRef = useRef(activeConversationId);
  const conversationsRef = useRef(conversations);
  const historyOptions = useRef({ search: "", isArchived: false });

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  const clearPrivateConversations = useCallback(() => {
    historyRequestId.current += 1;
    messageRequests.current.clear();
    setHistoryLoading(false);
    setHistoryError("");
    setHistoryConversationIds([]);
    setHistoryPagination({
      page: 1,
      limit: CONVERSATION_PAGE_SIZE,
      total: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false,
    });
    setConversations((current) =>
      current.filter((conversation) => conversation.source === "guest"),
    );
    const selected = conversationsRef.current.find(
      ({ id }) => id === activeConversationIdRef.current,
    );
    if (selected?.source !== "guest") {
      activeConversationIdRef.current = null;
      setActiveConversationId(null);
    }
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => clearPrivateConversations();
    window.addEventListener("nexora:unauthorized", handleUnauthorized);
    return () =>
      window.removeEventListener("nexora:unauthorized", handleUnauthorized);
  }, [clearPrivateConversations]);

  const activeConversation =
    conversations.find(({ id }) => id === activeConversationId) || null;

  const loadConversationHistory = useCallback(
    async ({
      search = "",
      isArchived = false,
      page = 1,
      append = false,
    } = {}) => {
      if (!isAuthenticated) return null;

      historyOptions.current = { search, isArchived };
      const requestId = ++historyRequestId.current;
      setHistoryLoading(true);
      setHistoryError("");

      try {
        const result = await conversationApi.list({
          search,
          isArchived,
          page,
          limit: CONVERSATION_PAGE_SIZE,
        });
        if (requestId !== historyRequestId.current) return result;

        const incoming = result.conversations.map((conversation) =>
          toPersistentConversation(conversation),
        );
        setConversations((current) => {
          const byId = new Map(current.map((conversation) => [conversation.id, conversation]));
          incoming.forEach((conversation) => {
            byId.set(
              conversation.id,
              mergePersistentConversation(
                byId.get(conversation.id),
                conversation,
              ),
            );
          });
          return [...byId.values()];
        });

        setHistoryConversationIds((current) => {
          const incomingIds = incoming.map(({ id }) => id);
          if (!append) return incomingIds;
          return [...new Set([...current, ...incomingIds])];
        });
        setHistoryPagination(result.pagination);

        const firstConversation = incoming[0];
        if (
          page === 1 &&
          firstConversation &&
          !activeConversationIdRef.current
        ) {
          activeConversationIdRef.current = firstConversation.id;
          setActiveConversationId(firstConversation.id);
          void messageLoader.current?.(firstConversation.id);
        }
        return result;
      } catch (error) {
        if (requestId === historyRequestId.current) {
          setHistoryError(
            getApiErrorMessage(
              error,
              "Conversation history could not be loaded.",
            ),
          );
        }
        return null;
      } finally {
        if (requestId === historyRequestId.current) {
          setHistoryLoading(false);
        }
      }
    },
    [isAuthenticated],
  );

  const loadConversationMessages = useCallback(
    async (conversationId, { page = 1, append = false } = {}) => {
      const conversation = conversations.find(
        ({ id }) => id === conversationId,
      );
      if (
        !isAuthenticated ||
        (conversation && conversation.source !== "persistent") ||
        messageRequests.current.has(conversationId)
      ) {
        return null;
      }

      const requestId = ++messageRequestId.current;
      messageRequests.current.set(conversationId, requestId);
      setConversations((current) =>
        updateConversation(current, conversationId, (item) => ({
          ...item,
          loadingMessages: true,
          messageError: null,
        })),
      );

      try {
        const result = await conversationApi.listMessages(conversationId, {
          page,
          limit: MESSAGE_PAGE_SIZE,
        });
        if (messageRequests.current.get(conversationId) !== requestId) {
          return result;
        }

        setConversations((current) =>
          updateConversation(current, conversationId, (item) => ({
            ...item,
            messages: append
              ? [...item.messages, ...result.messages]
              : result.messages,
            messagesLoaded: true,
            loadingMessages: false,
            messageError: null,
            messagePagination: result.pagination,
          })),
        );
        return result;
      } catch (error) {
        if (messageRequests.current.get(conversationId) === requestId) {
          setConversations((current) =>
            updateConversation(current, conversationId, (item) => ({
              ...item,
              loadingMessages: false,
              messageError: getApiErrorMessage(
                error,
                "Messages could not be loaded.",
              ),
            })),
          );
        }
        return null;
      } finally {
        if (messageRequests.current.get(conversationId) === requestId) {
          messageRequests.current.delete(conversationId);
        }
      }
    },
    [conversations, isAuthenticated],
  );

  useEffect(() => {
    messageLoader.current = loadConversationMessages;
  }, [loadConversationMessages]);

  const createConversation = useCallback(
    async ({ title = DEFAULT_CONVERSATION_TITLE, signal } = {}) => {
      if (isAuthenticated) {
        const serverConversation = await conversationApi.create(
          { title },
          { signal },
        );
        const conversation = toPersistentConversation(serverConversation, {
          messages: [],
          messagesLoaded: true,
        });
        setConversations((current) => {
          const filtered = current.filter(({ id }) => id !== conversation.id);
          return [conversation, ...filtered];
        });
        setHistoryConversationIds((current) =>
          historyOptions.current.search ||
          historyOptions.current.isArchived
            ? current
            : [conversation.id, ...current.filter((id) => id !== conversation.id)],
        );
        activeConversationIdRef.current = conversation.id;
        setActiveConversationId(conversation.id);
        return conversation;
      }

      const now = new Date();
      const conversation = {
        id: crypto.randomUUID(),
        title,
        titleSource: "default",
        isPinned: false,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
        lastMessageAt: now,
        source: "guest",
        messages: [],
        messagesLoaded: true,
        loadingMessages: false,
        messageError: null,
        messagePagination: null,
      };
      setConversations((current) => [conversation, ...current]);
      activeConversationIdRef.current = conversation.id;
      setActiveConversationId(conversation.id);
      return conversation;
    },
    [isAuthenticated],
  );

  const selectConversation = useCallback((id) => {
    activeConversationIdRef.current = id;
    setActiveConversationId(id);
    const conversation = conversations.find((item) => item.id === id);
    if (
      conversation?.source === "persistent" &&
      !conversation.messagesLoaded &&
      !conversation.loadingMessages
    ) {
      void loadConversationMessages(id);
    }
  }, [conversations, loadConversationMessages]);

  const addUserMessage = useCallback(
    async (content) => {
      const text = content.trim();
      if (!text) return null;

      let conversation =
        conversations.find(({ id }) => id === activeConversationId) || null;
      if (!conversation) {
        conversation = await createConversation();
      }

      if (conversation.source === "persistent") {
        const result = await conversationApi.createMessage(
          conversation.id,
          text,
        );
        setConversations((current) =>
          updateConversation(current, conversation.id, (item) => {
            const manualTitle =
              getConversationTitleSource(item) === "manual"
                ? { title: item.title, titleSource: "manual" }
                : {};
            return {
              ...item,
              ...result.conversation,
              ...manualTitle,
              source: "persistent",
              messages: [...item.messages, result.message],
              messagesLoaded: true,
            };
          }),
        );
        return result.message;
      }

      const now = new Date();
      const message = {
        id: crypto.randomUUID(),
        role: "user",
        content: text,
        createdAt: now,
      };
      setConversations((current) => {
        const exists = current.some(({ id }) => id === conversation.id);
        if (!exists) {
          const titleFields = getAutomaticConversationTitleFields(conversation, [
            ...(conversation.messages || [])
              .filter(({ role }) => role === "user")
              .map(({ content }) => content),
            text,
          ]);
          return [
            {
              ...conversation,
              ...titleFields,
              messages: [message],
              createdAt: now,
              updatedAt: now,
              lastMessageAt: now,
            },
            ...current,
          ];
        }

        return updateConversation(current, conversation.id, (item) => {
          const titleFields = getAutomaticConversationTitleFields(
            item,
            [
              ...item.messages
                .filter(({ role }) => role === "user")
                .map(({ content }) => content),
              text,
            ],
          );
          return {
            ...item,
            ...titleFields,
            messages: [...item.messages, message],
            updatedAt: now,
            lastMessageAt: now,
          };
        });
      });
      return message;
    },
    [activeConversationId, conversations, createConversation],
  );

  const addUserMessageLocally = useCallback(
    async (
      content,
      messageId,
      conversationId,
      { signal, selectedReference, branchId, parentMessageId } = {},
    ) => {
      const text = content.trim();
      if (!text) throw new Error("Message content is required.");

      const targetId = conversationId || activeConversationIdRef.current;
      let conversation = targetId
        ? conversationsRef.current.find(({ id }) => id === targetId) || null
        : null;
      if (!conversation && targetId) {
        throw new Error("Conversation is no longer available.");
      }
      if (!conversation) {
        conversation = await createConversation({ signal });
      }

      const now = new Date();
      const message = {
        id: messageId || crypto.randomUUID(),
        role: "user",
        content: text,
        ...(selectedReference ? { selectedReference } : {}),
        ...(branchId ? { branchId } : {}),
        ...(parentMessageId ? { parentMessageId } : {}),
        createdAt: now,
      };

      setConversations((current) => {
        const existing = current.find(({ id }) => id === conversation.id);
        if (!existing) {
          const titleFields = getAutomaticConversationTitleFields(conversation, [
            ...(conversation.messages || [])
              .filter(({ role }) => role === "user")
              .map(({ content }) => content),
            text,
          ]);
          return [
            {
              ...conversation,
              ...titleFields,
              messages: [message],
              messagesLoaded: true,
              updatedAt: now,
              lastMessageAt: now,
            },
            ...current,
          ];
        }

        return updateConversation(current, conversation.id, (item) => {
          if (item.messages.some(({ id }) => id === message.id)) return item;
          const titleFields = getAutomaticConversationTitleFields(item, [
            ...item.messages
              .filter(({ role }) => role === "user")
              .map(({ content }) => content),
            text,
          ]);
          return {
            ...item,
            ...titleFields,
            messages: [...item.messages, message],
            messagesLoaded: true,
            updatedAt: now,
            lastMessageAt: now,
          };
        });
      });

      return {
        conversationId: conversation.id,
        message,
        source: conversation.source,
      };
    },
    [createConversation],
  );

  const setMessageFeedback = useCallback(
    async (conversationId, messageId, feedback) => {
      const conversation = conversations.find(
        ({ id }) => id === conversationId,
      );
      const currentMessage = conversation?.messages.find(
        ({ id }) => id === messageId,
      );
      if (!conversation || currentMessage?.role !== "assistant") {
        throw new Error("Assistant response is no longer available.");
      }

      const updatedMessage =
        conversation.source === "persistent"
          ? await conversationApi.updateMessageFeedback(
              conversationId,
              messageId,
              feedback,
            )
          : { ...currentMessage, feedback };
      setConversations((current) =>
        updateConversation(current, conversationId, (item) => ({
          ...item,
          messages: item.messages.map((message) =>
            message.id === messageId ? updatedMessage : message,
          ),
        })),
      );
      return updatedMessage;
    },
    [conversations],
  );

  const appendLocalMessage = useCallback(
    (conversationId, message, conversationDetails = {}) => {
      setConversations((current) =>
        updateConversation(current, conversationId, (item) => {
          const existingIndex = item.messages.findIndex(
            ({ id }) => id === message.id,
          );
          const messages =
            existingIndex < 0
              ? [...item.messages, message]
              : item.messages.map((currentMessage, index) =>
                  index === existingIndex
                    ? { ...currentMessage, ...message }
                    : currentMessage,
                );
          const timestamp = message.createdAt || new Date();
          const manualTitle =
            getConversationTitleSource(item) === "manual"
              ? { title: item.title, titleSource: "manual" }
              : {};
          return {
            ...item,
            ...conversationDetails,
            ...manualTitle,
            source: item.source,
            messages,
            messagesLoaded: true,
            loadingMessages: false,
            updatedAt: conversationDetails.updatedAt || timestamp,
            lastMessageAt: conversationDetails.lastMessageAt || timestamp,
          };
        }),
      );
    },
    [],
  );

  const replaceLocalMessage = useCallback(
    (conversationId, previousMessageId, message) => {
      setConversations((current) =>
        updateConversation(current, conversationId, (item) => {
          const previousIndex = item.messages.findIndex(
            ({ id }) => id === previousMessageId,
          );
          const existingIndex = item.messages.findIndex(
            ({ id }) => id === message.id,
          );
          if (existingIndex >= 0) {
            return {
              ...item,
              messages: item.messages.map((currentMessage, index) =>
                index === existingIndex
                  ? { ...currentMessage, ...message }
                  : currentMessage,
              ),
            };
          }
          if (previousIndex < 0) {
            return { ...item, messages: [...item.messages, message] };
          }
          return {
            ...item,
            messages: item.messages.map((currentMessage, index) =>
              index === previousIndex ? message : currentMessage,
            ),
          };
        }),
      );
    },
    [],
  );

  const updateConversationDetails = useCallback(
    async (conversationId, changes) => {
      const current = conversations.find(({ id }) => id === conversationId);
      if (!current) throw new Error("Conversation not found.");

      if (current.source === "guest") {
        const now = new Date();
        const updated = {
          ...current,
          ...changes,
          ...(Object.hasOwn(changes, "title")
            ? { titleSource: "manual" }
            : {}),
          updatedAt: now,
        };
        setConversations((items) =>
          updateConversation(items, conversationId, () => updated),
        );
        return updated;
      }

      if (!isAuthenticated) {
        throw new Error("Sign in to manage saved conversations.");
      }

      const serverConversation = await conversationApi.update(
        conversationId,
        changes,
      );
      setConversations((items) =>
        updateConversation(items, conversationId, (item) =>
          mergePersistentConversation(item, {
            ...serverConversation,
            messages: item.messages,
            messagesLoaded: item.messagesLoaded,
          }),
        ),
      );
      await loadConversationHistory({
        ...historyOptions.current,
        page: 1,
      });
      return serverConversation;
    },
    [conversations, isAuthenticated, loadConversationHistory],
  );

  const deleteConversation = useCallback(
    async (conversationId) => {
      const conversation = conversations.find(({ id }) => id === conversationId);
      if (!conversation) return;

      if (conversation.source === "persistent") {
        if (!isAuthenticated) {
          throw new Error("Sign in to manage saved conversations.");
        }
        await conversationApi.remove(conversationId);
      }

      setConversations((current) =>
        current.filter(({ id }) => id !== conversationId),
      );
      setHistoryConversationIds((current) =>
        current.filter((id) => id !== conversationId),
      );
      if (activeConversationId === conversationId) {
        setActiveConversationId(null);
      }
      if (conversation.source === "persistent" && isAuthenticated) {
        await loadConversationHistory({
          ...historyOptions.current,
          page: 1,
        });
      }
    },
    [
      activeConversationId,
      conversations,
      isAuthenticated,
      loadConversationHistory,
    ],
  );

  const loadMoreMessages = useCallback(() => {
    if (!activeConversation?.messagePagination?.hasNextPage) return null;
    return loadConversationMessages(activeConversation.id, {
      page: activeConversation.messagePagination.page + 1,
      append: true,
    });
  }, [activeConversation, loadConversationMessages]);

  const importGuestConversation = useCallback(
    async (conversationId) => {
      const guestConversation = conversations.find(
        ({ id }) => id === conversationId,
      );
      if (!guestConversation || guestConversation.source !== "guest") {
        throw new Error("Guest conversation is no longer available.");
      }
      if (!isAuthenticated) {
        throw new Error("Sign in to save a conversation.");
      }

      const messages = guestConversation.messages.filter(
        ({ role }) => role === "user",
      );
      const totalBytes = messages.reduce(
        (total, message) =>
          total + new TextEncoder().encode(message.content).byteLength,
        0,
      );
      if (
        messages.length < 1 ||
        messages.length > IMPORT_MAX_MESSAGES ||
        totalBytes > IMPORT_MAX_BYTES ||
        messages.some(
          (message) =>
            message.role !== "user" ||
            typeof message.content !== "string" ||
            !message.content.trim() ||
            message.content.trim().length > 8000,
        )
      ) {
        throw new Error(
          "This guest conversation cannot be saved because it exceeds the allowed limits.",
        );
      }

      const result = await conversationApi.importGuest({
        guestImportId: guestConversation.id,
        title: guestConversation.title || "New conversation",
        messages: messages.map(({ role, content }) => ({ role, content })),
      });
      const conversation = toPersistentConversation(result.conversation, {
        messages: result.messages,
        messagesLoaded: true,
      });
      setConversations((current) => [
        conversation,
        ...current.filter(({ id }) => id !== conversationId),
      ]);
      setHistoryConversationIds((current) => [
        conversation.id,
        ...current.filter((id) => id !== conversation.id),
      ]);
      activeConversationIdRef.current = conversation.id;
      setActiveConversationId(conversation.id);
      await loadConversationHistory({
        ...historyOptions.current,
        page: 1,
      });
      return result;
    },
    [conversations, isAuthenticated, loadConversationHistory],
  );

  const clearConversations = useCallback(() => {
    activeConversationIdRef.current = null;
    setConversations([]);
    setHistoryConversationIds([]);
    setActiveConversationId(null);
    setHistoryError("");
    setHistoryPagination({
      page: 1,
      limit: CONVERSATION_PAGE_SIZE,
      total: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false,
    });
  }, []);

  const activeMessageLoading = Boolean(activeConversation?.loadingMessages);

  const value = useMemo(
    () => ({
      conversations,
      historyConversationIds,
      historyLoading,
      historyError,
      historyPagination,
      activeConversation,
      activeConversationId,
      activeMessageLoading,
      createConversation,
      selectConversation,
      addUserMessage,
      addUserMessageLocally,
      appendLocalMessage,
      replaceLocalMessage,
      setMessageFeedback,
      updateConversation: updateConversationDetails,
      deleteConversation,
      importGuestConversation,
      loadConversationHistory,
      loadConversationMessages,
      loadMoreMessages,
      clearConversations,
    }),
    [
      conversations,
      historyConversationIds,
      historyLoading,
      historyError,
      historyPagination,
      activeConversation,
      activeConversationId,
      activeMessageLoading,
      createConversation,
      selectConversation,
      addUserMessage,
      addUserMessageLocally,
      appendLocalMessage,
      replaceLocalMessage,
      setMessageFeedback,
      updateConversationDetails,
      deleteConversation,
      importGuestConversation,
      loadConversationHistory,
      loadConversationMessages,
      loadMoreMessages,
      clearConversations,
    ],
  );

  return (
    <ConversationContext.Provider value={value}>
      {children}
    </ConversationContext.Provider>
  );
}

export default ConversationContext;
