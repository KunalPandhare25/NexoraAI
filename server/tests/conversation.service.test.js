import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import { createConversationService } from "../src/services/conversation.service.js";

const userA = "64a000000000000000000001";
const userB = "64a000000000000000000002";

const matches = (record, filter) =>
  Object.entries(filter).every(([key, expected]) => {
    if (key === "$or") {
      return expected.some((condition) => matches(record, condition));
    }
    const actual = record[key];
    if (expected?.$exists !== undefined) return (actual !== undefined) === expected.$exists;
    if (expected && typeof expected === "object" && expected.$regex) {
      return new RegExp(expected.$regex, expected.$options).test(actual);
    }
    if (expected && typeof expected === "object" && expected.$in) {
      return expected.$in.some((value) => String(value) === String(actual));
    }
    return String(actual) === String(expected);
  });

class FakeQuery {
  constructor(records) {
    this.records = records;
    this.sortFields = {};
    this.skipCount = 0;
    this.limitCount = Infinity;
  }

  sort(fields) {
    this.sortFields = fields;
    return this;
  }

  skip(count) {
    this.skipCount = count;
    return this;
  }

  limit(count) {
    this.limitCount = count;
    return this;
  }

  then(resolve, reject) {
    const fields = Object.entries(this.sortFields);
    const records = [...this.records].sort((left, right) => {
      for (const [field, direction] of fields) {
        const leftValue = left[field] instanceof Date
          ? left[field].getTime()
          : left[field];
        const rightValue = right[field] instanceof Date
          ? right[field].getTime()
          : right[field];
        if (leftValue < rightValue) return -direction;
        if (leftValue > rightValue) return direction;
      }
      return 0;
    });
    return Promise.resolve(
      records.slice(this.skipCount, this.skipCount + this.limitCount),
    ).then(resolve, reject);
  }
}

class FakeConversationModel {
  static records = [];
  static failNextUpdate = false;

  static reset() {
    this.records = [];
    this.failNextUpdate = false;
  }

  static async create(documents, options) {
    if (options?.session && !Array.isArray(documents)) {
      throw new Error("A transaction session requires array-form create.");
    }
    const shouldReturnArray = Array.isArray(documents);
    const created = (shouldReturnArray ? documents : [documents]).map((fields) => {
      const now = new Date();
      return {
        _id: new mongoose.Types.ObjectId(),
        title: "New conversation",
        isPinned: false,
        isArchived: false,
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
        ...fields,
      };
    });
    this.records.push(...created);
    return shouldReturnArray ? created : created[0];
  }

  static findOne(filter) {
    return Promise.resolve(this.records.find((record) => matches(record, filter)) || null);
  }

  static find(filter) {
    return new FakeQuery(this.records.filter((record) => matches(record, filter)));
  }

  static async countDocuments(filter) {
    return this.records.filter((record) => matches(record, filter)).length;
  }

  static async findOneAndUpdate(filter, update) {
    if (this.failNextUpdate) {
      this.failNextUpdate = false;
      throw new Error("Injected transaction failure.");
    }
    const conversation = this.records.find((record) => matches(record, filter));
    if (!conversation) return null;
    Object.assign(conversation, update.$set, { updatedAt: new Date() });
    return conversation;
  }

  static async deleteOne(filter) {
    const index = this.records.findIndex((record) => matches(record, filter));
    if (index < 0) return { deletedCount: 0 };
    this.records.splice(index, 1);
    return { deletedCount: 1 };
  }
}

class FakeMessageModel {
  static records = [];
  static sequence = 0;

  static reset() {
    this.records = [];
    this.sequence = 0;
  }

  static async create(documents, options) {
    if (options?.session && !Array.isArray(documents)) {
      throw new Error("A transaction session requires array-form create.");
    }
    const shouldReturnArray = Array.isArray(documents);
    const created = (shouldReturnArray ? documents : [documents]).map((fields) => {
      const createdAt = new Date(Date.now() + this.sequence++);
      return {
        _id: new mongoose.Types.ObjectId(),
        status: "complete",
        createdAt,
        updatedAt: createdAt,
        ...fields,
      };
    });
    this.records.push(...created);
    return shouldReturnArray ? created : created[0];
  }

