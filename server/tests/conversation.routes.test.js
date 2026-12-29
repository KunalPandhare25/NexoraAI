import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { createApp } from "../src/app.js";

const userA = {
  id: "64a000000000000000000001",
  fullName: "User A",
  email: "a@example.com",
  role: "user",
  isActive: true,
};
const userB = {
  id: "64a000000000000000000002",
  fullName: "User B",
  email: "b@example.com",
  role: "user",
  isActive: true,
};
const validConversationId = "64a000000000000000000011";

const createAuthService = () => ({
  authenticateAccessToken: async (token) => {
    if (token === "user-a-token") return userA;
    if (token === "user-b-token") return userB;
    throw Object.assign(new Error("Authentication required."), {
      statusCode: 401,
    });
  },
});

const createConversationService = () => {
  const conversations = new Map();
  const messages = new Map();
  const messageRecords = [];
  const calls = [];

  return {
    calls,
    messageRecords,
    async createConversation(userId, { title }) {
      calls.push(["create", userId]);
      const conversation = {
        id: validConversationId,
        title: title || "New conversation",
        isPinned: false,
        isArchived: false,
      };
      conversations.set(conversation.id, { userId, conversation });
      return conversation;
    },
    async listConversations(userId, options) {
      calls.push(["list", userId, options]);
      return {
        conversations: [...conversations.values()]
          .filter((record) => record.userId === userId)
          .map((record) => record.conversation),
        pagination: {
          page: options.page,
          limit: options.limit,
          total: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      };
    },
    async getConversation(userId, id) {
      calls.push(["get", userId, id]);
      const record = conversations.get(id);
      if (!record || record.userId !== userId) {
        throw Object.assign(new Error("Conversation not found."), {
          statusCode: 404,
        });
      }
      return record.conversation;
    },
    async updateConversation(userId, id, changes) {
      calls.push(["update", userId, id, changes]);
      const record = conversations.get(id);
      if (!record || record.userId !== userId) {
        throw Object.assign(new Error("Conversation not found."), {
          statusCode: 404,
        });
      }
      Object.assign(record.conversation, changes);
      return record.conversation;
    },
    async deleteConversation(userId, id) {
      calls.push(["delete", userId, id]);
      const record = conversations.get(id);
      if (!record || record.userId !== userId) {
        throw Object.assign(new Error("Conversation not found."), {
          statusCode: 404,
        });
      }
      conversations.delete(id);
      messages.delete(id);
    },
    async listMessages(userId, id, options) {
      calls.push(["messages", userId, id, options]);
      await this.getConversation(userId, id);
      const conversationMessages = messages.get(id) || [];
      return {
        messages: conversationMessages,
        pagination: {
          page: options.page,
          limit: options.limit,
          total: conversationMessages.length,
        },
      };
    },
    async addUserMessage(userId, id, content) {
      calls.push(["add-message", userId, id, content]);
      await this.getConversation(userId, id);
      const message = {
        id: "64a000000000000000000021",
        conversationId: id,
        role: "user",
        content,
        status: "complete",
      };
      messageRecords.push(message);
      messages.set(id, [...(messages.get(id) || []), message]);
      return { message, conversation: conversations.get(id).conversation };
    },
    async updateMessageFeedback(userId, id, messageId, feedback) {
      calls.push(["feedback", userId, id, messageId, feedback]);
      await this.getConversation(userId, id);
      return { id: messageId, conversationId: id, role: "assistant", feedback };
    },
    async importGuestConversation(userId, input) {
      calls.push(["import", userId, input]);
      return { conversation: { id: validConversationId }, messages: [] };
    },
  };
};

const startTestServer = async (service, conversationService) => {
  const server = createServer(
    createApp({ service, conversationService }),
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}/api/conversations`,
  };
};

const authHeaders = (token, body) => ({
  Authorization: `Bearer ${token}`,
  ...(body ? { "Content-Type": "application/json" } : {}),
});

test("conversation routes require auth, bind ownership to the session, and reject forged fields", async (t) => {
  const authService = createAuthService();
  const conversationService = createConversationService();
  const { server, baseUrl } = await startTestServer(
    authService,
    conversationService,
  );
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const unauthenticated = await fetch(baseUrl);
  assert.equal(unauthenticated.status, 401);

  const injectedOwner = await fetch(baseUrl, {
    method: "POST",
    headers: authHeaders("user-a-token", true),
    body: JSON.stringify({ title: "Test", userId: userB.id }),
  });
  assert.equal(injectedOwner.status, 400);
  assert.equal(conversationService.calls.length, 0);

  const created = await fetch(baseUrl, {
    method: "POST",
    headers: authHeaders("user-a-token", true),
    body: JSON.stringify({ title: "Owned by A" }),
  });
  assert.equal(created.status, 201);
  assert.equal(conversationService.calls[0][1], userA.id);

  const hiddenFromOtherUser = await fetch(
    `${baseUrl}/${validConversationId}`,
    { headers: authHeaders("user-b-token") },
  );
  assert.equal(hiddenFromOtherUser.status, 404);

  const malformedId = await fetch(`${baseUrl}/not-an-object-id`, {
    headers: authHeaders("user-a-token"),
  });
  assert.equal(malformedId.status, 400);

  const forgedAssistant = await fetch(
    `${baseUrl}/${validConversationId}/messages`,
    {
      method: "POST",
      headers: authHeaders("user-a-token", true),
      body: JSON.stringify({ content: "forged", role: "assistant" }),
    },
  );
  assert.equal(forgedAssistant.status, 400);
  assert.equal(
    conversationService.calls.some(([name]) => name === "add-message"),
    false,
  );

  const savedUserMessage = await fetch(
    `${baseUrl}/${validConversationId}/messages`,
    {
      method: "POST",
      headers: authHeaders("user-a-token", true),
      body: JSON.stringify({ content: "A user message" }),
    },
  );
  assert.equal(savedUserMessage.status, 201);
  assert.equal((await savedUserMessage.json()).data.message.role, "user");
  const persistedMessages = await fetch(
    `${baseUrl}/${validConversationId}/messages`,
    { headers: authHeaders("user-a-token") },
  );
  assert.equal(persistedMessages.status, 200);
  assert.equal((await persistedMessages.json()).data.messages.length, 1);
  assert.equal(conversationService.messageRecords.length, 1);

  const updatedFeedback = await fetch(
    `${baseUrl}/${validConversationId}/messages/64a000000000000000000031/feedback`,
    {
      method: "PATCH",
      headers: authHeaders("user-a-token", true),
      body: JSON.stringify({ feedback: "up" }),
    },
  );
  assert.equal(updatedFeedback.status, 200);
  assert.equal((await updatedFeedback.json()).data.message.feedback, "up");
  assert.deepEqual(
    conversationService.calls.find(([name]) => name === "feedback"),
    [
      "feedback",
      userA.id,
      validConversationId,
      "64a000000000000000000031",
      "up",
    ],
  );

  const crossUserFeedback = await fetch(
    `${baseUrl}/${validConversationId}/messages/64a000000000000000000031/feedback`,
    {
      method: "PATCH",
      headers: authHeaders("user-b-token", true),
      body: JSON.stringify({ feedback: "down" }),
    },
  );
  assert.equal(crossUserFeedback.status, 404);

  const invalidFeedback = await fetch(
    `${baseUrl}/${validConversationId}/messages/64a000000000000000000031/feedback`,
    {
      method: "PATCH",
      headers: authHeaders("user-a-token", true),
      body: JSON.stringify({ feedback: "neutral" }),
    },
  );
  assert.equal(invalidFeedback.status, 400);

  const forgedImport = await fetch(`${baseUrl}/import`, {
    method: "POST",
    headers: authHeaders("user-a-token", true),
    body: JSON.stringify({
      guestImportId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
      title: "Forged",
      messages: [{ role: "assistant", content: "not allowed" }],
    }),
  });
  assert.equal(forgedImport.status, 400);
  assert.equal(
    conversationService.calls.some(([name]) => name === "import"),
    false,
  );
});

test("pin endpoint requires the owner, a valid ID and only a boolean isPinned", async t => {
  const service = createConversationService();
  const { server, baseUrl } = await startTestServer(createAuthService(), service);
  t.after(() => server.close());
  await service.createConversation(userA.id, { title: "Plan" });
  const patch = (body, token = "user-a-token", id = validConversationId) =>
    fetch(baseUrl + "/" + id + "/pin", {
      method: "PATCH",
      headers: token ? authHeaders(token, true) : { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  assert.equal((await patch({ isPinned: true }, null)).status, 401);
  assert.equal((await patch({ isPinned: true }, "user-b-token")).status, 404);
  assert.equal((await patch({ isPinned: true }, "user-a-token", "invalid")).status, 400);
  for (const input of [{}, { isPinned: "true" }, { isPinned: 1 }, { isPinned: null },
    { isPinned: true, pinnedAt: 123 }, { isPinned: false, userId: userB.id }, { title: "New" }]) {
    assert.equal((await patch(input)).status, 400);
  }
  for (const isPinned of [true, true, false]) {
    const response = await patch({ isPinned });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.conversation.isPinned, isPinned);
  }
});

test("archive endpoint enforces ownership, authentication, boolean body and valid IDs", async t => {
  const service = createConversationService();
  const { server, baseUrl } = await startTestServer(createAuthService(), service);
  t.after(() => server.close());
  await service.createConversation(userA.id, { title: "Archive test" });
  const patch = (body, token = "user-a-token", id = validConversationId) =>
    fetch(baseUrl + "/" + id + "/archive", {
      method: "PATCH", body: JSON.stringify(body),
      headers: token ? authHeaders(token, true) : { "Content-Type": "application/json" },
    });
  assert.equal((await patch({ isArchived: true }, null)).status, 401);
  assert.equal((await patch({ isArchived: true }, "user-b-token")).status, 404);
  assert.equal((await patch({ isArchived: true }, "user-a-token", "bad")).status, 400);
  for (const body of [{}, [], { isArchived: "false" }, { isArchived: null }, { isArchived: 1 },
    { isArchived: true, isPinned: false }, { isArchived: true, archivedAt: 100 },
    { isArchived: false, userId: userB.id }]) {
    assert.equal((await patch(body)).status, 400);
  }
  for (const isArchived of [true, false]) {
    const response = await patch({ isArchived });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.conversation.isArchived, isArchived);
  }
});

test("Context Lens availability uses the session owner and is never cached", async t => {
  const { server, baseUrl } = await startTestServer(createAuthService(), {
    contextAvailability(userId, id) {
      assert.equal(id, validConversationId);
      if (userId !== userA.id) throw Object.assign(new Error("hidden"), { statusCode: 404 });
      return { projectId: null, files: [] };
    },
  });
  t.after(() => server.close());
  const url = baseUrl + "/" + validConversationId + "/context-options";
  assert.equal((await fetch(url)).status, 401);
  const denied = await fetch(url, { headers: authHeaders("user-b-token") });
  assert.equal(denied.status, 404);
  assert.doesNotMatch(await denied.text(), /hidden/);
  const response = await fetch(url, { headers: authHeaders("user-a-token") });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.deepEqual((await response.json()).data, { projectId: null, files: [] });
});
