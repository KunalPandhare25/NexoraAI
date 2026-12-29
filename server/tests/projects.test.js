import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../src/app.js";
import rateLimitMiddleware from "../src/middleware/rateLimit.middleware.js";
import Project from "../src/models/Project.js";
import Conversation from "../src/models/Conversation.js";
import { createProjectService } from "../src/services/project.service.js";
import { createConversationService } from "../src/services/conversation.service.js";

const users = { alice: "a".repeat(24), bob: "b".repeat(24) };
const matches = (row, filter) => Object.entries(filter).every(([key, value]) => {
  if (key === "$or") return value.some(option => matches(row, option));
  if (value?.$in) return value.$in.includes(String(row[key]));
  if (value?.$regex) return new RegExp(value.$regex, "i").test(row[key]);
  if (value == null) return row[key] == null;
  return String(row[key]) === String(value);
});

function query(rows) {
  let skip = 0;
  return {
    sort() { return this; },
    skip(n) { skip = n; return this; },
    limit(n) {
      const page = rows.slice(skip, skip + n);
      return Object.assign(page, { lean: () => page });
    },
  };
}

async function fixture(t) {
  // Each fixture runs an independent app but shares the module-level memory store.
  await rateLimitMiddleware.resetKey("127.0.0.1");
  const projects = [], chats = [];
  const session = { id: 1 };
  let aggregates = 0;
  // Serialize commits in the fixture. Production uses the driver's transaction retries.
  let tail = Promise.resolve();
  const transaction = fn => {
    const result = tail.then(() => fn(session));
    tail = result.catch(() => {});
    return result;
  };
  function unique(row) {
    if (projects.some(p => p !== row && String(row._id) !== String(p._id) &&
      String(p.userId) === String(row.userId) && p.nameKey === row.nameKey))
      throw Object.assign(new Error("duplicate"), { code: 11000 });
  }
  const Projects = {
    async create(fields) {
      const doc = new Project(fields);
      await doc.validate();
      const project = doc.toObject();
      unique(project);
      projects.unshift(project);
      return project;
    },
    find(filter) { return query(projects.filter(row => matches(row, filter))); },
    findOne(filter) { return projects.find(row => matches(row, filter)); },
    exists(filter) { return Boolean(this.findOne(filter)); },
    findOneAndUpdate(filter, update, options) {
      if (update.$inc) assert.equal(options.session, session);
      const row = this.findOne(filter);
      if (!row) return null;
      unique({ ...row, ...update.$set });
      return Object.assign(row, update.$set);
    },
    deleteOne(filter, options) {
      assert.equal(options.session, session);
      const index = projects.findIndex(row => matches(row, filter));
      if (index < 0) return { deletedCount: 0 };
      projects.splice(index, 1);
      return { deletedCount: 1 };
    },
  };
  const Chats = {
    async create(fields, options) {
      if (Array.isArray(fields)) {
        assert.equal(options.session, session);
        return [await this.create(fields[0])];
      }
      const row = new Conversation(fields).toObject();
      chats.push(row);
      return row;
    },
    find(filter) { return query(chats.filter(row => matches(row, filter))); },
    findOne(filter) { return chats.find(row => matches(row, filter)); },
    findOneAndUpdate(filter, update, options) {
      assert.equal(options.session, session);
      assert.equal(options.timestamps, false);
      assert.deepEqual(Object.keys(update.$set), ["projectId"]);
      const chat = this.findOne(filter);
      return chat && Object.assign(chat, update.$set);
    },
    countDocuments(filter) { return chats.filter(row => matches(row, filter)).length; },
    aggregate([{ $match }]) {
      aggregates++;
      return $match.projectId.$in.map(_id => ({
        _id, count: this.countDocuments({ userId: $match.userId, projectId: _id }),
      }));
    },
    updateMany(filter, update, options) {
      assert.equal(options.session, session);
      assert.equal(options.timestamps, false);
      if ("excludedFromProjectMemory" in update.$set) {
        const rows = chats.filter(row => matches(row, filter));
        rows.forEach(row => Object.assign(row, update.$set));
        return { matchedCount: rows.length };
      }
      assert.deepEqual(update, { $set: { projectId: null } });
      chats.filter(row => matches(row, filter)).forEach(row => Object.assign(row, update.$set));
    },
  };
  const conversations = createConversationService({
    ProjectModel: Projects, ConversationModel: Chats, withTransaction: transaction,
  });
  const cleanup = [];
  const removal = collection => ({ deleteMany(filter, options) {
    assert.equal(options.session, session);
    cleanup.push({ collection, ...filter });
  } });
  const projectService = createProjectService({ Projects, Chats, conversations, transaction,
    Files: removal("files"), Chunks: removal("chunks") });
  const app = createApp({ projectService, conversationService: conversations, service: {
    authenticateAccessToken: async token => ({ id: users[token] }),
  } });
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  async function request(path, method = "GET", body, user = "alice", status = 200) {
    const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/" + path, {
      method, headers: { "Content-Type": "application/json", ...(user && { Authorization: "Bearer " + user }) },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, status, method + " " + path);
    if (status !== 204) return (await response.json()).data;
  }
  const create = async (name, user = "alice") =>
    (await request("projects", "POST", { name }, user, 201)).project;
  return { request, create, chats, conversations, cleanup, aggregateCalls: () => aggregates };
}

