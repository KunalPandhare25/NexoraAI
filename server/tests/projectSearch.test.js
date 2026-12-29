import test from "node:test";
import { once } from "node:events";
import { createApp } from "../src/app.js";
import { createProjectService } from "../src/services/project.service.js";
import assert from "node:assert/strict";
import { parseProjectSearch, searchProject } from "../src/services/projectSearch.js";
import { createProjectFileService } from "../src/services/projectFiles.service.js";

const userId = "a".repeat(24), projectId = "b".repeat(24);
const owner = { userId, projectId };
const date = day => new Date(Date.UTC(2026, 0, day));

function model(rows) {
  function matches(row, filter) {
    return Object.entries(filter).every(([key, v]) => {
      if (v.$in) return v.$in.includes(row[key]);
      if (v.$regex) return new RegExp(v.$regex, v.$options).test(row[key]);
      if (v.$gte || v.$lt) return (!v.$gte || row[key] >= v.$gte) && (!v.$lt || row[key] < v.$lt);
      return row[key] === v;
    });
  }
  function find(filter, single) {
    const found = rows.filter(row => matches(row, filter));
    let n = Infinity;
    return {
      maxTimeMS(ms) { assert.ok(ms > 0 && ms <= 3500); return this; },
      sort() { return this; }, hint() { return this; },
      limit(size) { n = size; return this; },
      lean: () => single ? found[0] : found.slice(0,n),
    };
  }
  return { find: filter => find(filter, false), findOne: filter => find(filter, true) };
}

function fixture() {
  const current = { ...owner, _id: "chat", title: "Lumen", isArchived: false,
    excludedFromProjectMemory: true, updatedAt: date(1) };
  const chats = [current, { ...current, _id: "past", isArchived: true, title: "Old Lumen" },
    { ...current, _id: "other", projectId: "elsewhere", title: "Lumen secret" },
    { ...current, _id: "foreign", userId: "bob", title: "Lumen secret" }];
  const message = { conversationId: "chat", createdAt: date(2), role: "user", content: "Ask Lumen", _id: "u" };
  const messages = [message, { ...message, _id: "ai", role: "assistant", content: "LUMEN reply", createdAt: date(3) },
    ...["other", "foreign"].map(id => ({ ...message, _id: id, conversationId: id, content: "Lumen secret" }))];
  const mark = { userId, conversationId: "chat", messageId: "ai", _id: "saved", note: "Remember Lumen", createdAt: date(4) };
  const file = { ...owner, _id: "f", status: "ready", originalName: "Lumen.txt", createdAt: date(5), path: "secret" };
  const files = [file, { ...file, _id: "wrong", userId: "bob", originalName: "Lumen secret" }];
  const chunk = { ...owner, fileId: "f", _id: "c", chunkIndex: 8, content: "See Lumen [.*]", pageNumber: 4, section: "Overview" };
  const models = {
    Projects: model([{ userId, _id: projectId, memoryEnabled: false }]),
    Chats: model(chats), Messages: model(messages),
    Bookmarks: model([mark, { ...mark, userId: "bob", note: "Lumen secret" },
      { ...mark, messageId: "other", note: "Lumen secret" }]),
    Files: model(files), Chunks: model([chunk, { ...chunk, fileId: "deleted", content: "Lumen secret" },
      { ...chunk, projectId: "other", content: "Lumen secret" }]),
  };
  return { models, files, search: options => searchProject(userId, projectId, { q: "lUmEn", ...options }, models) };
}

