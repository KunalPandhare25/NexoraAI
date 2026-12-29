import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { createApp } from "../src/app.js";
import { createShareService, snapshot } from "../src/services/share.service.js";
import SharedConversation from "../src/models/SharedConversation.js";

const id = n => n.toString().padStart(24, "0");
const conversationId = id(10);
const branchId = "64a00000-0000-4000-a000-000000000001";
const selection = { conversationId, branchId, selectedVersions: { [id(1)]: id(2) } };

function fixture() {
  const records = [];
  const chat = { title: "Original", isArchived: true };
  const rows = [
    { _id: id(1), role: "user", content: "Hello", attachments: [
      { name: "hello.txt", mimeType: "text/plain", size: 20, path: "private" },
      { name: "../private", mimeType: "text/plain", size: 30 },
    ] },
    { _id: id(2), role: "assistant", versionGroupId: id(1), content: "Hi", note: "private" },
    { _id: id(3), role: "user", content: "hidden branch" },
    { _id: id(4), role: "user", content: "Edited Bearer private /tmp/private", branchId, parentMessageId: id(3) },
    { _id: id(5), role: "assistant", versionGroupId: id(1), content: "new reply" },
    { _id: id(6), role: "system", content: "private" },
  ];
  const owned = ({ userId, _id }) => userId === id(7) && _id === conversationId ? chat : null;
  const service = createShareService({
    Chats: { findOne: owned, findOneAndUpdate: owned },
    Messages: { find(filter, fields, options) {
      assert.equal(filter.conversationId, conversationId);
      assert.equal(options.limit, 5001);
      return { lean: () => rows };
    } },
    transaction: fn => fn({}),
    Shares: {
      async create([record]) {
        const doc = new SharedConversation(record);
        await doc.validate();
        records.unshift(doc.toObject());
      },
      find({ userId }, fields, { skip, limit }) {
        return { lean: () => records.filter(r => String(r.userId) === userId).slice(skip, skip + limit) };
      },
      updateOne(filter, update) {
        const found = records.find(r => String(r._id) === filter._id && String(r.userId) === filter.userId &&
          r.revokedAt === filter.revokedAt);
        if (found) Object.assign(found, update.$set);
        return { matchedCount: Number(Boolean(found)) };
      },
      findOneAndUpdate(filter, update) {
        const record = records.find(r => r.tokenHash === filter.tokenHash && r.revokedAt === filter.revokedAt &&
          (r.expiresAt === filter.$or[0].expiresAt || r.expiresAt > filter.$or[1].expiresAt.$gt));
        if (record) record.viewCount += update.$inc.viewCount;
        return record;
      },
    },
  });
  return { service, chat, rows, records };
}

test("sharing enforces ownership, review, immutable public snapshots, expiry, revocation and rate limits", async t => {
  const { service, chat, rows, records } = fixture();
  const app = createApp({ shareService: service, service: {
    authenticateAccessToken: async token => ({ id: token === "owner" ? id(7) : id(8) }),
  } });
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const request = (path, user, body, method = body ? "POST" : "GET") =>
    fetch("http://127.0.0.1:" + server.address().port + "/api/shares" + path, {
      method, headers: { "Content-Type": "application/json", ...(user && { Authorization: "Bearer " + user }) },
      body: JSON.stringify(body),
    });
  assert.equal((await request("", null, selection)).status, 401);
  assert.equal((await request("", null)).status, 401);
  assert.equal((await request("/preview", "other", selection)).status, 404);
  const preview = await (await request("/preview", "owner", selection)).json();
  assert.equal(records.length, 0);
  assert.deepEqual(preview.messages.map(m => m.content), ["Hello", "Hi", "Edited [redacted] [removed]"]);
  const payload = { ...selection, digest: preview.digest, confirmed: true, days: 7 };
  assert.equal((await request("", "other", payload)).status, 404);
  assert.equal((await request("", "owner", { ...payload, confirmed: false })).status, 400);
  assert.equal((await request("", "owner", { ...payload, messages: [] })).status, 400);
  chat.title = "Changed";
  assert.equal((await request("", "owner", payload)).status, 409);
  chat.title = "Original";
  const created = await request("", "owner", payload);
  assert.equal(created.status, 201);
  const { token } = await created.json();
  assert.match(token, /^[\w-]{43}$/);
  assert.match(records[0].tokenHash, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(records).includes(token));
  rows[0].content = "private";
  chat.title = "private";
  rows.push({ _id: id(9), branchId, role: "user", content: "private" });
  const publicPath = "/public/" + token;
  const response = await request(publicPath);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.match(response.headers.get("x-robots-tag"), /noindex/);
  const data = await response.json();
  assert.equal(data.title, "Original");
  assert.deepEqual(data.messages, preview.messages);
  assert.doesNotMatch(JSON.stringify(data), /private|_id|userId|conversationId|tokenHash|branchId|versionGroupId/);
  assert.deepEqual((await (await request("", "other")).json()).links, []);
  const link = (await (await request("", "owner")).json()).links[0];
  assert.equal(link.viewCount, 1);
  assert.equal(link.status, "Active");
  assert.ok(!("tokenHash" in link));
  assert.equal((await request("/" + link.id, "other", undefined, "DELETE")).status, 404);
  records[0].expiresAt = new Date(0);
  assert.equal((await request(publicPath)).status, 404);
  records[0].expiresAt = null;
  assert.equal((await request("/" + link.id, "owner", undefined, "DELETE")).status, 204);
  assert.equal((await request(publicPath)).status, 404);
  assert.equal((await request("/public/bad")).status, 404);
  assert.equal((await request("/public/" + "x".repeat(43))).status, 404);
  for (let i = 5; i < 20; i++) assert.equal((await request("/public/bad")).status, 404);
  assert.equal((await request(publicPath)).status, 429);
});

test("selection validation, size limits and management pagination", async () => {
  const { service, rows } = fixture();
  assert.throws(() => snapshot("Title", rows, "unknown"), { status: 400 });
  assert.throws(() => snapshot("Title", rows, null, { [id(1)]: id(4) }), { status: 400 });
  assert.throws(() => snapshot("Title", rows, null, { [id(3)]: id(2) }), { status: 400 });
  assert.throws(() => snapshot("Title", [{ _id: id(1), role: "user", content: "界".repeat(400000) }]), { status: 413 });
  const { digest } = await service.preview(id(7), selection);
  for (const days of [1, 7, 30, null, 1, 7]) {
    await service.create(id(7), { ...selection, days, confirmed: true, digest });
  }
  const first = await service.list(id(7), 1);
  assert.equal(first.links.length, 5);
  assert.equal(first.hasNextPage, true);
  assert.equal((await service.list(id(7), 2)).links.length, 1);
  await assert.rejects(service.list(id(7), -1), { status: 400 });
});
