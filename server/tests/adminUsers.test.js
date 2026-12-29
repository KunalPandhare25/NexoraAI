import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { find, aggregate } from "mingo";
import { createApp } from "../src/app.js";
import { csv, directoryQuery } from "../src/routes/adminUsers.js";

const id = i => String(i).padStart(24, "0");

test("strict directory inputs and safe spreadsheet fields", () => {
  for (const query of [{ limit: "51" }, { page: "0" }, { from: "2025-02-30" }, { sort: "$where" },
    { order: "1" }, { search: { $ne: null } }, { search: ["x"] }, { status: "active" }, { role: "all" },
    { from: "2025-05-01", to: "2025-04-30" }, { "role[$ne]": "admin" }])
    assert.throws(() => directoryQuery(query), { directoryStatus: 400 });
  assert.equal(directoryQuery({ search: ".*" }).filter.$or[0].fullName.test("admin"), false);
  for (const c of ["=", "+", "-", "@", "＝"]) {
    const report = csv([{ fullName: " \t" + c + 'A,"B"', email: c + "e@example.org", passwordHash: "PRIVATE" }]);
    assert.ok(report.includes('""B""'));
    assert.equal(report.split('"\'').length, 3);
    assert.doesNotMatch(report, /PRIVATE/);
  }
});

