import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../src/app.js";
import Bookmark from "../src/models/Bookmark.js";
import { createBookmarkService } from "../src/services/bookmark.service.js";
import { deleteMessages } from "../src/services/conversation.service.js";

const owner = "1".repeat(24), other = "2".repeat(24), conversationId = "3".repeat(24);
const messageId = "4".repeat(24), id = "5".repeat(24);
const key = { conversationId, messageId };
const matches = (row, query) => Object.entries(query).every(([k, v]) =>
  k === "$or" ? v.some(option => matches(row, option)) : row?.[k] === v);

function fixture() {
  const chat = { _id: conversationId, userId: owner, isArchived: true };
  const message = { _id: messageId, conversationId, role: "assistant", status: "complete", version: 2 };
  let saved;
  const service = createBookmarkService({
    transaction: fn => fn({}),
    chats: { exists: query => ({ session: () => matches(chat, query) }) },
    messages: { updateOne: query => ({ matchedCount: Number(matches(message, query)) }) },
    bookmarks: {
      findOne: query => ({ session: () => matches(saved, query) ? saved : null }),
      create([fields]) {
        assert.equal(saved, undefined);
        saved = { ...fields, _id: id };
        return [saved];
      },
      findOneAndUpdate: (query, update) => matches(saved, query) ? Object.assign(saved, update.$set) : null,
      deleteOne(query) {
        if (!matches(saved, query)) return { deletedCount: 0 };
        saved = undefined;
        return { deletedCount: 1 };
      },
    },
  });
  return { service, message };
}

test("saves an exact archived response once, preserves edits on repeat and removes it", async () => {
  const { service } = fixture();
  assert.ok(Bookmark.schema.indexes().some(([keys, options]) =>
    options.unique && keys.userId && keys.messageId));
  const saved = await service.save(owner, key);
  assert.equal(saved.messageId, messageId);
  assert.equal(saved.id, id);
  assert.equal((await service.edit(owner, id, "review")).note, "review");
  assert.equal((await service.save(owner, key)).note, "review");
  assert.equal(await service.remove(owner, id), true);
  assert.equal(await service.remove(owner, id), false);
});

test("blocks foreign chats, unrelated messages, other users' edits and incomplete responses", async () => {
  const { service, message } = fixture();
  assert.equal(await service.save(other, key), null);
  assert.equal(await service.save(owner, { ...key, messageId: other }), null);
  for (const status of ["pending", "partial", "failed", "stopped"]) {
    message.status = status;
    assert.equal(await service.save(owner, key), null);
  }
  message.role = "user";
  assert.ok(await service.save(owner, key));
  assert.equal(await service.edit(other, id, "foreign"), null);
  assert.equal(await service.remove(other, id), false);
});

test("listing scopes both joins, literal search, filter, stable sort, pagination and single retrieval", async () => {
  let pipeline;
  const service = createBookmarkService({ bookmarks: {
    aggregate(stages) {
      pipeline = stages;
      return { option: () => [{ count: [{ total: 7 }], items: [{ id }] }] };
    },
  } });
  for (const sort of ["newest", "oldest"]) {
    const result = await service.list(owner, { page: 2, limit: 4, role: "user", q: "[x].*", sort });
    assert.equal(result.total, 7);
    assert.equal(result.items[0].id, id);
    assert.equal(String(pipeline[0].$match.userId), owner);
    assert.equal(String(pipeline[4].$match["chat.userId"]), owner);
    const direction = sort === "oldest" ? 1 : -1;
    assert.deepEqual(pipeline[1].$sort, { createdAt: direction, _id: direction });
    const filter = pipeline.at(-2).$match;
    assert.equal(filter["message.role"], "user");
    assert.deepEqual(filter.$expr.$eq, ["$message.conversationId", "$conversationId"]);
    const patterns = Object.assign({}, ...filter.$or);
    for (const name of ["chat.title", "message.content", "note"]) {
      assert.ok(patterns[name].test("[X].*"));
      assert.ok(!patterns[name].test("x test"));
    }
    const items = pipeline.at(-1).$facet.items;
    assert.deepEqual(items.slice(0, 2), [{ $skip: 4 }, { $limit: 4 }]);
    assert.ok(!JSON.stringify(items).includes("attachments"));
  }
  await service.list(other, { id });
  assert.equal(String(pipeline[0].$match._id), id);
  assert.equal(String(pipeline[0].$match.userId), other);
});

test("single message and whole conversation cleanup use the deletion session", async () => {
  const session = {};
  for (const target of [messageId, undefined]) {
    const calls = [];
    const model = { deleteMany(query, options) {
      assert.equal(options.session, session);
      calls.push(query);
    } };
    await deleteMessages(model, model, conversationId, session, target);
    assert.deepEqual(calls, target ? [{ conversationId, _id: target }, key] : [{ conversationId }, { conversationId }]);
  }
});

test("bookmark HTTP routes authenticate, enforce origin, reject malformed IDs, queries and notes", async t => {
  const { service } = fixture();
  const server = createApp({
    service: { authenticateAccessToken: () => ({ id: owner }) },
    bookmarkService: service,
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  async function request(method, path, body, headers = {}) {
    const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/bookmarks" + path, {
      method, headers: { authorization: "Bearer valid", "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    await response.text();
    return response.status;
  }
  for (const [method, path] of [["GET", ""], ["POST", ""], ["GET", "/"+id], ["PATCH", "/"+id], ["DELETE", "/"+id]]) {
    assert.equal(await request(method, path, undefined, { authorization: "" }), 401);
  }
  assert.equal(await request("POST", "", key, { origin: "https://untrusted.invalid" }), 403);
  for (const body of [{ ...key, conversationId: "x" }, { ...key, messageId: { $ne: null } },
    { ...key, userId: other }, { ...key, note: "x".repeat(501) }]) {
    assert.equal(await request("POST", "", body), 400);
  }
  for (const path of ["/invalid", "?page=0", "?limit=51", "?role=admin", "?sort=bad", "?q=a&q=b"]) {
    assert.equal(await request("GET", path), 400);
  }
  assert.equal(await request("POST", "", key), 200);
  assert.equal(await request("PATCH", "/" + id, { note: { $gt: "" } }), 400);
  assert.equal(await request("PATCH", "/" + id, { note: "note" }), 200);
  assert.equal(await request("DELETE", "/" + id), 200);
});
