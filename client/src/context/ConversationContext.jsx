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
import { mergeMessages, resolveSearchHit } from "../services/chatSearch.js";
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
  const [projectRevision, setProjectRevision] = useState(0);
  const refreshProjects = useCallback(() => setProjectRevision(value => value + 1), []);
  const mergeProjectChats = useCallback(incoming => {
    setConversations(current => {
      const items = new Map(current.map(item => [item.id, item]));
      for (const chat of incoming) {
        const existing = items.get(chat.id);
        if (existing && new Date(existing.updatedAt) > new Date(chat.updatedAt)) continue;
        items.set(chat.id, mergePersistentConversation(existing, chat));
      }
      return [...items.values()];
    });
  }, []);
  const [searchTarget, setSearchTarget] = useState(null);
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
  const keepComposerEmpty = useRef(false);
  const historyRequest = useRef(null);
  const messageRequests = useRef(new Map());
  const messageLoader = useRef(null);
  const activeConversationIdRef = useRef(activeConversationId);
  const conversationsRef = useRef(conversations);
  const historyOptions = useRef({ search: "", isArchived: false });
  const exportSelections = useRef(new Map());
  const moveTickets = useRef(new Map());
  const [placements, setPlacements] = useState(new Map());
  const [projectActivity, setProjectActivity] = useState({});

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  const cancelReads = useCallback(() => {
    historyRequest.current?.controller.abort();
    historyRequest.current = null;
    for (const controller of messageRequests.current.values()) controller.abort();
    messageRequests.current.clear();
  }, []);
  useEffect(() => cancelReads, [cancelReads]);

  const clearPrivateConversations = useCallback(() => {
    setProjectActivity({});
    moveTickets.current.clear();
    setPlacements(new Map());
    exportSelections.current.clear();
    keepComposerEmpty.current = false;
    setSearchTarget(null);
    cancelReads();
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
  }, [cancelReads]);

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
      reusePending = false,
    } = {}) => {
      if (!isAuthenticated) return null;

      historyOptions.current = { search, isArchived };
      const key = JSON.stringify([search, isArchived, page, append]);
      // Navigation can request the same page as a pending mutation refresh.
      if (reusePending && historyRequest.current?.key === key) return null;
      historyRequest.current?.controller.abort();
      const controller = new AbortController();
      historyRequest.current = { key, controller };
      setHistoryLoading(true);
      setHistoryError("");

      try {
        const result = await conversationApi.list({
          sidebar: true,
          search,
          isArchived,
          page,
          limit: CONVERSATION_PAGE_SIZE,
        }, controller.signal);
        if (controller.signal.aborted) return null;

        // History pages carry summaries only. Keep any loaded messages.
        const incoming = result.conversations;
        setConversations((current) => {
          const byId = new Map(current.map((conversation) => [conversation.id, conversation]));
          incoming.forEach((conversation) => {
            const existing = byId.get(conversation.id);
            if (existing && new Date(existing.updatedAt) > new Date(conversation.updatedAt)) return;
            byId.set(conversation.id, mergePersistentConversation(existing, conversation));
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
          page === 1 && !isArchived && !keepComposerEmpty.current &&
          firstConversation &&
          !activeConversationIdRef.current
        ) {
          activeConversationIdRef.current = firstConversation.id;
          setActiveConversationId(firstConversation.id);
          void messageLoader.current?.(firstConversation.id);
        }
        return result;
      } catch (error) {
        if (!controller.signal.aborted) {
          setHistoryError(
            getApiErrorMessage(
              error,
              "Conversation history could not be loaded.",
            ),
          );
        }
        return null;
      } finally {
        if (!controller.signal.aborted) {
          historyRequest.current = null;
          setHistoryLoading(false);
        }
      }
    },
    [isAuthenticated],
  );

  const moveConversation = useCallback(async function move(id, projectId, undoTicket) {
    const chat = conversationsRef.current.find(item => item.id === id);
    const latest = moveTickets.current.get(id);
    if (undoTicket && latest !== undoTicket) throw new Error("This move is no longer current.");
    if (!isAuthenticated || chat?.source !== "persistent" || latest?.pending) return;
    const from = undoTicket ? undoTicket.to : chat.projectId ?? null;
    if (from === projectId) return;
    const ticket = { from, to: projectId, pending: true };
    moveTickets.current.set(id, ticket);
    setPlacements(current => new Map(current).set(id, ticket));
    try {
      await conversationApi.moveProject(id, projectId, from);
      if (moveTickets.current.get(id) !== ticket) return;
      // Only commit membership. Streaming messages and concurrent local edits stay intact.
      setConversations(items => updateConversation(items, id, item => ({ ...item, projectId })));
      setProjectActivity(current => {
        const next = { ...current };
        for (const folder of [from, projectId]) {
          if (folder) next[folder] = (current[folder] || 0) + 1;
        }
        return next;
      });
      if (!projectId && !chat.isArchived) {
        setHistoryConversationIds(ids => ids.includes(id) ? ids : [...ids, id]);
      }
      void loadConversationHistory({ ...historyOptions.current, page: 1 });
      return undoTicket ? {} : { undo: () => move(id, from, ticket) };
    } catch (error) {
      if (error.response?.status === 409) {
        refreshProjects();
        void loadConversationHistory({ ...historyOptions.current, page: 1 });
      }
      throw error;
    } finally {
      ticket.pending = false;
      setPlacements(current => {
        if (current.get(id) !== ticket) return current;
        const next = new Map(current);
        next.delete(id);
        return next;
      });
    }
  }, [isAuthenticated, loadConversationHistory, refreshProjects]);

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

      const controller = new AbortController();
      messageRequests.current.set(conversationId, controller);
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
        }, controller.signal);
        if (controller.signal.aborted) {
          return result;
        }

        setConversations((current) =>
          updateConversation(current, conversationId, (item) => ({
            ...item,
            messages: append
              ? mergeMessages(item.messages, result.messages)
              : result.messages,
            messagesLoaded: true,
            loadingMessages: false,
            messageError: null,
            messagePagination: result.pagination,
          })),
        );
        return result;
      } catch (error) {
        if (!controller.signal.aborted) {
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
        if (!controller.signal.aborted) {
          messageRequests.current.delete(conversationId);
        }
      }
    },
    [conversations, isAuthenticated],
  );

  useEffect(() => {
    messageLoader.current = loadConversationMessages;
  }, [loadConversationMessages]);

  const detachProject = useCallback(id => {
    setConversations(items => items.map(chat =>
      chat.projectId === id ? { ...chat, projectId: null } : chat));
    refreshProjects();
    void loadConversationHistory({ ...historyOptions.current, page: 1 });
  }, [refreshProjects, loadConversationHistory]);

  const createConversation = useCallback(
    async ({ title = DEFAULT_CONVERSATION_TITLE, signal, projectId } = {}) => {
      if (projectId && !isAuthenticated) throw new Error("Sign in to start a project chat.");
      keepComposerEmpty.current = false;
      if (isAuthenticated) {
        const serverConversation = await conversationApi.create(
          { title, ...(projectId && { projectId }) },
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
          projectId || historyOptions.current.search ||
          historyOptions.current.isArchived
            ? current
            : [conversation.id, ...current.filter((id) => id !== conversation.id)],
        );
        activeConversationIdRef.current = conversation.id;
        setActiveConversationId(conversation.id);
        if (projectId) refreshProjects();
        return conversation;
      }

      const now = new Date();
      const conversation = {
        id: crypto.randomUUID(),
        title,
        titleSource: "default",
        isPinned: false,
        pinnedAt: null,
        isArchived: false,
        archivedAt: null,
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
    [isAuthenticated, refreshProjects],
  );

  const openSearchResult = useCallback(async (id, messageId, signal) => {
    const current = conversationsRef.current.find(chat => chat.id === id);
    const guest = !isAuthenticated || current?.source === "guest";
    const { conversation, page, target, focus } = await resolveSearchHit({
      id, messageId, current, guest, signal,
    });
    signal.throwIfAborted();
    if (!guest) {
      messageRequests.current.get(id)?.abort();
      messageRequests.current.delete(id);
      setConversations(items => {
        const existing = items.find(item => item.id === id);
        const chat = existing || toPersistentConversation(conversation);
        const updated = {
          ...chat, messagesLoaded: true, loadingMessages: false, messageError: null,
          messages: mergeMessages(page?.messages || [], target ? [target] : [], chat.messages),
          messagePagination: page?.pagination || chat.messagePagination,
        };
        return existing ? updateConversation(items, id, () => updated) : [...items, updated];
      });
    }
    activeConversationIdRef.current = id;
    setActiveConversationId(id);
    setSearchTarget(focus);
  }, [isAuthenticated]);

  const selectConversation = useCallback((id) => {
    setSearchTarget(null);
    keepComposerEmpty.current = false;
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
      { signal, selectedReference, branchId, parentMessageId, attachments } = {},
    ) => {
      const text = content.trim();
      if (!text && !attachments?.length) throw new Error("A message or attachment is required.");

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
        ...(attachments?.length ? { attachments } : {}),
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

  const setMessageBookmark = useCallback((conversationId, messageId, bookmark) => {
    setConversations(items => updateConversation(items, conversationId, chat => ({
      ...chat,
      messages: chat.messages.map(message => message.id === messageId ? {
        ...message, bookmarkId: bookmark?.id || null,
        ...(chat.source === "guest" && { temporaryBookmark: bookmark }),
      } : message),
    })));
  }, []);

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
            message.id === messageId ? { ...message, feedback: updatedMessage.feedback } : message,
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
            projectId: item.projectId,
            isArchived: item.isArchived,
            archivedAt: item.archivedAt,
            isPinned: item.isPinned,
            pinnedAt: item.pinnedAt,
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

      if (Object.hasOwn(changes, "isArchived")) {
        const { isArchived } = changes;
        const guest = current.source === "guest";
        if (!guest && !isAuthenticated) throw new Error("Sign in to manage saved conversations.");
        const result = guest
          ? { isArchived, archivedAt: isArchived ? current.archivedAt || new Date() : null,
              isPinned: false, pinnedAt: null, updatedAt: new Date() }
          : await conversationApi.setArchived(conversationId, isArchived);
        setConversations(items => updateConversation(items, conversationId, item => ({
          ...item, ...result,
        })));
        const closedActive = isArchived && activeConversationIdRef.current === conversationId;
        if (closedActive) {
          keepComposerEmpty.current = true;
          activeConversationIdRef.current = null;
          setActiveConversationId(null);
        }
        if (!guest && conversationsRef.current.some(item => item.id === conversationId)) {
          const options = historyOptions.current;
          const leaving = options.isArchived !== isArchived;
          if (leaving) setHistoryConversationIds(ids => ids.filter(id => id !== conversationId));
          // Replace the shifted boundary row without discarding earlier pages.
          const append = leaving && historyPagination.page > 1 && !historyLoading;
          void loadConversationHistory({
            ...options, page: append ? historyPagination.page : 1, append,
          });
        }
        if (current.projectId) refreshProjects();
        return { ...result, closedActive };
      }

      if (Object.hasOwn(changes, "isPinned") && Object.keys(changes).length === 1) {
        if (current.isArchived && changes.isPinned) throw new Error("Restore this chat first.");
        const { isPinned } = changes;
        const guest = current.source === "guest";
        if (!guest && !isAuthenticated) throw new Error("Sign in to manage saved conversations.");
        const options = historyOptions.current;
        const result = guest
          ? { isPinned, pinnedAt: isPinned ? current.pinnedAt || new Date() : null }
          : await conversationApi.setPinned(conversationId, isPinned);
        setConversations(items => updateConversation(items, conversationId, item => ({
          ...item, isPinned: result.isPinned, pinnedAt: result.pinnedAt,
          updatedAt: result.updatedAt ?? item.updatedAt,
        })));
        // Unpinning can move a chat past the loaded range. Refresh its
        // boundary page so the next offset cannot skip the replacement row.
        if (current.projectId) {
          void loadConversationHistory({ ...options, page: 1 });
        } else if (!guest && !isPinned && historyPagination.hasNextPage &&
            options === historyOptions.current) {
          void loadConversationHistory({
            ...historyOptions.current, page: historyPagination.page, append: true,
          });
        }
        return result;
      }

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
    [conversations, isAuthenticated, loadConversationHistory, historyPagination, historyLoading, refreshProjects],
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
        messageRequests.current.get(conversationId)?.abort();
        messageRequests.current.delete(conversationId);
        if (conversation.projectId) refreshProjects();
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
      refreshProjects,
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
        ({ role, content }) => role === "user" && content.trim(),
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
    cancelReads();
    setHistoryLoading(false);
    setSearchTarget(null);
    setProjectActivity({});
    moveTickets.current.clear();
    setPlacements(new Map());
    exportSelections.current.clear();
    keepComposerEmpty.current = false;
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
  }, [cancelReads]);

  const activeMessageLoading = Boolean(activeConversation?.loadingMessages);

  const value = useMemo(
    () => ({
      exportSelections,
      moveConversation, placements, projectActivity,
      projectRevision, refreshProjects, mergeProjectChats, detachProject,
      conversations: placements.size ? conversations.map(chat => placements.has(chat.id)
        ? { ...chat, projectId: placements.get(chat.id).to, moving: true } : chat) : conversations,
      historyConversationIds: placements.size
        ? [...new Set([...historyConversationIds, ...placements.keys()])] : historyConversationIds,
      historyLoading,
      historyError,
      historyPagination,
      activeConversation,
      activeConversationId,
      activeMessageLoading,
      openSearchResult, searchTarget, setSearchTarget,
      createConversation,
      selectConversation,
      addUserMessage,
      addUserMessageLocally,
      appendLocalMessage,
      replaceLocalMessage,
      setMessageBookmark,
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
      moveConversation, placements, projectActivity,
      projectRevision, refreshProjects, mergeProjectChats, detachProject,
      historyConversationIds,
      historyLoading,
      historyError,
      historyPagination,
      activeConversation,
      activeConversationId,
      activeMessageLoading,
      openSearchResult, searchTarget,
      createConversation,
      selectConversation,
      addUserMessage,
      addUserMessageLocally,
      appendLocalMessage,
      replaceLocalMessage,
      setMessageBookmark,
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