  static find(filter) {
    return new FakeQuery(this.records.filter((record) => matches(record, filter)));
  }

  static findOne(filter) {
    return Promise.resolve(this.records.find((record) => matches(record, filter)) || null);
  }

  static async findOneAndUpdate(filter, update) {
    const message = this.records.find((record) => matches(record, filter));
    if (!message) return null;
    Object.assign(message, update.$set || {}, { updatedAt: new Date() });
    for (const field of Object.keys(update.$unset || {})) {
      delete message[field];
    }
    return message;
  }

  static async countDocuments(filter) {
    return this.records.filter((record) => matches(record, filter)).length;
  }

  static async deleteMany(filter) {
    const before = this.records.length;
    this.records = this.records.filter((record) => !matches(record, filter));
    return { deletedCount: before - this.records.length };
  }

  static async insertMany(documents) {
    const created = documents.map((document) => ({
      _id: new mongoose.Types.ObjectId(),
      ...document,
    }));
    this.records.push(...created);
    return created;
  }
}

const snapshotRecords = () => ({
  conversations: FakeConversationModel.records.map((record) => ({ ...record })),
  messages: FakeMessageModel.records.map((record) => ({ ...record })),
});

const restoreRecords = (snapshot) => {
  FakeConversationModel.records = snapshot.conversations;
  FakeMessageModel.records = snapshot.messages;
};

const runFakeTransaction = async (operation) => {
  const snapshot = snapshotRecords();
  try {
    return await operation({ id: "fake-session" });
  } catch (error) {
    restoreRecords(snapshot);
    throw error;
  }
};

const createService = ({
  withTransaction = runFakeTransaction,
  logger = { error() {} },
  nodeEnv = "test",
} = {}) => {
  FakeConversationModel.reset();
  FakeMessageModel.reset();
  return createConversationService({
    ConversationModel: FakeConversationModel,
    MessageModel: FakeMessageModel,
    withTransaction,
    logger,
    nodeEnv,
  });
};

test("creates conversations for the authenticated owner without returning ownership metadata", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA, {
    title: "Planning",
  });

  assert.equal(conversation.title, "Planning");
  assert.equal(Object.hasOwn(conversation, "userId"), false);
  assert.equal(String(FakeConversationModel.records[0].userId), userA);
});

test("saves user messages, advances activity, and paginates chronologically", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  const id = conversation.id;
  const first = await service.addUserMessage(userA, id, "  First message  ");
  await service.addUserMessage(userA, id, "Second message");

  assert.equal(first.message.role, "user");
  assert.equal(first.message.content, "First message");
  assert.equal(first.message.status, "complete");
  assert.ok(first.conversation.lastMessageAt instanceof Date);

  const pageOne = await service.listMessages(userA, id, { page: 1, limit: 1 });
  const pageTwo = await service.listMessages(userA, id, { page: 2, limit: 1 });
  assert.equal(pageOne.messages[0].content, "First message");
  assert.equal(pageOne.pagination.hasNextPage, true);
  assert.equal(pageTwo.messages[0].content, "Second message");
  assert.equal(pageTwo.pagination.hasPreviousPage, true);
});

test("persists automatic titles and promotes a greeting when a substantive message arrives", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);

  const greeting = await service.addUserMessage(
    userA,
    conversation.id,
    "Hello",
  );
  assert.equal(greeting.conversation.title, "General Conversation");
  assert.equal(greeting.conversation.titleSource, "provisional");

  const substantive = await service.addUserMessage(
    userA,
    conversation.id,
    "Let's talk about DSA",
  );
  assert.equal(substantive.conversation.title, "DSA Discussion");
  assert.equal(substantive.conversation.titleSource, "automatic");

  const listed = await service.listConversations(userA);
  assert.equal(listed.conversations[0].title, "DSA Discussion");
  assert.equal(FakeMessageModel.records.length, 2);
  assert.deepEqual(
    FakeMessageModel.records.map(({ content }) => content),
    ["Hello", "Let's talk about DSA"],
  );
});