test("isolated directory, aggregate details, export, guarded status and revocation", async t => {
  const rows = ["Owner", "Admin", "Amy Li", "Avi Fox", "Dee Sun"].map((fullName, i) => ({
    _id: id(i), fullName, email: "member" + i + "@example.org", isActive: i !== 4,
    role: i < 2 ? "admin" : "user", createdAt: new Date(Date.UTC(2025, 0, i + 1)),
    lastLogin: null, passwordHash: "PRIVATE", sessionVersion: 0,
  }));
  const log = [];
  const revoked = [];
  const tx = {};
  const check = options => assert.equal(options.session, tx);
  const chats = [{ _id: 1, userId: id(2) }, { _id: 2, userId: id(2) }, { _id: 3, userId: id(3) }];
  let directoryCounts = 0;
  const counts = { countDocuments: ({ userId }) => ({ maxTimeMS: () => String(userId) === id(2) ? 2 : 0 }) };
  const models = {
    users: {
      find(filter) {
        const cursor = find(rows, filter);
        return {
          sort(value) { cursor.sort(value); return this; }, skip(n) { cursor.skip(n); return this; },
          limit(n) { cursor.limit(n); return this; }, maxTimeMS() { return this; },
          lean: () => cursor.all(),
        };
      },
      findOne({ _id }) {
        return { session(session) { check({ session }); return this; }, maxTimeMS() { return this; },
          lean: () => rows.find(row => row._id === String(_id)) };
      },
      countDocuments: filter => ({ maxTimeMS: () => { directoryCounts++; return find(rows, filter).all().length; } }),
      aggregate: pipeline => ({ option: () => aggregate(rows, pipeline) }),
      updateOne(filter, update, options) {
        check(options);
        assert.equal(filter.role, "user");
        const row = rows.find(r => r._id === filter._id);
        assert.equal(filter.isActive, row.isActive);
        Object.assign(row, update.$set);
        row.sessionVersion += update.$inc?.sessionVersion ?? 0;
        return { modifiedCount: 1 };
      },
    },
    conversations: { aggregate(pipeline) {
      assert.equal(String(pipeline[0].$match.userId), id(2));
      assert.equal(pipeline[1].$lookup.foreignField, "conversationId");
      // Run the equivalent count lookup with synthetic scalar IDs.
      const messages = [{ conversationId: 1 }, { conversationId: 1 }, { conversationId: 2 }, { conversationId: 3 }];
      const grouped = chats.filter(chat => chat.userId === id(2)).map(chat => ({
        counts: aggregate(messages.filter(m => m.conversationId === chat._id), pipeline[1].$lookup.pipeline),
      }));
      return { option: () => aggregate(grouped, pipeline.slice(2)) };
    } },
    projects: counts, projectFiles: counts, savedMessages: counts, sharedConversations: counts,
    transaction: fn => fn(tx),
    sessions: { updateMany(filter, update, options) {
      check(options);
      assert.equal(filter.revokedAt, null);
      assert.ok(update.$set.revokedAt instanceof Date);
      revoked.push(filter.userId);
    } },
    actions: { create([action], options) { check(options); log.push(action); } },
  };
  const service = {
    authenticateAccessToken: token => ({ id: id(0), role: token === "admin" ? "admin" : "user" }),
    verifyAdminCsrf: (actor, token) => actor === id(0) && token === "verified",
  };
  const server = createApp({ service, adminModels: models }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port + "/api/admin/users";
  async function call(path, code = 200, body, token = "admin", csrf = "verified") {
    const response = await fetch(base + path, { method: !body ? "GET" : path.endsWith("status") ? "PATCH" : "POST",
      headers: { authorization: token ? "Bearer " + token : "", "content-type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify(body) });
    const text = await response.text();
    assert.equal(response.status, code, text);
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.doesNotMatch(text, /PRIVATE|passwordHash|sessionVersion|tokenHash|stack/);
    return code === 200 && path.includes("export.csv") ? text : JSON.parse(text).data;
  }
  await call("", 401, undefined, "");
  await call("", 403, undefined, "user");
  await call("/export.csv", 403, undefined, "user");
  await call("/bad", 400);
  await call("/" + id(9), 404);
  await call("?limit=51", 400);
  assert.equal((await call("")).matched, 5);
  assert.equal((await call("?status=suspended")).matched, 1);
  assert.equal(directoryCounts, 0);
  const page = await call("?role=user&status=enabled&from=2025-01-03&to=2025-01-04&sort=fullName&order=asc&page=2&limit=1");
  assert.equal(page.users[0].fullName, "Avi Fox");
  assert.deepEqual([page.total, page.matched, page.enabled, page.suspended], [5, 2, 4, 1]);
  assert.equal((await call("?search=AMY")).matched, 1);
  assert.equal((await call("?search=MEMBER3")).matched, 1);
  const report = await call("/export.csv?status=suspended");
  assert.match(report, /Dee Sun/);
  assert.doesNotMatch(report, /Amy Li/);
  assert.deepEqual((await call("/" + id(2))).counts, {
    conversations: 2, messages: 3, projects: 2, projectFiles: 2, savedMessages: 2, sharedConversations: 2,
  });
  const suspend = { isActive: false, reason: "Policy violation", confirmed: true };
  const revoke = { confirmed: true };
  for (const n of [0, 1]) {
    await call("/" + id(n) + "/status", 403, suspend);
    await call("/" + id(n) + "/revoke-sessions", 403, revoke);
  }
  const path = "/" + id(2) + "/status";
  await call(path, 403, suspend, "admin", "bad");
  await call(path, 403, suspend, "user");
  for (const invalid of [{ confirmed: false }, { role: "admin" }, { reason: "  " }, { reason: {} }, { isActive: 0 }])
    await call(path, 400, { ...suspend, ...invalid });
  assert.equal(log.length, 0);
  await call(path, 200, suspend);
  assert.equal(rows[2].isActive, false);
  await call(path, 409, suspend);
  await call(path, 200, { isActive: true, confirmed: true });
  assert.equal(rows[2].isActive, true);
  await call("/" + id(2) + "/revoke-sessions", 200, revoke);
  assert.equal(rows[2].sessionVersion, 2);
  assert.deepEqual(revoked, [id(2), id(2)]);
  assert.deepEqual(log.map(item => item.action), ["suspend", "reactivate", "revoke"]);
  assert.deepEqual(log[0], { actor: id(0), target: id(2), action: "suspend", reason: suspend.reason });
  rows.push(...Array(1001).fill(rows[2]));
  await call("/export.csv", 422);
});