test("owner-only project instructions persist, toggle independently and never appear in lists", async t => {
  const { create, request } = await fixture(t);
  const project = await create("Private");
  const path = "projects/" + project.id;
  const settings = path + "/instructions";
  const read = async () => (await request(path)).project;
  assert.equal((await read()).customInstructions, "");
  assert.equal((await read()).instructionsEnabled, true);
  const text = "Use short paragraphs.\n日本語";
  await request(settings, "PATCH", { customInstructions: text });
  assert.equal((await read()).customInstructions, text);
  await request(settings, "PATCH", { instructionsEnabled: false });
  assert.equal((await read()).customInstructions, text);
  assert.equal((await read()).instructionsEnabled, false);
  const maximum = "界".repeat(4000);
  await request(settings, "PATCH", { customInstructions: maximum, instructionsEnabled: true });
  assert.equal((await read()).customInstructions, maximum);
  assert.equal((await read()).instructionsEnabled, true);
  assert.ok(!("customInstructions" in (await request("projects")).projects[0]));
  await request(path, "GET", undefined, "bob", 404);
  await request(settings, "PATCH", { customInstructions: "other" }, "bob", 404);
  await request(settings, "PATCH", { instructionsEnabled: true }, null, 401);
  await request(path, "PATCH", { customInstructions: "bypass" }, "alice", 400);
  for (const input of [{}, { customInstructions: null }, { customInstructions: 123 },
    { customInstructions: maximum + "a" }, { customInstructions: { $set: "test" } },
    { instructionsEnabled: "false" }, { userId: users.bob }])
    await request(settings, "PATCH", input, "alice", 400);
  assert.equal((await read()).customInstructions, maximum);
  await request(settings, "PATCH", { customInstructions: "" });
  assert.equal((await read()).customInstructions, "");
});

test("moves update membership and counts without recreating pinned or archived chat records", async t => {
  const { create, request, chats, conversations } = await fixture(t);
  const a = await create("Alpha"), b = await create("Beta");
  for (const archived of [false, true]) {
    const { conversation } = await request("conversations", "POST", { title: "Notes" }, "alice", 201);
    const row = chats.at(-1);
    Object.assign(row, archived ? { isArchived: true, archivedAt: new Date() }
      : { isPinned: true, pinnedAt: new Date() });
    const before = { ...row };
    const path = "conversations/" + conversation.id + "/project";
    for (const projectId of [a.id, a.id, b.id, null]) {
      const moved = (await request(path, "PATCH", { projectId })).conversation;
      assert.equal(moved.id, conversation.id);
      assert.equal(moved.projectId, projectId);
      assert.deepEqual(row, { ...before, projectId });
      const { projects } = await request("projects");
      for (const p of projects) assert.equal(p.conversationCount, Number(p.id === projectId));
    }
    await assert.rejects(conversations.moveProject(users.alice, conversation.id, a.id, b.id), { statusCode: 409 });
  }
  assert.equal(chats.length, 2);
});