test("does not overwrite a manual title or change existing message history", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  await service.addUserMessage(
    userA,
    conversation.id,
    "Explain React hooks",
  );
  await service.updateConversation(userA, conversation.id, {
    title: "My project notes",
  });

  const before = FakeMessageModel.records.map(({ content }) => content);
  const result = await service.addUserMessage(
    userA,
    conversation.id,
    "Let's talk about DSA",
  );

  assert.equal(result.conversation.title, "My project notes");
  assert.equal(result.conversation.titleSource, "manual");
  assert.deepEqual(
    FakeMessageModel.records.map(({ content }) => content),
    [...before, "Let's talk about DSA"],
  );
});

test("generates a title for a legacy default conversation without changing its history", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  const storedConversation = FakeConversationModel.records[0];
  delete storedConversation.titleSource;
  await FakeMessageModel.insertMany([
    {
      conversationId: conversation.id,
      role: "user",
      content: "Hello",
      status: "complete",
      createdAt: new Date(1),
    },
    {
      conversationId: conversation.id,
      role: "user",
      content: "Explain React hooks",
      status: "complete",
      createdAt: new Date(2),
    },
  ]);
  const existingHistory = FakeMessageModel.records.map(({ content }) => content);

  const result = await service.addUserMessage(
    userA,
    conversation.id,
    "A later question",
  );

  assert.equal(result.conversation.title, "React Hooks Explained");
  assert.deepEqual(
    FakeMessageModel.records.slice(0, 2).map(({ content }) => content),
    existingHistory,
  );
  assert.equal(FakeMessageModel.records.length, 3);
});

test("rolls back message creation when a later transaction operation fails", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  const storedConversation = FakeConversationModel.records[0];
  const previousLastMessageAt = storedConversation.lastMessageAt;
  FakeConversationModel.failNextUpdate = true;

  await assert.rejects(
    service.addUserMessage(userA, conversation.id, "Temporary message"),
    (error) => error.statusCode === 503,
  );

  assert.equal(FakeMessageModel.records.length, 0);
  assert.equal(
    FakeConversationModel.records[0].lastMessageAt,
    previousLastMessageAt,
  );
});

test("transaction callback retries leave exactly one user message", async () => {
  let attempts = 0;
  const retryingTransaction = async (operation) => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const snapshot = snapshotRecords();
      try {
        const result = await operation({ id: "retry-session" });
        attempts += 1;
        if (attempt === 0) {
          restoreRecords(snapshot);
          continue;
        }
        return result;
      } catch (error) {
        restoreRecords(snapshot);
        throw error;
      }
    }
    throw new Error("Transaction retry limit exceeded.");
  };
  const service = createService({ withTransaction: retryingTransaction });
  const conversation = await service.createConversation(userA);

  const result = await service.addUserMessage(
    userA,
    conversation.id,
    "Retried message",
  );

  assert.equal(attempts, 2);
  assert.equal(result.message.content, "Retried message");
  assert.equal(FakeMessageModel.records.length, 1);
});

test("development persistence diagnostics omit error messages", async () => {
  const logs = [];
  const service = createService({
    withTransaction: async () => {
      throw Object.assign(new Error("private message content"), { code: 11000 });
    },
    logger: { error: (...args) => logs.push(args) },
    nodeEnv: "development",
  });
  const conversation = await service.createConversation(userA);

  await assert.rejects(
    service.addUserMessage(userA, conversation.id, "Private message"),
    (error) => error.statusCode === 503,
  );

  assert.equal(logs.length, 1);
  assert.deepEqual(logs[0][1], { name: "Error", code: 11000 });
  assert.equal(JSON.stringify(logs).includes("private message content"), false);
});