test("manual project search isolates owners and includes excluded chats, files, saved notes and chunks", async () => {
  const { search, models, files } = fixture();
  const result = await search();
  assert.equal(result.results[0].id, "chat");
  assert.deepEqual(result.counts, { conversations: 2, messages: 2, files: 1, knowledge: 1, bookmarks: 1 });
  assert.doesNotMatch(JSON.stringify(result), /secret|excludedFromProjectMemory/);
  assert.deepEqual((await search({ type: "messages" })).results.map(hit => hit.role), ["assistant","user"]);
  assert.equal((await search({ type: "bookmarks", q: "remember" })).results[0].messageId, "ai");
  assert.equal((await search({ type: "bookmarks", q: "reply" })).results[0].note, "Remember Lumen");
  const [hit] = (await search({ type: "knowledge", q: "[.*]" })).results;
  assert.deepEqual([hit.fileId, hit.pageNumber, hit.section, hit.chunkIndex], ["f", 4, "Overview", 8]);
  assert.equal((await search({ type: "knowledge", q: "^.*$" })).results.length, 0);
  files.shift();
  assert.deepEqual((await search({ type: "knowledge" })).results, []);
  await assert.rejects(searchProject("bob", projectId, { q: "Lumen" }, models), { statusCode: 404 });
  await assert.rejects(searchProject(userId, userId, { q: "Lumen" }, models), { statusCode: 404 });
});

test("filters, UTC dates, sorting, pagination and bounded coverage", async () => {
  const { search, models } = fixture();
  assert.equal((await search({ filter: "archived", type: "conversations" })).results[0].id, "past");
  assert.equal((await search({ filter: "active", type: "conversations" })).results.length, 1);
  assert.deepEqual((await search({ from: "2026-01-02", to: "2026-01-02" })).results.map(r => r.id), ["u"]);
  const first = await search({ sort: "recent", page: 1, limit: 2 });
  assert.deepEqual(first.results.map(hit => hit.type), ["knowledge", "files"]);
  const page = await search({ sort: "recent", page: 2, limit: 2 });
  assert.equal(page.results[0].id, "saved");
  assert.equal(page.pagination.hasNextPage, true);
  models.Messages = model(Array.from({ length: 1005 }, (_, i) => ({ _id: String(i), content: "Lumen",
    createdAt: date(1), conversationId: "chat", role: "user" })));
  const bounded = await search({ type: "messages" });
  assert.equal(bounded.truncated, true);
  assert.equal(bounded.pagination.total, 200);
  assert.equal(bounded.results.length, 20);
  models.Chats.find = () => ({ sort() { return this; }, limit() { return this; },
    maxTimeMS() { throw Object.assign(new Error("timeout"), { code: 50 }); } });
  await assert.rejects(search({ type: "messages" }), { statusCode: 503 });
});

test("rejects invalid options and Mongo operators", () => {
  for (const fields of [{ q: " " }, { q: "a".repeat(101) }, { q: { $ne: null } }, { userId },
    { type: "unknown" }, { filter: false }, { sort: 1 }, { limit: 21 }, { page: "2" }, { page: 201 },
    { from: "2026-02-30" }, { from: "2026-01-03", to: "2026-01-01" }, { $where: "true" }])
    assert.equal(parseProjectSearch({ q: "x", ...fields }), null);
});

test("chunk preview verifies exact file, project and passage", async () => {
  const { models } = fixture();
  const service = createProjectFileService({ ...models, Files: { findOne: () => ({ status: "ready", _id: "f" }) } });
  assert.equal((await service.get(owner, "f", "8")).pageNumber, 4);
  await assert.rejects(service.get(owner, "f", "7"), { status: 404 });
  await assert.rejects(service.get(owner, "f", { $ne: 8 }), { status: 400 });
});

test("authenticated HTTP project results are private and scoped", async t => {
  const { models } = fixture();
  const app = createApp({ projectService: createProjectService(models),
    service: { authenticateAccessToken: async token => ({ id: token }) } });
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/api/projects/" + projectId + "/search";
  const request = token => fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ q: "Lumen", type: "bookmarks" }),
  });
  assert.equal((await request("c".repeat(24))).status, 404);
  const response = await request(userId);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const { data } = await response.json();
  assert.equal(data.results.length, 1);
  assert.equal(data.results[0].note, "Remember Lumen");
});
