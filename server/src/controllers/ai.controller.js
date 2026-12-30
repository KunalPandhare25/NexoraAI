import { matchedData } from "express-validator";
import { randomUUID } from "node:crypto";

const TOTAL_TIMEOUT_MS = 60_000;
const IDLE_TIMEOUT_MS = 20_000;
const DEFAULT_STREAM_ERROR = "AI response could not be generated.";
const PUBLIC_STREAM_ERRORS = new Set([
  "AI service is not configured.",
  "AI service is temporarily unavailable.",
  "AI request capacity is temporarily exhausted.",
  "The configured AI model is unavailable.",
  "The AI request timed out. Please try again.",
  DEFAULT_STREAM_ERROR,
  "At least one message is required.",
  "AI context contains an invalid message.",
  "Message content is invalid or too long.",
  "The latest message must be from the user.",
  "Invalid conversation ID.",
  "Invalid AI request identifier.",
  "Invalid message ID.",
  "Invalid parent message ID.",
  "Invalid AI stream action.",
  "Message content must be a string.",
  "Message content must be between 1 and 8000 characters.",
  "Selected reference is invalid.",
  "Selected reference text is invalid or too long.",
  "Selected text must come from a completed response in this conversation.",
  "Conversation not found.",
  "Parent message not found.",
  "AI request identifier was already used.",
  "AI request is already being processed.",
  "AI request could not be started.",
  "Branch not found.",
  "Reattach the original files in a new message.",
  "Branch identifier is already in use.",
  "This response has reached its version limit.",
  "This conversation has reached its branch limit.",
  "Invalid AI generation status.",
]);
const PUBLIC_STREAM_STATUSES = new Set([400, 404, 409, 429, 502, 503, 504]);
const PUBLIC_STREAM_CODES = new Set([
  "not_configured",
  "invalid_key",
  "quota",
  "unavailable_model",
  "timeout",
  "provider",
  "invalid_input",
  "not_found",
  "request_conflict",
  "upstream_error",
  "service_unavailable",
]);

const safeStreamFailure = (error) => {
  const status = PUBLIC_STREAM_STATUSES.has(
    Number(error?.statusCode || error?.status),
  )
    ? Number(error.statusCode || error.status)
    : 502;
  const statusCode = {
    400: "invalid_input",
    404: "not_found",
    409: "request_conflict",
    429: "quota",
    502: "upstream_error",
    503: "service_unavailable",
    504: "timeout",
  }[status];
  return {
    status,
    code: PUBLIC_STREAM_CODES.has(error?.code) ? error.code : statusCode,
    message: PUBLIC_STREAM_ERRORS.has(error?.message)
      ? error.message
      : DEFAULT_STREAM_ERROR,
  };
};

const writeEvent = (response, event, data) => {
  if (!response.destroyed && !response.writableEnded) {
    response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }
};

const beginEventStream = (response) => {
  response.status(200);
  response.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-store, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  response.flushHeaders();
};