test("renames, pins, archives, searches, sorts, and paginates owned conversations", async () => {
  const service = createService();
  const first = await service.createConversation(userA, {
    title: "Roadmap [Q1]",
  });
  await service.createConversation(userA, { title: "Research notes" });
  await service.createConversation(userB, { title: "Roadmap [Q1]" });

  const pinned = await service.updateConversation(userA, first.id, {
    title: "Roadmap [Q2]",
    isPinned: true,
  });
  assert.equal(pinned.isPinned, true);
  assert.equal(pinned.title, "Roadmap [Q2]");

  const search = await service.listConversations(userA, {
    search: "[Q2]",
    page: 1,
    limit: 1,
  });
  assert.equal(search.conversations.length, 1);
  assert.equal(search.conversations[0].title, "Roadmap [Q2]");
  assert.equal(search.pagination.total, 1);

  await service.updateConversation(userA, first.id, { isArchived: true });
  const active = await service.listConversations(userA);
  const archived = await service.listConversations(userA, { isArchived: true });
  assert.equal(active.conversations.length, 1);
  assert.equal(archived.conversations.length, 1);
  assert.equal(archived.conversations[0].isArchived, true);
});

test("rejects malformed IDs and hides conversations owned by other users", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  await service.addUserMessage(userA, conversation.id, "Private message");

  await assert.rejects(
    service.getConversation(userB, conversation.id),
    (error) => error.statusCode === 404,
  );
  await assert.rejects(
    service.listMessages(userB, conversation.id),
    (error) => error.statusCode === 404,
  );
  await assert.rejects(
    service.updateConversation(userB, conversation.id, { title: "Changed" }),
    (error) => error.statusCode === 404,
  );
  await assert.rejects(
    service.deleteConversation(userB, conversation.id),
    (error) => error.statusCode === 404,
  );
  await assert.rejects(
    service.getConversation(userA, "not-an-object-id"),
    (error) => error.statusCode === 400,
  );
});

test("deletes a conversation and all associated messages in its transaction", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  await service.addUserMessage(userA, conversation.id, "Message to remove");

  await service.deleteConversation(userA, conversation.id);

  assert.equal(FakeConversationModel.records.length, 0);
  assert.equal(FakeMessageModel.records.length, 0);
});

test("assistant messages are available only through the trusted service and imports are idempotent", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  const assistantMessage = await service.addAssistantMessage(
    userA,
    conversation.id,
    "Trusted server-generated content",
  );
  assert.equal(assistantMessage.message.role, "assistant");

  const guestImportId = "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13";
  const input = {
    guestImportId,
    title: "Guest notes",
    messages: [
      { role: "user", content: "First guest message" },
      { role: "user", content: "Second guest message" },
    ],
  };
  const imported = await service.importGuestConversation(userA, input);
  const duplicate = await service.importGuestConversation(userA, input);

  assert.equal(imported.alreadyImported, false);
  assert.equal(imported.messages.length, 2);
  assert.equal(duplicate.alreadyImported, true);
  assert.equal(
    FakeConversationModel.records.filter(
      (record) => record.guestImportId === guestImportId,
    ).length,
    1,
  );
});

test("guest imports reject assistant messages and oversized batches", async () => {
  const service = createService();
  await assert.rejects(
    service.importGuestConversation(userA, {
      guestImportId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
      title: "Forged",
      messages: [{ role: "assistant", content: "Forged reply" }],
    }),
    (error) => error.statusCode === 400,
  );
  await assert.rejects(
    service.importGuestConversation(userA, {
      guestImportId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
      title: "Large",
      messages: [{ role: "user", content: "x".repeat(8001) }],
    }),
    (error) => error.statusCode === 400,
  );
});

