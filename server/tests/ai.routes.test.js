import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { createApp } from "../src/app.js";
import { createGlobalAiUsageLimit } from "../src/middleware/aiRateLimit.middleware.js";

const user = {
  id: "64a000000000000000000001",
  fullName: "Test User",
  email: "test@example.com",
  role: "user",
  isActive: true,
};

const passthrough = (_request, _response, next) => next();
const limits = {
  guest: passthrough,
  authenticated: passthrough,
  global: passthrough,
};

const createAuthService = () => ({
  authenticateAccessToken: async (token) => {
    if (token === "valid-token") return user;
    throw Object.assign(new Error("Authentication required."), {
      statusCode: 401,
    });
  },
});

const createGeminiMock = () => {
  const calls = [];
  return {
    calls,
    async generateGuestReply(messages) {
      calls.push(["guest", messages]);
      return { reply: "Mocked response", model: "test-model" };
    },
    async generateConversationReply(userId, conversationId, input) {
      calls.push(["authenticated", userId, conversationId, input]);
      return { reply: "Saved response", model: "test-model" };
    },
  };
};

const startTestServer = async (
  geminiService,
  aiLimits = limits,
  streamTimeouts,
) => {
  const server = createServer(
    createApp({
      service: createAuthService(),
      geminiService,
      aiLimits,
      ...(streamTimeouts ? { streamTimeouts } : {}),
    }),
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}/api/ai`,
  };
};

test("guest chat is public and bounded; authenticated chat requires a verified owner", async (t) => {
  const gemini = createGeminiMock();
  const { server, baseUrl } = await startTestServer(gemini);
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const guestResponse = await fetch(`${baseUrl}/guest/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [
        { role: "user", content: "A temporary question" },
        { role: "assistant", content: "Temporary context" },
        {
          role: "user",
          content: "A follow-up",
          selectedReference: {
            messageId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
            text: "Temporary context",
          },
        },
      ],
    }),
  });
  assert.equal(guestResponse.status, 200);
  assert.equal((await guestResponse.json()).data.reply, "Mocked response");
  assert.equal(gemini.calls[0][0], "guest");
  assert.equal(
    gemini.calls[0][1].at(-1).selectedReference.text,
    "Temporary context",
  );

  const untrustedRole = await fetch(`${baseUrl}/guest/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [{ role: "system", content: "Untrusted system prompt" }],
    }),
  });
  assert.equal(untrustedRole.status, 400);
  assert.equal(gemini.calls.length, 1);

  const oversizedGuestContext = await fetch(`${baseUrl}/guest/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [{ role: "user", content: "x".repeat(4001) }],
    }),
  });
  assert.equal(oversizedGuestContext.status, 400);
  assert.equal(gemini.calls.length, 1);

  const oversizedReference = await fetch(`${baseUrl}/guest/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [
        {
          role: "user",
          content: "Question",
          selectedReference: {
            messageId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
            text: "x".repeat(2001),
          },
        },
      ],
    }),
  });
  assert.equal(oversizedReference.status, 400);
  assert.equal(gemini.calls.length, 1);

  const missingAuth = await fetch(`${baseUrl}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: "64a000000000000000000011",
      requestId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
      content: "Private question",
      selectedReference: {
        messageId: "64a000000000000000000031",
        text: "A prior response excerpt",
      },
    }),
  });
  assert.equal(missingAuth.status, 401);

  const injectedOwner = await fetch(`${baseUrl}/chat`, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-token",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      conversationId: "64a000000000000000000011",
      requestId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
      content: "Private question",
      userId: "64a000000000000000000002",
    }),
  });
  assert.equal(injectedOwner.status, 400);
  assert.equal(gemini.calls.length, 1);

  const authenticatedResponse = await fetch(`${baseUrl}/chat`, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-token",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      conversationId: "64a000000000000000000011",
      requestId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
      content: "Private question",
      selectedReference: {
        messageId: "64a000000000000000000031",
        text: "A prior response excerpt",
      },
    }),
  });
  assert.equal(authenticatedResponse.status, 200);
  assert.deepEqual(gemini.calls[1], [
    "authenticated",
    user.id,
    "64a000000000000000000011",
    {
      requestId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
      content: "Private question",
      selectedReference: {
        messageId: "64a000000000000000000031",
        text: "A prior response excerpt",
      },
    },
  ]);
});