const runStream = async ({
  request,
  response,
  requestId,
  generate,
  totalTimeoutMs,
  idleTimeoutMs,
}) => {
  beginEventStream(response);
  const controller = new AbortController();
  let disconnected = false;
  let idleTimer;
  const abort = (code) => {
    if (!controller.signal.aborted) {
      controller.abort(Object.assign(new Error(code), { code }));
    }
  };
  const armIdleTimer = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => abort("idle-timeout"), idleTimeoutMs);
    idleTimer.unref?.();
  };
  const onDisconnect = () => {
    if (!response.writableEnded) {
      disconnected = true;
      abort("client-disconnect");
    }
  };
  request.once("aborted", onDisconnect);
  response.once("close", onDisconnect);
  const totalTimer = setTimeout(
    () => abort("total-timeout"),
    totalTimeoutMs,
  );
  totalTimer.unref?.();
  armIdleTimer();

  let started = false;
  const onStarted = (metadata = {}) => {
    if (started) return;
    started = true;
    writeEvent(response, "generation-started", {
      ...metadata,
      requestId,
    });
  };
  try {
    const result = await generate({
      signal: controller.signal,
      onStarted,
      onDelta: (text) => {
        armIdleTimer();
        writeEvent(response, "text-delta", { requestId, text });
      },
    });
    clearTimeout(idleTimer);
    if (result?.stopped || controller.signal.aborted) {
      if (
        !disconnected &&
        ["idle-timeout", "total-timeout"].includes(
          controller.signal.reason?.code,
        )
      ) {
        writeEvent(response, "generation-error", {
          requestId,
          status: 504,
          code: "timeout",
          message: "AI response timed out. Please try again.",
        });
      } else if (!disconnected) {
        writeEvent(response, "generation-stopped", {
          requestId,
          text: result?.text || "",
          ...(result?.message ? { message: result.message } : {}),
        });
      }
    } else {
      writeEvent(response, "generation-completed", {
        requestId,
        ...(result?.generationMetadata && { generationMetadata: result.generationMetadata }),
        text: result?.text || "",
        ...(result?.message ? { message: result.message } : {}),
      });
    }
  } catch (error) {
    clearTimeout(idleTimer);
    if (!disconnected) {
      const timedOut = ["idle-timeout", "total-timeout"].includes(
        controller.signal.reason?.code,
      );
      const failure = timedOut
        ? {
            status: 504,
            code: "timeout",
            message: "AI response timed out. Please try again.",
          }
        : safeStreamFailure(error);
      writeEvent(response, "generation-error", {
        requestId,
        ...failure,
      });
    }
  } finally {
    clearTimeout(idleTimer);
    clearTimeout(totalTimer);
    request.off("aborted", onDisconnect);
    response.off("close", onDisconnect);
    if (!response.writableEnded && !response.destroyed) response.end();
  }
};

export const createAiController = (
  service,
  { totalTimeoutMs = TOTAL_TIMEOUT_MS, idleTimeoutMs = IDLE_TIMEOUT_MS } = {},
) => ({
  guestChat: async (request, response) => {
    const result = await service.generateGuestReply(
      matchedData(request, { locations: ["body"] }).messages,
      { timeZone: request.get("X-Time-Zone") },
    );
    response.status(200).json({
      status: "success",
      data: result,
    });
  },

  authenticatedChat: async (request, response) => {
    const { conversationId, requestId, content, selectedReference } =
      matchedData(request, { locations: ["body"] });
    const input = { requestId, content };
    if (selectedReference) input.selectedReference = selectedReference;
    const result = await service.generateConversationReply(
      request.authUser.id,
      conversationId,
      input,
      { timeZone: request.get("X-Time-Zone") },
    );
    response.status(200).json({
      status: "success",
      data: result,
    });
  },

  guestChatStream: async (request, response) => {
    const { messages, action, requestId = randomUUID() } = matchedData(request, { locations: ["body"] });
    await runStream({
      request,
      response,
      requestId,
      totalTimeoutMs,
      idleTimeoutMs,
      generate: ({ signal, onDelta, onStarted }) =>
        service.streamGuestReply(messages, { timeZone: request.get("X-Time-Zone"), action, requestId, signal, onDelta, onStarted, attachments: request.attachments }),
    });
  },

  authenticatedChatStream: async (request, response) => {
    const data = matchedData(request, { locations: ["body"] });
    await runStream({
      request,
      response,
      requestId: data.requestId,
      totalTimeoutMs,
      idleTimeoutMs,
      generate: ({ signal, onDelta, onStarted }) =>
        service.streamConversationReply(
          request.authUser.id,
          data.conversationId,
          {
            requestId: data.requestId,
            action: data.action || "normal",
            ...(data.content || request.attachments?.length ? { content: data.content ?? "" } : {}),
            ...(data.selectedReference
              ? { selectedReference: data.selectedReference }
              : {}),
            ...(data.parentMessageId
              ? { parentMessageId: data.parentMessageId }
              : {}),
            ...(data.branchId ? { branchId: data.branchId } : {}),
            ...(data.contextOptions && { contextOptions: data.contextOptions }),
            ...(data.selectedResponseIds ? { selectedResponseIds: data.selectedResponseIds } : {}),
          },
          { timeZone: request.get("X-Time-Zone"), signal, onDelta, onStarted, attachments: request.attachments },
        ),
    });
  },
});
