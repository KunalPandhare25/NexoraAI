import {
  ArrowUp,
  ArrowDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  LoaderCircle,
  Pencil,
  Quote,
  RotateCw,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  WandSparkles,
  X,
} from "lucide-react";
import {
  Children,
  Suspense,
  isValidElement,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { SELECTED_REFERENCE_MAX_LENGTH } from "../../../shared/chatLimits.mjs";
import AppShell from "../components/layout/AppShell.jsx";
import Button from "../components/common/Button.jsx";
import Modal from "../components/common/Modal.jsx";
import useAuth from "../hooks/useAuth.js";
import useConversations from "../hooks/useConversations.js";
import useToast from "../hooks/useToast.js";
import {
  aiApi,
  buildGuestContext,
  getAiErrorMessage,
} from "../services/aiApi.js";
import {
  getConversationBranchIds,
  getMessagesForBranch,
  getMessagesWithSelectedVersions,
  getResponseVersions,
  orderTurns,
} from "../services/chatState.js";

const CodeBlock = lazy(() => import("../components/chat/CodeBlock.jsx"));
const SELECTION_ACTION_WIDTH = 142;
const SELECTION_ACTION_HEIGHT = 42;

const starterPrompts = [
  "Help me bring order to a busy week",
  "Explore a fresh angle on a project",
  "Turn a rough idea into a clear plan",
];

const DashboardPage = () => {
  const { isAuthenticated, user, getErrorMessage } = useAuth();
  const {
    activeConversation,
    addUserMessageLocally,
    appendLocalMessage,
    importGuestConversation,
    loadConversationMessages,
    loadMoreMessages,
    replaceLocalMessage,
    setMessageFeedback,
  } = useConversations();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [pendingUserMessage, setPendingUserMessage] = useState(null);
  const [failedRequest, setFailedRequest] = useState(null);
  const [composerError, setComposerError] = useState("");
  const [scrollVersion, setScrollVersion] = useState(0);
  const [confirmingImport, setConfirmingImport] = useState(false);
  const [importing, setImporting] = useState(false);
  const [quotedReference, setQuotedReference] = useState(null);
  const [selectionAction, setSelectionAction] = useState(null);
  const [copyStatus, setCopyStatus] = useState(null);
  const [feedbackSavingId, setFeedbackSavingId] = useState(null);
  const [streamingMessage, setStreamingMessage] = useState(null);
  const [editingMessageId, setEditingMessageId] = useState(null);
  const [editingDraft, setEditingDraft] = useState("");
  const [activeBranchId, setActiveBranchId] = useState(null);
  const [selectedVersions, setSelectedVersions] = useState({});
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const composerRef = useRef(null);
  const bottomRef = useRef(null);
  const conversationRef = useRef(null);
  const previousConversationIdRef = useRef(activeConversation?.id || null);
  const copyTimeoutRef = useRef(null);
  const sendingRef = useRef(false);
  const authRef = useRef({ isAuthenticated, userId: user?.id });
  const requestControllerRef = useRef(null);
  const streamingMessageRef = useRef(null);
  const autoScrollRef = useRef(true);
  const mountedRef = useRef(false);
  const { notify } = useToast();
  const storedMessages = activeConversation?.messages || [];
  const branchIds = getConversationBranchIds(storedMessages);
  const messages = getMessagesForBranch(orderTurns(storedMessages), activeBranchId);
  const conversationMessages = getMessagesWithSelectedVersions(
    messages,
    selectedVersions,
  );
  const isTemporaryConversation = activeConversation?.source === "guest";
  const showTemporaryNotice = !isAuthenticated || isTemporaryConversation;
  const pendingForActiveConversation =
    pendingUserMessage &&
    (!pendingUserMessage.persistent ||
      pendingUserMessage.userId === user?.id) &&
    (pendingUserMessage.conversationId
      ? pendingUserMessage.conversationId === activeConversation?.id
      : !activeConversation);
  const displayMessagesWithoutVersions =
    pendingForActiveConversation &&
    !conversationMessages.some(({ id }) => id === pendingUserMessage.id)
      ? [...conversationMessages, pendingUserMessage]
      : conversationMessages;
  const displayMessages = getMessagesWithSelectedVersions(
    streamingMessage &&
      streamingMessage.conversationId === activeConversation?.id &&
      !displayMessagesWithoutVersions.some(
        ({ id }) => id === streamingMessage.id,
      )
      ? [...displayMessagesWithoutVersions, streamingMessage]
      : displayMessagesWithoutVersions,
    selectedVersions,
  );
  const failedRequestForActiveConversation =
    failedRequest &&
    (!failedRequest.persistent || failedRequest.userId === user?.id) &&
    (failedRequest.conversationId
      ? failedRequest.conversationId === activeConversation?.id
      : !activeConversation);
  const updateTextSelection = useCallback(() => {
    const selection = window.getSelection();
    const selectedText = selection?.toString().trim();
    if (
      !selection ||
      selection.isCollapsed ||
      !selectedText ||
      selectedText.length > SELECTED_REFERENCE_MAX_LENGTH ||
      selection.rangeCount === 0
    ) {
      setSelectionAction(null);
      return;
    }

    const range = selection.getRangeAt(0);
    const getElement = (node) =>
      node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    const start = getElement(range.startContainer);
    const end = getElement(range.endContainer);
    const markdown = start?.closest(".chat-message__markdown");
    const article = markdown?.closest(".chat-message");
    if (
      !markdown ||
      markdown !== end?.closest(".chat-message__markdown") ||
      !article?.classList.contains("chat-message--assistant") ||
      article.dataset.status !== "complete" ||
      !article.dataset.messageId
    ) {
      setSelectionAction(null);
      return;
    }

    const bounds = range.getBoundingClientRect();
    const left = Math.max(
      8,
      Math.min(
        window.innerWidth - SELECTION_ACTION_WIDTH - 8,
        bounds.left + bounds.width / 2 - SELECTION_ACTION_WIDTH / 2,
      ),
    );
    const top = Math.max(
      8,
      Math.min(
        window.innerHeight - SELECTION_ACTION_HEIGHT - 8,
        bounds.top >= SELECTION_ACTION_HEIGHT + 12
          ? bounds.top - SELECTION_ACTION_HEIGHT - 6
          : bounds.bottom + 6,
      ),
    );
    setSelectionAction({
      messageId: article.dataset.messageId,
      text: selectedText,
      left,
      top,
    });
  }, []);

  useEffect(() => {
    authRef.current = { isAuthenticated, userId: user?.id };
    const activeRequest = requestControllerRef.current;
    if (
      activeRequest?.persistent &&
      (!isAuthenticated || activeRequest.userId !== user?.id)
    ) {
      activeRequest.controller.abort();
    }
  }, [isAuthenticated, user?.id]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestControllerRef.current?.controller.abort();
    };
  }, []);

  useEffect(() => {
    const conversationElement = conversationRef.current;
    document.addEventListener("selectionchange", updateTextSelection);
    window.addEventListener("resize", updateTextSelection);
    window.addEventListener("scroll", updateTextSelection, true);
    conversationElement?.addEventListener("scroll", updateTextSelection, {
      passive: true,
    });
    return () => {
      document.removeEventListener("selectionchange", updateTextSelection);
      window.removeEventListener("resize", updateTextSelection);
      window.removeEventListener("scroll", updateTextSelection, true);
      conversationElement?.removeEventListener("scroll", updateTextSelection);
    };
  }, [updateTextSelection, activeConversation?.id]);

  useEffect(() => {
    const nextConversationId = activeConversation?.id || null;
    if (
      previousConversationIdRef.current !== null &&
      previousConversationIdRef.current !== nextConversationId
    ) {
      setQuotedReference(null);
      setSelectionAction(null);
      setActiveBranchId(null);
      setSelectedVersions({});
      autoScrollRef.current = true;
      window.getSelection()?.removeAllRanges();
    }
    previousConversationIdRef.current = nextConversationId;
  }, [activeConversation?.id]);

  useEffect(
    () => () => {
      window.clearTimeout(copyTimeoutRef.current);
    },
    [],
  );

  useEffect(() => {
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
    if (autoScrollRef.current) {
      bottomRef.current?.scrollIntoView?.({ behavior, block: "end" });
    }
  }, [activeConversation?.id, activeConversation?.messagesLoaded, scrollVersion]);

  useEffect(() => {
    if (autoScrollRef.current && streamingMessage?.conversationId === activeConversation?.id) {
      bottomRef.current?.scrollIntoView?.({ behavior: "auto", block: "end" });
    }
  }, [streamingMessage?.content, streamingMessage?.conversationId, activeConversation?.id]);

  useEffect(() => {
    const textarea = composerRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
  }, [draft]);

  const executeRequest = async (request) => {
    if (sendingRef.current) return;

    const controller = new AbortController();
    const requestController = {
      controller,
      persistent: request.persistent,
      userId: request.userId,
      stopRequested: false,
    };
    requestControllerRef.current = requestController;
    sendingRef.current = true;
    setSending(true);
    setFailedRequest(null);
    setComposerError("");
    let activeRequest = request;
    let terminalEvent = null;
    let canonicalUserMessageReceived = false;
    const initialStreamMessage = {
      id: request.assistantMessageId || crypto.randomUUID(),
      role: "assistant",
      content: "",
      status: "pending",
      ...(!request.persistent ? { parentMessageId: request.userMessage?.id || request.parentMessageId } : {}),
      ...(request.branchId ? { branchId: request.branchId } : {}),
      ...(request.versionGroupId
        ? { versionGroupId: request.versionGroupId }
        : {}),
      createdAt: new Date(),
      conversationId: request.conversationId,
    };
    streamingMessageRef.current = initialStreamMessage;
    setStreamingMessage(initialStreamMessage);
    if (request.versionGroupId) {
      setSelectedVersions((current) => ({
        ...current,
        [request.versionGroupId]: initialStreamMessage.id,
      }));
    }

    const updateStreamMessage = (changes) => {
      const current = streamingMessageRef.current || initialStreamMessage;
      const updated = { ...current, ...changes };
      streamingMessageRef.current = updated;
      if (mountedRef.current) setStreamingMessage(updated);
      return updated;
    };
    const clearStreamState = () => {
      streamingMessageRef.current = null;
      if (mountedRef.current) setStreamingMessage(null);
    };
    const ensureEditedUserMessage = (canonicalMessageId) => {
      if (
        activeRequest.action !== "edit" ||
        !activeRequest.persistent ||
        canonicalUserMessageReceived ||
        !activeRequest.userMessage
      ) {
        return;
      }
      appendLocalMessage(activeRequest.conversationId, {
        ...activeRequest.userMessage,
        ...(canonicalMessageId ? { id: canonicalMessageId } : {}),
        status: "complete",
      });
    };
    const clearRequestState = () => {
      if (!mountedRef.current) return;
      setPendingUserMessage((current) =>
        current?.id === activeRequest.userMessage?.id ? null : current,
      );
      setFailedRequest((current) =>
        current?.userMessage?.id === activeRequest.userMessage?.id
          ? null
          : current,
      );
    };
    try {
      if (
        !activeRequest.messageAdded &&
        !(activeRequest.persistent && activeRequest.action === "edit")
      ) {
        const result = await addUserMessageLocally(
          activeRequest.content,
          activeRequest.userMessage.id,
          activeRequest.conversationId,
          {
            signal: controller.signal,
            selectedReference: activeRequest.selectedReference,
            branchId: activeRequest.branchId,
            parentMessageId:
              activeRequest.action === "edit"
                ? activeRequest.parentMessageId
                : undefined,
          },
        );
        activeRequest = {
          ...activeRequest,
          conversationId: result.conversationId,
          messageAdded: true,
        };
        setPendingUserMessage(null);
      }

      updateStreamMessage({
        conversationId: activeRequest.conversationId,
        ...(activeRequest.branchId ? { branchId: activeRequest.branchId } : {}),
      });
      setScrollVersion((version) => version + 1);
      const onEvent = (event, data) => {
        if (event === "generation-started") {
          const assistantId =
            data?.assistantMessageId ||
            data?.message?.id ||
            data?.assistantMessage?.id;
          const versionGroupId =
            data?.versionGroupId ||
            data?.message?.versionGroupId ||
            data?.assistantMessage?.versionGroupId;
          const parentMessageId =
            data?.parentMessageId ||
            data?.message?.parentMessageId ||
            data?.assistantMessage?.parentMessageId;
          updateStreamMessage({
            ...(assistantId ? { serverMessageId: assistantId } : {}),
            ...(data?.branchId ? { branchId: data.branchId } : {}),
            ...(versionGroupId
              ? { versionGroupId }
              : {}),
            ...(parentMessageId ? { parentMessageId } : {}),
          });
          if (versionGroupId && assistantId) {
            const streamingId =
              streamingMessageRef.current?.id || initialStreamMessage.id;
            setSelectedVersions((current) => ({
              ...current,
              [versionGroupId]: streamingId,
            }));
          }
          const userMessage = data?.userMessage;
          if (userMessage?.role === "user") {
            canonicalUserMessageReceived = true;
            if (activeRequest.userMessage?.id) {
              replaceLocalMessage(
                activeRequest.conversationId,
                activeRequest.userMessage.id,
                userMessage,
              );
            } else {
              appendLocalMessage(activeRequest.conversationId, userMessage);
            }
            if (userMessage.branchId) {
              setActiveBranchId(userMessage.branchId);
            }
            setPendingUserMessage(null);
          }
        } else if (event === "text-delta") {
          const delta =
            typeof data?.text === "string"
              ? data.text
              : typeof data?.delta === "string"
                ? data.delta
                : "";
          if (delta) {
            const current = streamingMessageRef.current || initialStreamMessage;
            updateStreamMessage({ content: current.content + delta });
          }
        } else if (
          event === "generation-completed" ||
          event === "generation-stopped"
        ) {
          const userMessage = data?.userMessage;
          if (userMessage?.role === "user") {
            canonicalUserMessageReceived = true;
            replaceLocalMessage(
              activeRequest.conversationId,
              activeRequest.userMessage?.id,
              userMessage,
            );
            if (userMessage.branchId) {
              setActiveBranchId(userMessage.branchId);
            }
            setPendingUserMessage(null);
          }
          terminalEvent = { event, data };
        } else if (event === "generation-error") {
          if (typeof data?.partial === "string" && data.partial) {
            updateStreamMessage({ content: data.partial, status: "failed" });
          }
        }
      };

      if (activeRequest.persistent) {
        const prefix = activeRequest.parentMessageId
          ? conversationMessages.slice(0, conversationMessages.findIndex(
              m => m.id === activeRequest.parentMessageId,
            ))
          : conversationMessages;
        activeRequest.selectedResponseIds ??= prefix
          .filter(m => m.role === "assistant" && m.versionGroupId && m.status === "complete")
          .slice(-12)
          .map(m => m.id);
        await aiApi.streamAuthenticatedChat(
            {
              conversationId: activeRequest.conversationId,
              requestId: activeRequest.requestId,
              selectedResponseIds: activeRequest.selectedResponseIds,
              content: activeRequest.content,
              ...(activeRequest.selectedReference &&
              activeRequest.action !== "regenerate"
                ? { selectedReference: activeRequest.selectedReference }
                : {}),
              ...(activeRequest.action && activeRequest.action !== "send"
                ? { action: activeRequest.action }
                : {}),
              ...(activeRequest.parentMessageId
                ? { parentMessageId: activeRequest.parentMessageId }
                : {}),
              ...(activeRequest.action !== "regenerate" && activeRequest.branchId
                ? { branchId: activeRequest.branchId }
                : {}),
            },
            { signal: controller.signal, onEvent },
          );
      } else {
        await aiApi.streamGuestChat(activeRequest.guestMessages, {
            signal: controller.signal,
            onEvent,
          });
      }

      if (!mountedRef.current) return;
      controller.signal.throwIfAborted();
      if (
        activeRequest.persistent &&
        (!authRef.current.isAuthenticated ||
          authRef.current.userId !== activeRequest.userId)
      ) {
        clearStreamState();
        clearRequestState();
        return;
      }

      const terminalData = terminalEvent?.data || {};
      const result =
        terminalData.result ||
        terminalData.data ||
        terminalData;
      const serverMessage =
        result?.message ||
        result?.assistantMessage ||
        terminalData?.message ||
        null;
      const completedUserMessage =
        result?.userMessage || terminalData?.userMessage;
      if (completedUserMessage?.role === "user") {
        canonicalUserMessageReceived = true;
        replaceLocalMessage(
          activeRequest.conversationId,
          activeRequest.userMessage?.id,
          completedUserMessage,
        );
        if (completedUserMessage.branchId) {
          setActiveBranchId(completedUserMessage.branchId);
        }
      }
      const currentStreamMessage =
        streamingMessageRef.current || initialStreamMessage;
      const assistantMessage = {
        ...currentStreamMessage,
        ...(serverMessage || {}),
        id:
          serverMessage?.id ||
          result?.messageId ||
          currentStreamMessage.serverMessageId ||
          currentStreamMessage.id,
        role: "assistant",
        content:
          serverMessage?.content ||
          result?.reply ||
          result?.content ||
          result?.text ||
          currentStreamMessage.content,
        status:
          terminalEvent?.event === "generation-stopped"
            ? "stopped"
            : serverMessage?.status || "complete",
        versionGroupId:
          serverMessage?.versionGroupId ||
          activeRequest.versionGroupId ||
          currentStreamMessage.id,
        version:
          serverMessage?.version ||
          activeRequest.nextVersion ||
          1,
        createdAt: serverMessage?.createdAt || currentStreamMessage.createdAt,
      };
      ensureEditedUserMessage(assistantMessage.parentMessageId);
      if (
        typeof assistantMessage.content !== "string" ||
        !assistantMessage.content.trim()
      ) {
        throw Object.assign(new Error("Empty AI response."), {
          code: "AI_EMPTY_RESPONSE",
        });
      }

      appendLocalMessage(
        activeRequest.conversationId,
        assistantMessage,
        activeRequest.persistent ? result.conversation : undefined,
      );
      if (assistantMessage.versionGroupId) {
        setSelectedVersions((current) => ({
          ...current,
          [assistantMessage.versionGroupId]: assistantMessage.id,
        }));
      }
      setPendingUserMessage(null);
      setFailedRequest(null);
      clearStreamState();
      setQuotedReference((current) =>
        current?.messageId === activeRequest.selectedReference?.messageId &&
        current?.text === activeRequest.selectedReference?.text
          ? null
          : current,
      );
      setScrollVersion((version) => version + 1);
    } catch (error) {
      const requestCancelled =
        controller.signal.aborted || error?.code === "ERR_CANCELED";
      if (requestCancelled) {
        if (requestController.stopRequested && mountedRef.current) {
          const partialMessage = streamingMessageRef.current;
          if (partialMessage?.parentMessageId) ensureEditedUserMessage(partialMessage.parentMessageId);
          if (partialMessage?.content?.trim()) {
            appendLocalMessage(activeRequest.conversationId, {
              ...partialMessage,
              id: partialMessage.serverMessageId || partialMessage.id,
              status: "stopped",
              versionGroupId:
                partialMessage.versionGroupId ||
                activeRequest.versionGroupId ||
                partialMessage.id,
              version:
                partialMessage.version || activeRequest.nextVersion || 1,
            });
          }
          clearStreamState();
          setPendingUserMessage(null);
        } else {
          clearStreamState();
        }
        clearRequestState();
        return;
      }
      if (!mountedRef.current) return;
      if (
        activeRequest.persistent &&
        (!authRef.current.isAuthenticated ||
          authRef.current.userId !== activeRequest.userId)
      ) {
        clearStreamState();
        clearRequestState();
        return;
      }
      setPendingUserMessage(
        activeRequest.messageAdded
          ? null
          : {
              ...activeRequest.userMessage,
              conversationId: activeRequest.conversationId,
              persistent: activeRequest.persistent,
            },
      );
      const partialMessage = streamingMessageRef.current;
      ensureEditedUserMessage(partialMessage?.parentMessageId);
      const hasPartialResponse = Boolean(partialMessage?.content?.trim());
      if (hasPartialResponse) {
        appendLocalMessage(activeRequest.conversationId, {
          ...partialMessage,
          id: partialMessage.serverMessageId || partialMessage.id,
          status: "failed",
          versionGroupId:
            partialMessage.versionGroupId ||
            activeRequest.versionGroupId ||
            partialMessage.id,
          version: partialMessage.version || activeRequest.nextVersion || 1,
        });
      }
      clearStreamState();
      setFailedRequest(
        hasPartialResponse
          ? null
          : {
              ...activeRequest,
              errorMessage: getAiErrorMessage(error),
            },
      );
      setScrollVersion((version) => version + 1);
    } finally {
      if (requestControllerRef.current === requestController) {
        requestControllerRef.current = null;
      }
      sendingRef.current = false;
      if (mountedRef.current) {
        setSending(false);
      }
    }
  };

  const stopGeneration = () => {
    const request = requestControllerRef.current;
    if (!request) return;
    request.stopRequested = true;
    request.controller.abort();
  };

  const sendMessage = (event) => {
    event.preventDefault();
    if (!draft.trim() || sendingRef.current) return;

    const content = draft.trim();
    const persistent =
      isAuthenticated && activeConversation?.source !== "guest";
    const guestMessages = persistent
      ? null
      : buildGuestContext(conversationMessages, content, quotedReference);
    if (!persistent && !guestMessages) {
      setComposerError(
        "This message is too large to send with the current guest context.",
      );
      return;
    }

    const userMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content,
      ...(quotedReference ? { selectedReference: quotedReference } : {}),
      ...(activeBranchId ? { branchId: activeBranchId } : {}),
      createdAt: new Date(),
    };
    const request = {
      conversationId: activeConversation?.id || null,
      content,
      selectedReference: quotedReference,
      guestMessages,
      action: "send",
      ...(!persistent ? { versionGroupId: userMessage.id } : {}),
      branchId: activeBranchId,
      messageAdded: false,
      persistent,
      requestId: persistent ? crypto.randomUUID() : null,
      userId: persistent ? user?.id : null,
      userMessage,
    };

    setPendingUserMessage({
      ...userMessage,
      conversationId: request.conversationId,
      persistent,
      userId: request.userId,
    });
    setDraft("");
    setFailedRequest(null);
    setComposerError("");
    setScrollVersion((version) => version + 1);
    void executeRequest(request);
  };

  const saveGuestConversation = async () => {
    if (!activeConversation) return;
    setImporting(true);
    try {
      const result = await importGuestConversation(activeConversation.id);
      notify({
        title: result.alreadyImported
          ? "Conversation already saved"
          : "Conversation saved",
        message: result.alreadyImported
          ? "This guest conversation is already in your account."
          : "Your user messages were added to your saved conversations.",
        tone: "success",
      });
      setConfirmingImport(false);
    } catch (error) {
      notify({
        title: "Conversation could not be saved",
        message: getErrorMessage(error, "Please try again."),
        tone: "error",
      });
    } finally {
      setImporting(false);
    }
  };

  const choosePrompt = (prompt) => {
    setDraft(prompt);
    composerRef.current?.focus();
  };

  const askAboutSelection = () => {
    if (!selectionAction) return;
    setQuotedReference({
      messageId: selectionAction.messageId,
      text: selectionAction.text,
    });
    setSelectionAction(null);
    window.getSelection()?.removeAllRanges();
    composerRef.current?.focus();
  };

  const copyResponse = async (message) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(message.content);
      setCopyStatus({ messageId: message.id, status: "copied" });
    } catch {
      setCopyStatus({ messageId: message.id, status: "failed" });
      notify({
        title: "Response could not be copied",
        message: "Clipboard access is unavailable. You can still select the response text.",
        tone: "error",
      });
    }
    window.clearTimeout(copyTimeoutRef.current);
    copyTimeoutRef.current = window.setTimeout(() => setCopyStatus(null), 1800);
  };

  const toggleMessageFeedback = async (message, value) => {
    if (!activeConversation) return;
    setFeedbackSavingId(message.id);
    try {
      await setMessageFeedback(
        activeConversation.id,
        message.id,
        message.feedback === value ? null : value,
      );
    } catch {
      notify({
        title: "Feedback could not be saved",
        message: "Please try again.",
        tone: "error",
      });
    } finally {
      setFeedbackSavingId(null);
    }
  };

  const regenerateResponse = (message) => {
    if (sendingRef.current) return;
    const messageIndex = messages.findIndex(({ id }) => id === message.id);
    const prompt =
      messages.find(({ id }) => id === message.parentMessageId) ||
      messages
        .slice(0, messageIndex)
        .reverse()
        .find(({ role }) => role === "user");
    if (!prompt) {
      notify({
        title: "Response could not be regenerated",
        message: "The original prompt is no longer available.",
        tone: "error",
      });
      return;
    }

    const persistent =
      isAuthenticated && activeConversation?.source !== "guest";
    const promptIndex = conversationMessages.findIndex(({ id }) => id === prompt.id);
    const guestMessages = persistent
      ? null
      : buildGuestContext(
          conversationMessages.slice(0, promptIndex),
          prompt.content,
          prompt.selectedReference,
        );
    if (!persistent && !guestMessages) {
      setComposerError("This response cannot be regenerated with the current guest context.");
      return;
    }

    const versions = getResponseVersions(message, messages);
    if (!persistent && versions.length >= 5) {
      setComposerError("This response has reached its version limit.");
      return;
    }
    const versionGroupId = message.versionGroupId || message.id;
    void executeRequest({
      conversationId: activeConversation?.id,
      content: prompt.content,
      selectedReference: prompt.selectedReference,
      guestMessages,
      action: "regenerate",
      parentMessageId: prompt.id,
      branchId: prompt.branchId,
      versionGroupId,
      nextVersion: versions.length + 1,
      messageAdded: true,
      persistent,
      requestId: persistent ? crypto.randomUUID() : null,
      userId: persistent ? user?.id : null,
      userMessage: prompt,
    });
  };

  const beginEditingMessage = (message) => {
    setEditingMessageId(message.id);
    setEditingDraft(message.content);
  };

  const cancelEditingMessage = () => {
    setEditingMessageId(null);
    setEditingDraft("");
  };

  const saveEditedMessage = (message) => {
    const content = editingDraft.trim();
    if (!content || sendingRef.current) return;
    if (content.length > 4000) {
      setComposerError("Messages can contain up to 4,000 characters.");
      return;
    }

    const persistent =
      isAuthenticated && activeConversation?.source !== "guest";
    if (!persistent && branchIds.length >= 20) {
      setComposerError("This conversation has reached its branch limit.");
      return;
    }
    const branchId = crypto.randomUUID();
    const messageIndex = conversationMessages.findIndex(({ id }) => id === message.id);
    const guestMessages = persistent
      ? null
      : buildGuestContext(
          conversationMessages.slice(0, messageIndex),
          content,
          message.selectedReference,
        );
    if (!persistent && !guestMessages) {
      setComposerError("This edit is too large to send with the current guest context.");
      return;
    }

    const userMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content,
      ...(message.selectedReference
        ? { selectedReference: message.selectedReference }
        : {}),
      branchId,
      parentMessageId: message.id,
      createdAt: new Date(),
    };
    const request = {
      conversationId: activeConversation?.id,
      content,
      selectedReference: message.selectedReference,
      guestMessages,
      action: "edit",
      ...(!persistent ? { versionGroupId: userMessage.id } : {}),
      parentMessageId: message.id,
      branchId,
      messageAdded: persistent,
      persistent,
      requestId: persistent ? crypto.randomUUID() : null,
      userId: persistent ? user?.id : null,
      userMessage,
    };

    setActiveBranchId(branchId);
    setPendingUserMessage({
      ...userMessage,
      conversationId: request.conversationId,
      persistent,
      userId: request.userId,
    });
    setEditingMessageId(null);
    setEditingDraft("");
    setComposerError("");
    void executeRequest(request);
  };

  const copyMessage = async (message) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(message.content);
      setCopyStatus({ messageId: message.id, status: "copied" });
    } catch {
      notify({
        title: "Message could not be copied",
        message: "Clipboard access is unavailable. You can still select the message text.",
        tone: "error",
      });
    }
    window.clearTimeout(copyTimeoutRef.current);
    copyTimeoutRef.current = window.setTimeout(() => setCopyStatus(null), 1800);
  };

  const handleConversationScroll = (event) => {
    const element = event.currentTarget;
    const nearBottom =
      element.scrollHeight - element.clientHeight - element.scrollTop <= 72;
    autoScrollRef.current = nearBottom;
    setShowScrollToBottom(!nearBottom);
  };

  const scrollToLatest = () => {
    autoScrollRef.current = true;
    setShowScrollToBottom(false);
    bottomRef.current?.scrollIntoView?.({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: "end",
    });
  };

  const handleComposerKeyDown = (event) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  return (
    <AppShell className="app-shell--chat">
      <main className="app-content chat-content" id="workspace">
        <div className="chat-workspace">
          <section
            aria-label="Conversation"
            className="chat-conversation"
            onScroll={handleConversationScroll}
            ref={conversationRef}
            tabIndex={0}
          >
            {activeConversation?.loadingMessages && !displayMessages.length ? (
              <p className="chat-loading-messages">
                <LoaderCircle
                  aria-hidden="true"
                  className="spin"
                  size={15}
                />
                Loading saved messages…
              </p>
            ) : displayMessages.length ? (
              <div aria-live="polite" className="chat-message-list">
                {branchIds.length ? (
                  <label className="chat-branch-selector">
                    <span>Conversation branch</span>
                    <select
                      onChange={(event) =>
                        setActiveBranchId(event.target.value || null)
                      }
                      value={activeBranchId || ""}
                    >
                      <option value="">Original conversation</option>
                      {branchIds.map((branchId, index) => (
                        <option key={branchId} value={branchId}>
                          Edited branch {index + 1}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {activeConversation?.messageError ? (
                  <div className="chat-inline-error" role="alert">
                    <p>{activeConversation.messageError}</p>
                    <button
                      onClick={() =>
                        void loadConversationMessages(activeConversation.id)
                      }
                      type="button"
                    >
                      Retry loading messages
                    </button>
                  </div>
                ) : null}
                {activeConversation?.loadingMessages ? (
                  <p className="chat-loading-messages">
                    <LoaderCircle
                      aria-hidden="true"
                      className="spin"
                      size={15}
                    />
                    Loading saved messages…
                  </p>
                ) : null}
                {displayMessages.map((message) => {
                  const generating =
                    message.role === "assistant" &&
                    message.id === streamingMessage?.id &&
                    message.status === "pending";
                  const versions =
                    message.role === "assistant"
                      ? getResponseVersions(message, messages)
                      : [];
                  const versionIndex = versions.findIndex(
                    ({ id }) => id === message.id,
                  );
                  const isEditing =
                    message.role === "user" &&
                    editingMessageId === message.id;

                  return (
                    <article
                      className={`chat-message chat-message--${message.role}`}
                      data-message-id={message.id}
                      data-status={message.status || "complete"}
                      key={message.id}
                    >
                      <div className="chat-message__body">
                        {message.role === "assistant" ? (
                          <>
                            {message.content ? (
                              <div className="chat-message__markdown">
                                <ReactMarkdown
                                  components={{
                                    pre: ({ children }) => {
                                      const codeNode = Children.toArray(
                                        children,
                                      ).find(
                                        (child) =>
                                          isValidElement(child) &&
                                          child.type === "code",
                                      );
                                      if (!codeNode) return <pre>{children}</pre>;
                                      const code = String(
                                        codeNode.props.children ?? "",
                                      ).replace(/\n$/, "");
                                      const language =
                                        /language-([\w+#.-]+)/i.exec(
                                          codeNode.props.className || "",
                                        )?.[1] || "";
                                      return (
                                        <Suspense
                                          fallback={
                                            <pre className="chat-code-block__fallback">
                                              <code>{code}</code>
                                            </pre>
                                          }
                                        >
                                          <CodeBlock
                                            code={code}
                                            language={language}
                                          />
                                        </Suspense>
                                      );
                                    },
                                  }}
                                  remarkPlugins={[remarkGfm]}
                                >
                                  {message.content}
                                </ReactMarkdown>
                              </div>
                            ) : null}
                            {generating ? (
                              <div
                                aria-live="polite"
                                className="chat-generating"
                                role="status"
                              >
                                <LoaderCircle
                                  aria-hidden="true"
                                  className="spin"
                                  size={15}
                                />
                                <span>
                                  {message.content
                                    ? "Nexora AI is still generating…"
                                    : "Nexora AI is generating a response…"}
                                </span>
                              </div>
                            ) : null}
                            {message.content &&
                            message.status !== "pending" &&
                            message.status !== "failed" ? (
                              <div
                                aria-label="Response actions"
                                className="chat-response-actions"
                                role="group"
                              >
                                <button
                                  aria-label="Copy response"
                                  onClick={() => void copyResponse(message)}
                                  title="Copy response"
                                  type="button"
                                >
                                  {copyStatus?.messageId === message.id &&
                                  copyStatus.status === "copied" ? (
                                    <Check aria-hidden="true" size={14} />
                                  ) : (
                                    <Copy aria-hidden="true" size={14} />
                                  )}
                                  <span>
                                    {copyStatus?.messageId === message.id &&
                                    copyStatus.status === "copied"
                                      ? "Copied"
                                      : "Copy"}
                                  </span>
                                </button>
                                <button
                                  aria-label="Regenerate response"
                                  disabled={sending}
                                  onClick={() => regenerateResponse(message)}
                                  title="Regenerate response"
                                  type="button"
                                >
                                  <RotateCw aria-hidden="true" size={14} />
                                </button>
                                {message.status === "complete" ? (
                                  <>
                                    <button
                                      aria-label="Mark response helpful"
                                      aria-pressed={message.feedback === "up"}
                                      disabled={feedbackSavingId === message.id}
                                      onClick={() =>
                                        void toggleMessageFeedback(message, "up")
                                      }
                                      title="Helpful"
                                      type="button"
                                    >
                                      <ThumbsUp aria-hidden="true" size={14} />
                                    </button>
                                    <button
                                      aria-label="Mark response not helpful"
                                      aria-pressed={message.feedback === "down"}
                                      disabled={feedbackSavingId === message.id}
                                      onClick={() =>
                                        void toggleMessageFeedback(message, "down")
                                      }
                                      title="Not helpful"
                                      type="button"
                                    >
                                      <ThumbsDown aria-hidden="true" size={14} />
                                    </button>
                                  </>
                                ) : null}
                                {versions.length > 1 ? (
                                  <div
                                    aria-label="Response versions"
                                    className="chat-version-controls"
                                  >
                                    <button
                                      aria-label="Previous response version"
                                      disabled={sending || versionIndex <= 0}
                                      onClick={() =>
                                        setSelectedVersions((current) => ({
                                          ...current,
                                          [message.versionGroupId]:
                                            versions[versionIndex - 1].id,
                                        }))
                                      }
                                      title="Previous version"
                                      type="button"
                                    >
                                      <ChevronLeft aria-hidden="true" size={14} />
                                    </button>
                                    <span>
                                      {versionIndex + 1} of {versions.length}
                                    </span>
                                    <button
                                      aria-label="Next response version"
                                      disabled={
                                        sending || versionIndex >= versions.length - 1
                                      }
                                      onClick={() =>
                                        setSelectedVersions((current) => ({
                                          ...current,
                                          [message.versionGroupId]:
                                            versions[versionIndex + 1].id,
                                        }))
                                      }
                                      title="Next version"
                                      type="button"
                                    >
                                      <ChevronRight aria-hidden="true" size={14} />
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                            ) : message.status === "failed" ? (
                              <div className="chat-inline-error" role="status">
                                <span>This response was interrupted.</span>
                                <button
                                  disabled={sending}
                                  onClick={() => regenerateResponse(message)}
                                  type="button"
                                >
                                  <RotateCw aria-hidden="true" size={13} />
                                  Retry
                                </button>
                              </div>
                            ) : null}
                          </>
                        ) : (
                          <>
                            {message.selectedReference ? (
                              <blockquote className="chat-message__reference">
                                <Quote aria-hidden="true" size={13} />
                                <span>{message.selectedReference.text}</span>
                              </blockquote>
                            ) : null}
                            {isEditing ? (
                              <div className="chat-message-edit">
                                <textarea
                                  aria-label="Edit your message"
                                  maxLength={4000}
                                  onChange={(event) =>
                                    setEditingDraft(event.target.value)
                                  }
                                  value={editingDraft}
                                />
                                <div className="chat-message-edit__actions">
                                  <button
                                    disabled={!editingDraft.trim() || sending}
                                    onClick={() => saveEditedMessage(message)}
                                    type="button"
                                  >
                                    <Check aria-hidden="true" size={14} />
                                    Save
                                  </button>
                                  <button
                                    disabled={sending}
                                    onClick={cancelEditingMessage}
                                    type="button"
                                  >
                                    <X aria-hidden="true" size={14} />
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <p className="chat-message__plain">
                                  {message.content}
                                </p>
                                <div
                                  aria-label="Message actions"
                                  className="chat-response-actions chat-user-actions"
                                  role="group"
                                >
                                  <button
                                    aria-label="Copy message"
                                    onClick={() => void copyMessage(message)}
                                    title="Copy message"
                                    type="button"
                                  >
                                    <Copy aria-hidden="true" size={14} />
                                  </button>
                                  <button
                                    aria-label="Edit message"
                                    disabled={sending}
                                    onClick={() => beginEditingMessage(message)}
                                    title="Edit message"
                                    type="button"
                                  >
                                    <Pencil aria-hidden="true" size={14} />
                                  </button>
                                </div>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
                {activeConversation?.messagePagination?.hasNextPage ? (
                  <button
                    className="chat-load-more"
                    onClick={() => void loadMoreMessages()}
                    type="button"
                  >
                    Load more messages
                  </button>
                ) : null}
                {failedRequestForActiveConversation ? (
                  <div className="chat-inline-error" role="alert">
                    <p>{failedRequestForActiveConversation.errorMessage}</p>
                    <button
                      disabled={sending}
                      onClick={() =>
                        void executeRequest(failedRequestForActiveConversation)
                      }
                      type="button"
                    >
                      <RotateCw aria-hidden="true" size={13} />
                      Retry
                    </button>
                  </div>
                ) : null}
                <div ref={bottomRef} />
              </div>
            ) : (
              <div className="chat-welcome">
                <h1>What would you like to explore?</h1>
                <p>Ask a question, explore an idea, or start a plan.</p>
                <div aria-label="Suggested prompts" className="starter-prompts">
                  {starterPrompts.map((prompt) => (
                    <button
                      className="starter-prompt"
                      key={prompt}
                      onClick={() => choosePrompt(prompt)}
                      type="button"
                    >
                      <WandSparkles aria-hidden="true" size={15} />
                      <span>{prompt}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {showScrollToBottom ? (
              <button
                aria-label="Scroll to latest message"
                className="chat-scroll-bottom"
                onClick={scrollToLatest}
                title="Scroll to bottom"
                type="button"
              >
                <ArrowDown aria-hidden="true" size={16} />
              </button>
            ) : null}
          </section>

          <div className="chat-compose-area">
            {showTemporaryNotice ? (
              <div className="chat-temporary-note" role="note">
                <span>
                  {isTemporaryConversation
                    ? "This temporary chat isn’t saved."
                    : "Temporary chats aren’t saved."}
                </span>
                {isAuthenticated &&
                isTemporaryConversation &&
                messages.length > 0 ? (
                  <Button
                    className="chat-temporary-note__save"
                    onClick={() => setConfirmingImport(true)}
                    size="small"
                    type="button"
                    variant="secondary"
                  >
                    Save to account
                  </Button>
                ) : null}
              </div>
            ) : null}
            {composerError ? (
              <p className="chat-compose-error" role="alert">
                {composerError}
              </p>
            ) : null}
            {quotedReference ? (
              <div className="chat-reference-preview">
                <Quote aria-hidden="true" size={14} />
                <div>
                  <span>Selected response</span>
                  <p>{quotedReference.text}</p>
                </div>
                <button
                  aria-label="Remove selected text"
                  onClick={() => setQuotedReference(null)}
                  type="button"
                >
                  <X aria-hidden="true" size={15} />
                </button>
              </div>
            ) : null}
            <form className="chat-composer" onSubmit={sendMessage}>
              <label className="visually-hidden" htmlFor="chat-message">
                Message Nexora AI
              </label>
              <textarea
                id="chat-message"
                onChange={(event) => {
                  setDraft(event.target.value);
                  setComposerError("");
                }}
                onKeyDown={handleComposerKeyDown}
                maxLength={4000}
                placeholder="Share what’s on your mind..."
                ref={composerRef}
                rows={1}
                value={draft}
              />
              <button
                aria-label={sending ? "Stop generating response" : "Send message"}
                className="chat-composer__send"
                disabled={!sending && !draft.trim()}
                onClick={sending ? stopGeneration : undefined}
                type={sending ? "button" : "submit"}
              >
                {sending ? (
                  <Square aria-hidden="true" fill="currentColor" size={14} />
                ) : (
                  <ArrowUp aria-hidden="true" size={18} />
                )}
              </button>
            </form>
            <div className="chat-composer__hint">
              <span>Enter to send</span>
              <span className="composer-hint__dot" />
              <span>Shift + Enter for a new line</span>
            </div>
          </div>
        </div>
        {selectionAction ? (
          <button
            className="chat-selection-action"
            onClick={askAboutSelection}
            onMouseDown={(event) => event.preventDefault()}
            style={{
              left: `${selectionAction.left}px`,
              top: `${selectionAction.top}px`,
            }}
            type="button"
          >
            <Sparkles aria-hidden="true" size={14} />
            Ask Nexora
          </button>
        ) : null}
      </main>
      <Modal
        description="Only your user messages will be copied to your account. This will permanently save the conversation history; no assistant or system messages can be imported."
        onClose={() => setConfirmingImport(false)}
        open={confirmingImport}
        title="Save this guest conversation?"
      >
        <div className="modal__actions">
          <Button
            disabled={importing}
            onClick={() => setConfirmingImport(false)}
            variant="secondary"
          >
            Keep as guest
          </Button>
          <Button
            loading={importing}
            onClick={saveGuestConversation}
            type="button"
          >
            <Check aria-hidden="true" size={15} />
            Save messages
          </Button>
        </div>
      </Modal>
    </AppShell>
  );
};

export default DashboardPage;