test("moves require valid IDs, authenticated owner and an owned destination", async t => {
  const { create, request, chats } = await fixture(t);
  const mine = await create("Mine"), foreign = await create("Private", "bob");
  const { conversation } = await request("conversations", "POST", {}, "alice", 201);
  const path = "conversations/" + conversation.id + "/project";
  for (const input of [{}, { projectId: 0 }, { projectId: "invalid" }, { projectId: {} },
    { projectId: null, title: "change" }]) await request(path, "PATCH", input, "alice", 400);
  await request("conversations/invalid/project", "PATCH", { projectId: null }, "alice", 400);
  await request(path, "PATCH", { projectId: mine.id }, null, 401);
  await request(path, "PATCH", { projectId: foreign.id }, "alice", 404);
  await request(path, "PATCH", { projectId: foreign.id }, "bob", 404);
  await request(path, "PATCH", { projectId: "0".repeat(24) }, "alice", 404);
  assert.equal(chats[0].projectId, null);
});

test("both commit orders of project deletion and move leave no orphan", async t => {
  const { create, request, conversations, chats } = await fixture(t);
  const { conversation } = await request("conversations", "POST", {}, "alice", 201);
  const a = await create("First");
  await Promise.all([
    conversations.moveProject(users.alice, conversation.id, a.id),
    request("projects/" + a.id, "DELETE", undefined, "alice", 204),
  ]);
  assert.equal(chats[0].projectId, null);
  const b = await create("Second");
  await request("projects/" + b.id, "DELETE", undefined, "alice", 204);
  await assert.rejects(conversations.moveProject(users.alice, conversation.id, b.id), { statusCode: 404 });
  assert.equal(chats[0].projectId, null);
});

test("project fields, normalization, edit conflicts and owner-scoped uniqueness", async t => {
  const { request, create } = await fixture(t);
  assert.ok(Project.schema.indexes().some(([fields, options]) => options.unique && fields.nameKey && fields.userId));
  assert.equal(new Conversation().projectId, null);
  const first = await create("  My   Folder  ");
  assert.equal(first.name, "My Folder");
  assert.equal(first.conversationCount, 0);
  assert.ok(!("nameKey" in first) && !("userId" in first));
  await request("projects", "POST", { name: "MY folder" }, "alice", 409);
  await create("my folder", "bob");
  const other = await create("Notes");
  await request("projects/" + other.id, "PATCH", { name: "my folder" }, "alice", 409);
  const fields = { name: "研究 🧪", icon: "book", color: "rose", description: "Saved notes" };
  const { project } = await request("projects/" + first.id, "PATCH", fields);
  assert.deepEqual(project, { ...first, ...fields });
  await request("projects", "POST", { name: fields.name }, "alice", 409);
  const page = await request("projects?limit=1");
  assert.equal(page.projects.length, 1);
  assert.equal(page.pagination.hasNextPage, true);
  assert.equal((await request("projects", "GET", undefined, "bob")).projects.length, 1);
});

test("rejects invalid project input, unauthorized access and foreign associations", async t => {
  const { request, create, chats } = await fixture(t);
  await request("projects", "GET", undefined, null, 401);
  await request("projects/bad", "GET", undefined, "alice", 400);
  await request("projects?limit=100000", "GET", undefined, "alice", 400);
  for (const values of [{ name: " " }, { name: "a".repeat(81) }, { description: "a".repeat(501) },
    { name: { $gt: "" } }, { icon: "script" }, { color: "url()" }, { userId: users.bob }])
    await request("projects", "POST", { name: "Name", ...values }, "alice", 400);
  const { id } = await create("Private");
  for (const [method, body] of [["PATCH", { name: "changed" }], ["GET"], ["DELETE"]])
    await request("projects/" + id, method, body, "bob", 404);
  await request("projects/" + id + "/conversations", "GET", undefined, "bob", 404);
  await request("conversations", "POST", { projectId: id }, "bob", 404);
  await request("conversations", "POST", { projectId: "bad" }, "alice", 400);
  await request("conversations/" + id, "PATCH", { projectId: id }, "alice", 400);
  assert.equal(chats.length, 0);
});

