import api, {
  API_REQUEST_TIMEOUT_MS,
  postEventStream,
} from "./api.js";
import { readServerSentEvents } from "./eventStream.js";
import { SELECTED_REFERENCE_MAX_LENGTH } from "../../../shared/chatLimits.mjs";

export const AI_REQUEST_TIMEOUT_MS = API_REQUEST_TIMEOUT_MS;
export const AI_STREAM_TIMEOUT_MS = Math.max(API_REQUEST_TIMEOUT_MS, 70_000);
const MAX_GUEST_MESSAGES = 10;
const MAX_GUEST_CONTEXT_BYTES = 8000;
const MESSAGE_ID_PATTERN =
  /^(?:[\da-f]{24}|[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12})$/i;

const normalizeSelectedReference = (reference) => {
  if (
    !reference ||
    typeof reference.messageId !== "string" ||
    !MESSAGE_ID_PATTERN.test(reference.messageId) ||
    typeof reference.text !== "string" ||
    !reference.text.trim() ||
    reference.text.trim().length > SELECTED_REFERENCE_MAX_LENGTH
  ) {
    return null;
  }
  return { messageId: reference.messageId, text: reference.text.trim() };
};

const getContextBytes = (messages) =>
  messages.reduce(
    (total, message) =>
      total +
      new TextEncoder().encode(message.content.trim()).byteLength +
      (message.selectedReference
        ? new TextEncoder().encode(message.selectedReference.text).byteLength
        : 0),
    0,
  );

const consumeEventStream = async (path, payload, { signal, onEvent, files } = {}) => {
  if (files?.length) {
    const form = new FormData();
    form.append("payload", JSON.stringify(payload));
    for (const file of files) form.append("files", file);
    payload = form;
  }
  const stream = await postEventStream(path, payload, {
    signal,
    timeout: AI_STREAM_TIMEOUT_MS,
  });
  let terminalEvent = false;

  try {
    for await (const event of readServerSentEvents(stream.body)) {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch {
        throw Object.assign(new Error("Nexora AI returned an invalid response."), {
          code: "AI_INVALID_STREAM",
        });
      }

      onEvent?.(event.event, data);
      if (
        event.event === "generation-completed" ||
        event.event === "generation-stopped"
      ) {
        terminalEvent = true;
      } else if (event.event === "generation-error") {
        const message =
          data?.error?.message ||
          data?.message ||
          "Nexora AI could not complete that request.";
        throw Object.assign(new Error(message), {
          code: data?.error?.code || data?.code || "AI_STREAM_ERROR",
          streamError: true,
          response: {
            status: data?.error?.status || data?.status || 502,
            data: { message },
          },
        });
      }
    }

    if (!terminalEvent && !signal?.aborted) {
      throw new Error("The AI response was interrupted. Please retry.");
    }
  } catch (error) {
    if (stream.timedOut()) {
      throw Object.assign(new Error("The AI request timed out."), {
        code: "ETIMEDOUT",
      });
    }
    throw error;
  } finally {
    stream.cleanup();
  }
};

export const buildGuestContext = (history, content, selectedReference, files = []) => {
  if (!content.trim() && !files.length) return null;
  const currentReference = selectedReference
    ? normalizeSelectedReference(selectedReference)
    : null;
  if (selectedReference && !currentReference) return null;

  const messages = [
    ...history
      .filter(
        (message) =>
          ["user", "assistant"].includes(message.role) &&
          typeof message.content === "string" &&
          message.content.trim(),
      )
      .map(({ role, content: messageContent, selectedReference: reference }) => {
        const normalizedReference =
          role === "user" ? normalizeSelectedReference(reference) : null;
        return {
          role,
          content: messageContent.trim(),
          ...(normalizedReference
            ? { selectedReference: normalizedReference }
            : {}),
        };
      }),
    {
      role: "user",
      content: content.trim(),
      ...(currentReference ? { selectedReference: currentReference } : {}),
    },
  ].slice(-MAX_GUEST_MESSAGES);

  while (messages.length > 1 && getContextBytes(messages) > MAX_GUEST_CONTEXT_BYTES) {
    messages.shift();
  }
  while (messages[0]?.role === "assistant") {
    messages.shift();
  }

  if (
    messages.length === 0 ||
    messages[messages.length - 1].role !== "user" ||
    getContextBytes(messages) > MAX_GUEST_CONTEXT_BYTES
  ) {
    return null;
  }

  return messages;
};

export const getAiErrorMessage = (error) => {
  if (error?.code === "AI_EMPTY_RESPONSE") {
    return "Nexora AI returned an empty response. Please retry.";
  }

  switch (error?.response?.status) {
    case 429:
      return "Nexora AI is at its request limit. Wait a moment, then retry.";
    case 503:
      return "Nexora AI is temporarily unavailable. Your message is kept; please retry shortly.";
    case 504:
      return "Nexora AI took too long to respond. Your message is kept; you can retry.";
    default:
      break;
  }

  if (error?.streamError && error.message) return error.message;

  if (error?.code === "ECONNABORTED" || error?.code === "ETIMEDOUT") {
    return "The request timed out. Your message is kept; please retry.";
  }
  if (!error?.response) {
    return "Couldn't reach Nexora AI. Check your connection and retry.";
  }

  if (error.response.status >= 500) {
    return "Nexora AI couldn't complete that request. Your message is kept; please retry.";
  }

  return (
    error.response.data?.message ||
    "Your message couldn't be sent. Please check it and retry."
  );
};

export const aiApi = {
  async guestChat(messages, { signal } = {}) {
    const { data } = await api.post(
      "/ai/guest/chat",
      { messages },
      { timeout: AI_REQUEST_TIMEOUT_MS, signal },
    );
    return data.data;
  },

  streamGuestChat(messages, { signal, onEvent, files, action, requestId } = {}) {
    return consumeEventStream(
      "/ai/guest/chat/stream",
      { messages, ...(requestId && { requestId }), ...(["edit", "regenerate"].includes(action) && { action }) },
      { signal, onEvent, files },
    );
  },

  async authenticatedChat(
    { conversationId, requestId, content, selectedReference },
    { signal } = {},
  ) {
    const { data } = await api.post(
      "/ai/chat",
      {
        conversationId,
        requestId,
        content,
        ...(selectedReference ? { selectedReference } : {}),
      },
      { timeout: AI_REQUEST_TIMEOUT_MS, signal },
    );
    return data.data;
  },

  streamAuthenticatedChat(input, { signal, onEvent, files } = {}) {
    return consumeEventStream(
      "/ai/chat/stream",
      input,
      { signal, onEvent, files },
    );
  },
};

export default aiApi;