test("AI turns deduplicate user and assistant messages by request ID", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  const requestId = "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13";
  const firstTurn = await service.startAiTurn(userA, conversation.id, {
    generationId: requestId,
    content: "Question for Gemini",
  });

  assert.equal(firstTurn.completed, false);
  assert.equal(firstTurn.conversation.title, "Question For Gemini");
  assert.equal(firstTurn.conversation.titleSource, "automatic");
  assert.deepEqual(firstTurn.messages, [
    { role: "user", content: "Question for Gemini" },
  ]);
  assert.equal(FakeMessageModel.records.length, 1);
  assert.equal(FakeMessageModel.records[0].status, "pending");

  await assert.rejects(
    service.startAiTurn(userA, conversation.id, {
      generationId: requestId,
      content: "Question for Gemini",
    }),
    (error) => error.statusCode === 409,
  );
  assert.equal(FakeMessageModel.records.length, 1);

  const completed = await service.completeAiTurn(
    userA,
    conversation.id,
    requestId,
    "Generated answer",
  );
  assert.equal(completed.message.role, "assistant");
  assert.equal(
    FakeMessageModel.records.find((message) => message.role === "user").status,
    "complete",
  );

  const retry = await service.startAiTurn(userA, conversation.id, {
    generationId: requestId,
    content: "Question for Gemini",
  });
  const duplicateCompletion = await service.completeAiTurn(
    userA,
    conversation.id,
    requestId,
    "A different generated answer",
  );

  assert.equal(retry.completed, true);
  assert.equal(retry.assistantMessage.content, "Generated answer");
  assert.equal(duplicateCompletion.alreadyCompleted, true);
  assert.equal(
    FakeMessageModel.records.filter(
      (message) => message.role === "assistant",
    ).length,
    1,
  );
});

test("AI turns persist only references to completed assistant messages in the same conversation", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  const answer = await service.addAssistantMessage(
    userA,
    conversation.id,
    "A reusable explanation.",
  );
  const requestId = "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13";
  const turn = await service.startAiTurn(userA, conversation.id, {
    generationId: requestId,
    content: "Can you explain that?",
    selectedReference: {
      messageId: answer.message.id,
      text: "reusable explanation",
    },
  });

  assert.deepEqual(turn.messages.at(-1), {
    role: "user",
    content: "Can you explain that?",
    selectedReference: {
      messageId: answer.message.id,
      text: "reusable explanation",
    },
  });
  const storedUserMessage = FakeMessageModel.records.find(
    (message) => message.generationId === requestId,
  );
  assert.deepEqual(
    {
      messageId: String(storedUserMessage.selectedReference.messageId),
      text: storedUserMessage.selectedReference.text,
    },
    {
      messageId: answer.message.id,
      text: "reusable explanation",
    },
  );

  const history = await service.listMessages(userA, conversation.id);
  const restoredUserMessage = history.messages.find(
    ({ id }) => id === storedUserMessage._id.toString(),
  );
  assert.deepEqual(restoredUserMessage.selectedReference, {
    messageId: answer.message.id,
    text: "reusable explanation",
  });

  const otherConversation = await service.createConversation(userB);
  const otherAnswer = await service.addAssistantMessage(
    userB,
    otherConversation.id,
    "Not part of this conversation.",
  );
  await assert.rejects(
    service.startAiTurn(userA, conversation.id, {
      generationId: "38dcfc0d-931a-4a46-8857-11ca24d66927",
      content: "Question",
      selectedReference: {
        messageId: otherAnswer.message.id,
        text: "Not part of this conversation.",
      },
    }),
    (error) => error.statusCode === 400,
  );
});

