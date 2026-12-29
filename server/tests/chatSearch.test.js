import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createApp } from "../src/app.js";
import { parseSearch, searchGroups } from "../../shared/chatSearch.mjs";
import { searchOwnedChats } from "../src/services/chatSearch.js";

const chats = [
  { id: "a", title: "Budget", isPinned: true, updatedAt: "2026-01-02T23:59:59Z", messages: [
    { id: "1", role: "user", content: "Plan my BUDGET" },
    { id: "2", role: "assistant", content: "The budget is [.*]+ affordable" },
    { id: "3", role: "user", content: "", attachments: [{ name: "budget.csv" }] },
  ] },
  { id: "b", title: "Old", isArchived: true, updatedAt: "2026-02-01", messages: [
    { id: "4", role: "assistant", content: "Budget summary" },
  ] },
  { id: "c", title: "Budget 2026", updatedAt: "2026-01-01", messages: [] },
];
const search = input => searchGroups(chats, parseSearch({ q: "budget", ...input }));
const ids = input => search(input).results.map(row => row.conversationId);

test("search groups title, user, AI and metadata-only filename hits with message IDs", () => {
  const group = search({ q: "BuDgEt" }).results[0];
  assert.equal(group.title, "Budget");
  assert.deepEqual(group.matches.map(m => [m.matchType, m.messageId]), [
    ["title", null], ["user", "1"], ["assistant", "2"], ["attachment", "3"],
  ]);
  assert.equal(search({ q: ".CSV" }).results[0].matches[0].preview, "budget.csv");
  assert.deepEqual(ids({ q: "[.*]+" }), ["a"]);
  assert.deepEqual(ids({ q: ".*unrelated" }), []);
});

test("filters, inclusive UTC dates, relevance, recent ordering and pagination", () => {
  assert.deepEqual(ids({ filter: "active" }), ["a", "c"]);
  assert.deepEqual(ids({ filter: "pinned" }), ["a"]);
  assert.deepEqual(ids({ filter: "archived" }), ["b"]);
  assert.deepEqual(ids({ from: "2026-01-02", to: "2026-01-02" }), ["a"]);
  assert.deepEqual(ids({ sort: "recent" }), ["b", "a", "c"]);
  assert.deepEqual(ids({ page: 2, limit: 1 }), ["c"]);
  assert.equal(search({ page: 3, limit: 1 }).pagination.hasNextPage, false);
  assert.equal(search({ q: "absent" }).pagination.total, 0);
});

test("database pipeline restricts owner before joining, bounds the scan and escapes regex input", async () => {
  const owner = "64a000000000000000000001";
  const records = [
    { ...chats[0], window: [{ hits: chats[0].messages, extra: [] }], userId: owner },
    { ...chats[1], window: [{ hits: chats[0].messages, extra: [] }], userId: "other" },
  ];
  const Conversation = { aggregate(pipeline) {
    const scope = pipeline[0].$match;
    assert.equal(String(scope.userId), owner);
    assert.equal(scope.isArchived, false);
    assert.equal(scope.isPinned, true);
    assert.equal(scope.updatedAt.$lt.toISOString(), "2026-01-03T00:00:00.000Z");
    assert.ok(pipeline[2].$limit <= 201);
    const join = pipeline[4].$lookup;
    assert.equal(join.localField, "_id");
    assert.equal(join.foreignField, "conversationId");
    const pattern = join.pipeline[2].$facet.hits[1].$match.$or[0].content.$regex;
    assert.equal(new RegExp(pattern).test("anything"), false);
    assert.ok(new RegExp(pattern).test("[.*]+"));
    return { option({ maxTimeMS }) {
      assert.ok(maxTimeMS > 0);
      return records.filter(r => r.userId === String(scope.userId));
    } };
  } };
  const data = await searchOwnedChats(Conversation, { collection: { name: "messages" } },
    owner, parseSearch({ q: "[.*]+", filter: "pinned", to: "2026-01-02" }));
  assert.deepEqual(data.results.map(r => r.conversationId), ["a"]);
});

test("authenticated POST rejects forged filters, pagination, operators and unknown fields", async t => {
  const calls = [];
  const server = createServer(createApp({
    service: { authenticateAccessToken: async token => ({ id: token }) },
    conversationService: { searchConversations: async (id, options) => {
      calls.push(id);
      return searchGroups(id === "owner" ? chats : [], options);
    } },
  }));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port + "/api/conversations/search";
  const post = (input, token) => fetch(url, {
    method: "POST", body: JSON.stringify(input), headers: {
      "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}),
    },
  });
  assert.equal((await post({ q: "budget" })).status, 401);
  for (const value of [{ q: "" }, { q: "x".repeat(101) }, { q: { $ne: "" } },
    { userId: "other" }, { filter: { $ne: null } }, { filter: "unknown" }, { sort: "bad" },
    { page: -1 }, { page: 1.5 }, { limit: 21 }, { limit: "1" }, { from: "2026-02-30" },
    { from: "2026-05-03", to: "2026-05-01" }]) {
    assert.equal((await post({ q: "budget", ...value }, "owner")).status, 400);
  }
  assert.equal(calls.length, 0);
  const response = await post({ q: "budget" }, "owner");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal((await response.json()).data.results.length, 3);
  assert.deepEqual((await (await post({ q: "budget" }, "other")).json()).data.results, []);
  assert.deepEqual(calls, ["owner", "other"]);
});