test("shared AI usage cap prevents further provider calls", async (t) => {
  const gemini = createGeminiMock();
  const { server, baseUrl } = await startTestServer(gemini, {
    ...limits,
    global: createGlobalAiUsageLimit({ limit: 1 }),
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const sendGuestRequest = () =>
    fetch(`${baseUrl}/guest/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: "A temporary question" }],
      }),
    });

  assert.equal((await sendGuestRequest()).status, 200);
  assert.equal((await sendGuestRequest()).status, 429);
  assert.equal(gemini.calls.length, 1);
});

test("guest streaming emits JSON SSE deltas in order and completes", async (t) => {
  const gemini = {
    async streamGuestReply(messages, { onDelta, onStarted }) {
      assert.equal(messages.at(-1).content, "Stream this");
      onStarted({});
      onDelta("first ");
      onDelta("second");
      return { text: "first second" };
    },
  };
  const { server, baseUrl } = await startTestServer(gemini);
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const response = await fetch(`${baseUrl}/guest/chat/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [{ role: "user", content: "Stream this" }],
    }),
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^text\/event-stream/);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal(response.headers.get("x-accel-buffering"), "no");
  const frames = (await response.text())
    .trim()
    .split("\n\n")
    .map((frame) => {
      const [eventLine, dataLine] = frame.split("\n");
      return {
        event: eventLine.slice("event: ".length),
        data: JSON.parse(dataLine.slice("data: ".length)),
      };
    });
  assert.deepEqual(frames.map(({ event }) => event), [
    "generation-started",
    "text-delta",
    "text-delta",
    "generation-completed",
  ]);
  const requestId = frames[0].data.requestId;
  assert.match(requestId, /^[\da-f-]{36}$/i);
  assert.deepEqual(
    frames.slice(1).map(({ data }) => data),
    [
      { requestId, text: "first " },
      { requestId, text: "second" },
      { requestId, text: "first second" },
    ],
  );
});

test("authenticated stream preserves middleware, idempotency input, and safe error framing", async (t) => {
  const requestId = "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13";
  const calls = [];
  const gemini = {
    async streamConversationReply(
      userId,
      conversationId,
      input,
      { onDelta, onStarted },
    ) {
      calls.push({ userId, conversationId, input });
      onStarted({
        userMessage: {
          id: "64a000000000000000000041",
          role: "user",
          content: "Private question",
          status: "pending",
        },
        assistantMessageId: "64a000000000000000000042",
        parentMessageId: "64a000000000000000000041",
        versionGroupId: "64a000000000000000000041",
        branchId: input.branchId,
        version: 1,
      });
      onDelta("partial");
      throw Object.assign(new Error("Provider internal token=secret"), {
        statusCode: 502,
        code: "private_provider_code",
      });
    },
  };
  const { server, baseUrl } = await startTestServer(gemini);
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const url = `${baseUrl}/chat/stream`;
  const payload = {
    conversationId: "64a000000000000000000011",
    requestId,
    content: "Private question",
    branchId: "1d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
  };
  const unauthorized = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  assert.equal(unauthorized.status, 401);

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-token",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const frames = (await response.text())
    .trim()
    .split("\n\n")
    .map((frame) => {
      const [eventLine, dataLine] = frame.split("\n");
      return {
        event: eventLine.slice("event: ".length),
        data: JSON.parse(dataLine.slice("data: ".length)),
      };
    });
  assert.deepEqual(frames.map(({ event }) => event), [
    "generation-started",
    "text-delta",
    "generation-error",
  ]);
  assert.deepEqual(frames[0], {
    event: "generation-started",
    data: {
      requestId,
      userMessage: {
        id: "64a000000000000000000041",
        role: "user",
        content: "Private question",
        status: "pending",
      },
      assistantMessageId: "64a000000000000000000042",
      parentMessageId: "64a000000000000000000041",
      versionGroupId: "64a000000000000000000041",
      branchId: payload.branchId,
      version: 1,
    },
  });
  assert.deepEqual(frames.at(-1), {
    event: "generation-error",
    data: {
      requestId,
      status: 502,
      code: "upstream_error",
      message: "AI response could not be generated.",
    },
  });
  assert.deepEqual(calls, [
    {
      userId: user.id,
      conversationId: payload.conversationId,
      input: {
        requestId,
        action: "normal",
        content: "Private question",
        branchId: payload.branchId,
      },
    },
  ]);

  const invalidId = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-token",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...payload, requestId: "not-a-uuid" }),
  });
  assert.equal(invalidId.status, 400);
});

test("stream idle timeout is bounded and returned as a generation-error event", async (t) => {
  const gemini = {
    streamGuestReply(_messages, { signal, onStarted }) {
      onStarted({});
      return new Promise((resolve) => {
        signal.addEventListener(
          "abort",
          () => resolve({ text: "", stopped: true }),
          { once: true },
        );
      });
    },
  };
  const { server, baseUrl } = await startTestServer(
    gemini,
    limits,
    { idleTimeoutMs: 15, totalTimeoutMs: 1000 },
  );
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const response = await fetch(`${baseUrl}/guest/chat/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [{ role: "user", content: "Will time out" }],
    }),
  });
  const frames = (await response.text()).trim().split("\n\n");
  assert.match(frames.at(-1), /^event: generation-error\n/);
  assert.match(frames.at(-1), /"status":504/);
  assert.match(frames.at(-1), /"code":"timeout"/);
  assert.match(frames.at(-1), /AI response timed out/);
});