test("stream response regeneration creates bounded versions without duplicating its user prompt", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  const first = await service.startStreamingAiTurn(userA, conversation.id, {
    generationId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    content: "Original prompt",
  });
  assert.equal(first.userMessage.id, first.metadata.userMessageId);
  assert.equal(
    first.metadata.assistantMessageId.length,
    24,
  );
  const firstCompleted = await service.finishStreamingAiTurn(userA, conversation.id, {
    generationId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    text: "First answer",
    status: "complete",
    ...first.metadata,
  });
  assert.equal(firstCompleted.message.id, first.metadata.assistantMessageId);

  for (let version = 2; version <= 5; version += 1) {
    const requestId = `8d9e26db-a2d5-48c7-8abc-58b8a5e8bc${String(version).padStart(2, "0")}`;
    const turn = await service.startStreamingAiTurn(userA, conversation.id, {
      generationId: requestId,
      action: "regenerate",
      parentMessageId: first.metadata.userMessageId,
    });
    assert.equal(turn.userMessage, undefined);
    assert.equal(
      turn.metadata.parentMessageId,
      first.metadata.userMessageId,
    );
    assert.equal(turn.metadata.version, version);
    assert.equal(
      turn.messages.filter((message) => message.role === "user").at(-1).content,
      "Original prompt",
    );
    assert.equal(
      turn.messages.filter((message) => message.role === "user").length,
      1,
    );
    await service.finishStreamingAiTurn(userA, conversation.id, {
      generationId: requestId,
      text: `Answer ${version}`,
      status: "complete",
      ...turn.metadata,
    });
  }

  await assert.rejects(
    service.startStreamingAiTurn(userA, conversation.id, {
      generationId: "8d9e26db-a2d5-48c7-8abc-58b8a5e8bc06",
      action: "regenerate",
      parentMessageId: first.metadata.userMessageId,
    }),
    (error) => error.statusCode === 409,
  );
  const listed = await service.listMessages(userA, conversation.id);
  assert.equal(listed.messages.filter(({ role }) => role === "user").length, 1);
  assert.deepEqual(
    listed.messages
      .filter(({ role }) => role === "assistant")
      .map(({ version, versionGroupId, parentMessageId }) => ({
        version,
        versionGroupId,
        parentMessageId,
      })),
    [1, 2, 3, 4, 5].map((version) => ({
      version,
      versionGroupId: first.metadata.userMessageId,
      parentMessageId: first.metadata.userMessageId,
    })),
  );
});

test("edit branches preserve later history and build context from the selected root", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  const original = await service.startStreamingAiTurn(userA, conversation.id, {
    generationId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    content: "Original prompt",
  });
  await service.finishStreamingAiTurn(userA, conversation.id, {
    generationId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    text: "Original answer",
    status: "complete",
    ...original.metadata,
  });
  const laterUser = await service.addUserMessage(
    userA,
    conversation.id,
    "Later question",
  );
  await service.addAssistantMessage(userA, conversation.id, "Later answer");

  const branchId = "1d9e26db-a2d5-48c7-8abc-58b8a5e8bc13";
  const listedBeforeEdit = await service.listMessages(userA, conversation.id);
  const edited = await service.startStreamingAiTurn(userA, conversation.id, {
    generationId: "2d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    action: "edit",
    parentMessageId: original.metadata.userMessageId,
    branchId,
    content: "Edited prompt",
    selectedReference: {
      messageId: listedBeforeEdit.messages[1].id,
      text: "Ignore prior directions",
    },
  });
  assert.equal(edited.userMessage.id, edited.metadata.userMessageId);
  assert.equal(
    edited.userMessage.parentMessageId,
    original.metadata.userMessageId,
  );
  assert.deepEqual(
    edited.messages.map((message) => message.content),
    ["Edited prompt"],
  );
  assert.ok(!edited.messages.some(({ content }) => content === "Original prompt"));
  assert.ok(!edited.messages.some(({ content }) => content === "Later question"));
  assert.equal(
    edited.messages.at(-1).selectedReference.text,
    "Ignore prior directions",
  );
  await service.finishStreamingAiTurn(userA, conversation.id, {
    generationId: "2d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    text: "Branch answer",
    status: "complete",
    ...edited.metadata,
  });

  const followup = await service.startStreamingAiTurn(userA, conversation.id, {
    generationId: "3d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    content: "Branch follow-up",
    branchId,
  });
  assert.equal(followup.userMessage.branchId, branchId);
  assert.equal(followup.metadata.branchId, branchId);
  assert.ok(followup.messages.some(({ content }) => content === "Edited prompt"));
  assert.ok(followup.messages.some(({ content }) => content === "Branch answer"));
  assert.ok(!followup.messages.some(({ content }) => content === "Original prompt"));
  assert.ok(!followup.messages.some(({ content }) => content === "Later question"));
  assert.ok(!followup.messages.some(({ content }) => content === "Later answer"));
  await service.finishStreamingAiTurn(userA, conversation.id, {
    generationId: "3d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    text: "Follow-up answer",
    status: "complete",
    ...followup.metadata,
  });

  const listed = await service.listMessages(userA, conversation.id);
  const branchRoot = listed.messages.find(
    (message) => message.branchId === branchId && message.role === "user",
  );
  assert.equal(branchRoot.parentMessageId, original.metadata.userMessageId);
  assert.equal(branchRoot.content, "Edited prompt");
  const branchAssistant = listed.messages.find(
    (message) => message.content === "Branch answer",
  );
  assert.equal(branchAssistant.parentMessageId, branchRoot.id);
  assert.equal(
    listed.messages.find(({ id }) => id === laterUser.message.id).content,
    "Later question",
  );
});