test("project pagination, title search, counts, global pins, archives and legacy general history", async t => {
  const { request, create, chats, aggregateCalls } = await fixture(t);
  const { id } = await create("Work");
  await create("Empty");
  for (const title of ["Plan", "Plan 2", "Draft", "Archive"]) {
    const { conversation } = await request("conversations", "POST", { projectId: id, title }, "alice", 201);
    assert.equal(conversation.projectId, id);
  }
  chats[0].isPinned = true;
  chats[3].isArchived = true;
  const general = await request("conversations", "POST", {}, "alice", 201);
  assert.equal(general.conversation.projectId, null);
  delete chats[4].projectId;
  const listed = await request("projects");
  assert.deepEqual(listed.projects.map(p => p.conversationCount), [0, 4]);
  assert.equal(aggregateCalls(), 1);
  assert.equal((await request("projects/" + id)).project.conversationCount, 4);
  const path = "projects/" + id + "/conversations";
  const page = await request(path + "?page=2&limit=2");
  assert.equal(page.pagination.total, 3);
  assert.equal(page.conversations[0].title, "Draft");
  assert.equal((await request(path + "?search=plan")).pagination.total, 2);
  assert.equal((await request(path + "?isArchived=true")).pagination.total, 1);
  assert.deepEqual((await request("conversations?sidebar=true")).conversations.map(c => c.title), ["Plan", "New conversation"]);
  assert.equal((await request("conversations")).pagination.total, 4);
});

test("deleting a project detaches only its chats and preserves pins, archives, message, bookmark and share references", async t => {
  const { request, create, chats, cleanup } = await fixture(t);
  const { id } = await create("Remove");
  const other = await create("Keep");
  for (const projectId of [id, id, other.id])
    await request("conversations", "POST", { projectId }, "alice", 201);
  chats[0].isPinned = true;
  chats[0].pinnedAt = new Date();
  chats[1].isArchived = true;
  chats[1].archivedAt = new Date();
  const before = chats.map(row => ({ ...row }));
  const references = ["share", "bookmark", "message"].map(kind => ({ kind, conversationId: chats[0]._id }));
  await request("projects/" + id, "DELETE", undefined, "alice", 204);
  assert.deepEqual(cleanup, ["files", "chunks"].map(collection => ({ collection, userId: users.alice, projectId: id })));
  assert.deepEqual(chats, before.map((row, index) => index === 2 ? row : { ...row, projectId: null }));
  assert.ok(references.every(ref => chats.some(chat => chat._id === ref.conversationId)));
  await request("projects/" + id, "GET", undefined, "alice", 404);
  assert.equal((await request("conversations?sidebar=true&isArchived=true")).pagination.total, 1);
});

test("project memory defaults off and only owners can change settings and exclusions", async t => {
  const { create, request, conversations } = await fixture(t);
  const { id } = await create("Memory");
  const path = "projects/" + id;
  const settings = path + "/memory";
  const chat = await conversations.createConversation(users.alice, { projectId: id });
  assert.equal(chat.excludedFromProjectMemory, false);
  assert.equal((await request(path)).project.memoryEnabled, false);
  await request(settings, "PATCH", { memoryEnabled: true }, null, 401);
  await request(settings, "PATCH", { memoryEnabled: true }, "bob", 404);
  await request(settings, "PATCH", { memoryEnabled: "false" }, "alice", 400);
  await request(settings, "PATCH", { changes: [{ id: chat.id, excluded: 1 }] }, "alice", 400);
  for (const enabled of [true, false]) {
    await request(settings, "PATCH", { memoryEnabled: enabled, changes: [{ id: chat.id, excluded: enabled }] });
    assert.equal((await request(path)).project.memoryEnabled, enabled);
    assert.equal((await request(path + "/conversations")).conversations[0].excludedFromProjectMemory, enabled);
  }
});

test("project search endpoint requires authentication and valid parameters", async t => {
  const { create, request } = await fixture(t);
  const path = "projects/" + (await create("Search")).id + "/search";
  await request(path, "POST", { q: "test" }, null, 401);
  await request(path, "POST", { q: { $regex: ".*" } }, "alice", 400);
});
