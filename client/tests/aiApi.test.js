import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import api, {
  API_REQUEST_TIMEOUT_MS,
  clearTokens,
  setTokens,
} from "../src/services/api.js";
import conversationApi from "../src/services/conversationApi.js";
import {
  AI_REQUEST_TIMEOUT_MS,
  aiApi,
  buildGuestContext,
  getAiErrorMessage,
} from "../src/services/aiApi.js";

const originalAdapter = api.defaults.adapter;

afterEach(() => {
  api.defaults.adapter = originalAdapter;
  clearTokens();
});

test("sends guest and authenticated requests with their backend contracts", async () => {
  const calls = [];
  api.defaults.adapter = async (config) => {
    calls.push(config);
    const data =
      config.url === "/ai/guest/chat"
        ? { reply: "A real guest reply", model: "gemini-3.6-flash" }
        : {
            reply: "A saved reply",
            message: {
              id: "assistant-message",
              role: "assistant",
              content: "A saved reply",
            },
            conversation: { id: "conversation-id" },
          };

    return {
      config,
      data: { status: "success", data },
      headers: {},
      status: 200,
      statusText: "OK",
    };
  };

  const guestMessages = [{ role: "user", content: "Guest question" }];
  const controller = new AbortController();
  const guestResult = await aiApi.guestChat(guestMessages, {
    signal: controller.signal,
  });
  const authenticatedPayload = {
    conversationId: "conversation-id",
    requestId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    content: "Account question",
  };
  const authenticatedResult = await aiApi.authenticatedChat(
    authenticatedPayload,
    { signal: controller.signal },
  );

  assert.equal(guestResult.reply, "A real guest reply");
  assert.equal(authenticatedResult.message.role, "assistant");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "/ai/guest/chat");
  assert.equal(calls[0].signal, controller.signal);
  assert.deepEqual(JSON.parse(calls[0].data), { messages: guestMessages });
  assert.equal(calls[1].url, "/ai/chat");
  assert.equal(calls[1].signal, controller.signal);
  assert.deepEqual(JSON.parse(calls[1].data), authenticatedPayload);
  assert.equal(AI_REQUEST_TIMEOUT_MS, 65_000);
  assert.equal(API_REQUEST_TIMEOUT_MS, AI_REQUEST_TIMEOUT_MS);
  assert.equal(api.defaults.timeout, AI_REQUEST_TIMEOUT_MS);
  assert.ok(calls.every(({ timeout }) => timeout === AI_REQUEST_TIMEOUT_MS));
});

test("bounds authenticated conversation setup and propagates cancellation", async () => {
  const calls = [];
  api.defaults.adapter = async (config) => {
    calls.push(config);
    return {
      config,
      data: {
        status: "success",
        data: { conversation: { id: "conversation-id" } },
      },
      headers: {},
      status: 201,
      statusText: "Created",
    };
  };
  const controller = new AbortController();

  const conversation = await conversationApi.create(
    { title: "New conversation" },
    { signal: controller.signal },
  );

  assert.equal(conversation.id, "conversation-id");
  assert.equal(calls[0].url, "/conversations");
  assert.equal(calls[0].timeout, 65_000);
  assert.equal(calls[0].signal, controller.signal);
  controller.abort();
  assert.equal(controller.signal.aborted, true);
});

test("updates response feedback through the authenticated conversation API", async () => {
  let captured;
  api.defaults.adapter = async (config) => {
    captured = config;
    return {
      config,
      data: {
        status: "success",
        data: {
          message: {
            id: "64a000000000000000000031",
            feedback: "up",
          },
        },
      },
      headers: {},
      status: 200,
      statusText: "OK",
    };
  };

  const message = await conversationApi.updateMessageFeedback(
    "64a000000000000000000011",
    "64a000000000000000000031",
    "up",
  );

  assert.equal(message.feedback, "up");
  assert.equal(
    captured.url,
    "/conversations/64a000000000000000000011/messages/64a000000000000000000031/feedback",
  );
  assert.deepEqual(JSON.parse(captured.data), { feedback: "up" });
});