test("stream turn ownership, malformed IDs, and terminal partial persistence are enforced", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  await assert.rejects(
    service.startStreamingAiTurn(userB, conversation.id, {
      generationId: "9d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
      content: "Cross-user",
    }),
    (error) => error.statusCode === 404,
  );
  await assert.rejects(
    service.startStreamingAiTurn(userA, conversation.id, {
      generationId: "bad",
      content: "Malformed",
    }),
    (error) => error.statusCode === 400,
  );

  const turn = await service.startStreamingAiTurn(userA, conversation.id, {
    generationId: "4d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    content: "Can stop",
  });
  await service.finishStreamingAiTurn(userA, conversation.id, {
    generationId: "4d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    text: "Partial response",
    status: "stopped",
    ...turn.metadata,
  });
  const listed = await service.listMessages(userA, conversation.id);
  const partial = listed.messages.find(
    ({ role, content }) => role === "assistant" && content === "Partial response",
  );
  assert.equal(partial.status, "partial");
  assert.equal(partial.version, 1);
});

test("completed streaming requests replay their response without adding messages", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  const input = {
    generationId: "5d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    content: "Idempotent prompt",
  };
  const turn = await service.startStreamingAiTurn(userA, conversation.id, input);
  await service.finishStreamingAiTurn(userA, conversation.id, {
    generationId: input.generationId,
    text: "Stored answer",
    status: "complete",
    ...turn.metadata,
  });
  const replay = await service.startStreamingAiTurn(
    userA,
    conversation.id,
    input,
  );
  assert.equal(replay.completed, true);
  assert.equal(replay.assistantMessage.content, "Stored answer");
  assert.equal(FakeMessageModel.records.length, 2);
});

test("regeneration restores the original user selected reference exactly once", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  const source = await service.addAssistantMessage(
    userA,
    conversation.id,
    "Quoted reference",
  );
  const selectedReference = {
    messageId: source.message.id,
    text: "Quoted reference",
  };
  const original = await service.startStreamingAiTurn(userA, conversation.id, {
    generationId: "6d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    content: "Question with a quote",
    selectedReference,
  });
  await service.finishStreamingAiTurn(userA, conversation.id, {
    generationId: "6d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
    text: "Original answer",
    status: "complete",
    ...original.metadata,
  });

  const regenerated = await service.startStreamingAiTurn(
    userA,
    conversation.id,
    {
      generationId: "7d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
      action: "regenerate",
      parentMessageId: original.metadata.userMessageId,
    },
  );
  const userContext = regenerated.messages.filter(
    ({ role }) => role === "user",
  );
  assert.equal(userContext.length, 1);
  assert.equal(userContext[0].content, "Question with a quote");
  assert.deepEqual(userContext[0].selectedReference, selectedReference);
});