test("cancellation stops waiting on an in-progress session refresh", async () => {
  let markRefreshStarted;
  let finishRefresh;
  const refreshStarted = new Promise((resolve) => {
    markRefreshStarted = resolve;
  });
  api.defaults.adapter = async (config) => {
    if (config.url === "/ai/guest/chat") {
      throw Object.assign(new Error("Unauthorized."), {
        config,
        response: { config, data: {}, headers: {}, status: 401 },
      });
    }

    if (config.url === "/auth/refresh") {
      markRefreshStarted();
      return new Promise((resolve) => {
        finishRefresh = () =>
          resolve({
            config,
            data: {
              status: "success",
              data: { accessToken: "refreshed", csrfToken: "csrf" },
            },
            headers: {},
            status: 200,
            statusText: "OK",
          });
      });
    }

    throw new Error("Unexpected request.");
  };
  setTokens({ accessToken: "expired", csrfToken: "csrf" });
  const controller = new AbortController();
  const request = aiApi.guestChat(
    [{ role: "user", content: "Question" }],
    { signal: controller.signal },
  );
  const requestSettled = request.then(
    () => true,
    () => true,
  );

  await refreshStarted;
  controller.abort();
  const cancelledPromptly = await Promise.race([
    requestSettled,
    new Promise((resolve) => setTimeout(() => resolve(false), 100)),
  ]);
  finishRefresh();
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(cancelledPromptly, true);
});

test("maps backend status and network errors to clear user messages", async () => {
  const expectedMessages = new Map([
    [429, "Nexora AI is at its request limit. Wait a moment, then retry."],
    [
      503,
      "Nexora AI is temporarily unavailable. Your message is kept; please retry shortly.",
    ],
    [
      504,
      "Nexora AI took too long to respond. Your message is kept; you can retry.",
    ],
  ]);

  for (const [status, expectedMessage] of expectedMessages) {
    api.defaults.adapter = async (config) => {
      const error = Object.assign(new Error("Request failed."), {
        config,
        response: {
          config,
          data: { message: "Internal provider detail." },
          headers: {},
          status,
        },
      });
      throw error;
    };

    await assert.rejects(
      aiApi.guestChat([{ role: "user", content: "Question" }]),
      (error) => getAiErrorMessage(error) === expectedMessage,
    );
  }

  api.defaults.adapter = async (config) => {
    throw Object.assign(new Error("Network Error"), {
      code: "ERR_NETWORK",
      config,
    });
  };
  await assert.rejects(
    aiApi.guestChat([{ role: "user", content: "Question" }]),
    (error) =>
      getAiErrorMessage(error) ===
      "Couldn't reach Nexora AI. Check your connection and retry.",
  );
});

test("bounds guest context to the endpoint message and byte limits", () => {
  const history = Array.from({ length: 10 }, (_, index) => ({
    role: index % 2 === 0 ? "user" : "assistant",
    content: `message ${index}`,
  }));
  const context = buildGuestContext(history, "latest");

  assert.ok(context.length <= 10);
  assert.equal(context.at(-1).content, "latest");
  assert.ok(
    context.reduce(
      (total, message) =>
        total + new TextEncoder().encode(message.content).byteLength,
      0,
    ) <= 8000,
  );
  assert.equal(buildGuestContext([], "x".repeat(8001)), null);
});

test("keeps selected response references separate and bounded in guest and authenticated requests", async () => {
  const reference = {
    messageId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    text: "A selected excerpt.",
  };
  const history = [
    { role: "user", content: "Earlier question" },
    {
      role: "assistant",
      content: "Earlier answer",
      id: "2f0f2c86-c2c0-4b2a-a283-0ed5bdaf0175",
    },
    {
      role: "user",
      content: "Earlier follow-up",
      selectedReference: reference,
    },
  ];
  const guestContext = buildGuestContext(history, "Why?", reference);

  assert.deepEqual(guestContext.at(-1), {
    role: "user",
    content: "Why?",
    selectedReference: reference,
  });
  assert.deepEqual(guestContext[2].selectedReference, reference);
  assert.equal(buildGuestContext([], "Why?", { ...reference, text: "x".repeat(2001) }), null);

  const calls = [];
  api.defaults.adapter = async (config) => {
    calls.push(config);
    return {
      config,
      data: {
        status: "success",
        data: { reply: "Follow-up response", model: "test-model" },
      },
      headers: {},
      status: 200,
      statusText: "OK",
    };
  };

  await aiApi.guestChat(guestContext);
  await aiApi.authenticatedChat({
    conversationId: "64a000000000000000000011",
    requestId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    content: "Why?",
    selectedReference: {
      messageId: "64a000000000000000000031",
      text: reference.text,
    },
  });

  assert.deepEqual(JSON.parse(calls[0].data).messages, guestContext);
  assert.equal(JSON.parse(calls[1].data).selectedReference.text, reference.text);
});