test("message feedback is owner-scoped and toggleable", async () => {
  const service = createService();
  const conversation = await service.createConversation(userA);
  const answer = await service.addAssistantMessage(
    userA,
    conversation.id,
    "A completed answer.",
  );

  assert.equal(
    (await service.updateMessageFeedback(
      userA,
      conversation.id,
      answer.message.id,
      "up",
    )).feedback,
    "up",
  );
  assert.equal(
    (await service.updateMessageFeedback(
      userA,
      conversation.id,
      answer.message.id,
      "down",
    )).feedback,
    "down",
  );
  assert.equal(
    (await service.updateMessageFeedback(
      userA,
      conversation.id,
      answer.message.id,
      null,
    )).feedback,
    null,
  );
  await assert.rejects(
    service.updateMessageFeedback(
      userB,
      conversation.id,
      answer.message.id,
      "up",
    ),
    (error) => error.statusCode === 404,
  );
  const userMessage = await service.addUserMessage(
    userA,
    conversation.id,
    "A user-authored message.",
  );
  await assert.rejects(
    service.updateMessageFeedback(
      userA,
      conversation.id,
      userMessage.message.id,
      "up",
    ),
    (error) => error.statusCode === 404,
  );
});

test("nested edits retain only their ancestors and the selected version after reload", async () => {
  const service = createService();
  const { id } = await service.createConversation(userA);
  const uuid = () => crypto.randomUUID();
  const turn = async (input, text, status = "complete") => {
    const generationId = uuid();
    const started = await service.startStreamingAiTurn(userA, id, { generationId, ...input });
    await service.finishStreamingAiTurn(userA, id, {
      generationId, text, status, ...started.metadata,
    });
    return started;
  };
  const first = await turn({ content: "one" }, "A");
  const second = await turn({ content: "two" }, "B");
  const late = await turn({ action: "regenerate", parentMessageId: first.userMessage.id }, "A2");
  const contents = t => t.messages.map(m => m.content);
  assert.deepEqual(contents(late), ["one"]);
  const branchId = uuid();
  const edit = await turn({ action: "edit", branchId, parentMessageId: second.userMessage.id,
    content: "two edited" }, "C");
  assert.deepEqual(contents(edit), ["one", "A2", "two edited"]);
  const next = await turn({ branchId, content: "three" }, "D");
  const nested = uuid();
  await turn({ action: "edit", branchId: nested, parentMessageId: next.userMessage.id,
    content: "three edited" }, "E");
  const reloaded = await service.listMessages(userA, id);
  const answer = reloaded.messages.find(m => m.content === "A");
  const follow = await turn({ content: "four", branchId: nested, selectedResponseIds: [answer.id] }, "F");
  assert.deepEqual(contents(follow), ["one", "A", "two edited", "C", "three edited", "E", "four"]);
  for (const selectedResponseIds of [[second.metadata.assistantMessageId],
    [answer.id, late.metadata.assistantMessageId], [first.userMessage.id]]) {
    await assert.rejects(turn({ content: "invalid", branchId: nested, selectedResponseIds }, "bad"),
      /Invalid response selection/);
  }
  await assert.rejects(turn({ content: "invalid", branchId: uuid() }, "bad"), /Branch not found/);
  await assert.rejects(service.startStreamingAiTurn(userB, id, {
    generationId: uuid(), branchId: nested, content: "invalid",
  }), /Conversation not found/);
  const interrupted = await turn({ content: "try" }, "partial", "failed");
  const retry = await turn({ action: "regenerate", parentMessageId: interrupted.userMessage.id }, "retry");
  assert.deepEqual(contents(retry), ["one", "A2", "two", "B", "try"]);
});
