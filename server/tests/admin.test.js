import assert from "node:assert/strict";
import test from "node:test";
import jwt from "jsonwebtoken";
import { once } from "node:events";
import { createApp } from "../src/app.js";
import env from "../src/config/env.js";
import { createAuthService } from "../src/services/auth.service.js";
import User from "../src/models/User.js";

test("lean authentication projects public fields and rechecks status and session version", async () => {
  const account = { _id: "a".repeat(24), email: "fixture@example.org" };
  const service = createAuthService({ UserModel: {
    applyDefaults: row => User.applyDefaults(row),
    findById(id, fields) {
      assert.equal(id, account._id);
      assert.doesNotMatch(fields, /password/);
      assert.match(fields, /sessionVersion/);
      return { lean: () => ({ ...account }) };
    },
  } });
  const token = jwt.sign({ sub: account._id }, env.jwtAccessSecret, {
    audience: "nexora-ai-api", issuer: "nexora-ai", expiresIn: "1m",
  });
  assert.equal((await service.authenticateAccessToken(token)).role, "user");
  account.isActive = false;
  await assert.rejects(service.authenticateAccessToken(token), { statusCode: 401 });
  account.isActive = true;
  account.sessionVersion = 1;
  await assert.rejects(service.authenticateAccessToken(token), { statusCode: 401 });
});

test("admin router checks active database identity and returns only indexed totals", async t => {
  const account = { _id: "fixture", role: "user", isActive: true, email: "private", passwordHash: "secret" };
  const service = createAuthService({ UserModel: {
    findById: async id => id === account._id ? account : null,
  } });
  const totals = { users: 2, conversations: 3, messages: 48, projects: 5, projectFiles: 6,
    savedMessages: 8, sharedConversations: 1 };
  let failure = false, calls = 0;
  const adminModels = Object.fromEntries(Object.keys(totals).map(key => [key, {
    aggregate() {
      return { option() {
        if (failure) throw Error("private analytics error");
        return key === "messages" ? [{ daily: [], periods: [] }] : [];
      } };
    },
    countDocuments(filter) {
      calls++;
      assert.deepEqual(filter, {});
      return { hint(index) {
        assert.equal(index, "_id_");
        return { maxTimeMS(ms) {
          assert.equal(ms, 5000);
          if (failure) throw Error("private connection details");
          return totals[key];
        } };
      } };
    },
  }]));
  adminModels.usage = { aggregate: pipeline => ({ option() {
    if (failure) throw Error("private failure");
    return pipeline[1].$facet ? [{ summary: [], users: [], daily: [], models: [] }] : [];
  } }) };
  const systemPaths = ["health", "metrics", "incidents", "export.csv"].map(path => "admin/system/" + path);
  adminModels.system = {
    health: () => ({ scope: "current-process" }),
    history: async () => ({ rows: [] }),
  };
  const server = createApp({ service, adminModels }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const token = jwt.sign({ sub: account._id, role: "admin" }, env.jwtAccessSecret, {
    audience: "nexora-ai-api", issuer: "nexora-ai", expiresIn: "1m",
  });
  const request = (path, options = {}) => fetch("http://127.0.0.1:" + server.address().port + "/api/" + path,
    { headers: { authorization: "Bearer " + token }, ...options });
  for (const path of ["admin/me", "admin/overview", "admin/analytics", "admin/ai-analytics", "admin/ai-analytics/export.csv", ...systemPaths]) {
    assert.equal((await request(path, { headers: {} })).status, 401);
    assert.equal((await request(path, { headers: { authorization: "Bearer invalid" } })).status, 401);
    const forbidden = await request(path);
    assert.equal(forbidden.status, 403);
    assert.match(forbidden.headers.get("cache-control"), /no-store/);
  }
  const update = { headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ role: "admin" }) };
  assert.equal((await request("auth/register", { ...update, method: "POST" })).status, 400);
  assert.equal((await request("auth/me", { ...update, method: "PATCH" })).status, 404);
  assert.equal(calls, 0);
  account.role = "admin";
  for (const path of systemPaths) {
    const result = await request(path);
    assert.equal(result.status, 200);
    assert.match(result.headers.get("cache-control"), /no-store/);
    assert.doesNotMatch(await result.text(), /private|secret|stack|password|cookie/);
  }
  for (const path of ["health?secret=1", "metrics?hours=900", "metrics?hours=1&hours=6",
    "incidents?page=-1", "export.csv?page=1", "health?hours=1"]) {
    assert.equal((await request("admin/system/" + path)).status, 400);
  }
  const publicHealth = await request("health");
  assert.doesNotMatch(await publicHealth.text(), /cpuPercent|heap|checks|runtime|incident|latency/);
  assert.equal((await request("admin/ai-analytics?range=365")).status, 400);
  assert.equal((await request("admin/ai-analytics?purpose=edit")).status, 200);
  const csv = await request("admin/ai-analytics/export.csv");
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  assert.doesNotMatch(await csv.text(), /private|userId|requestKey|password/);
  assert.equal((await request("admin/analytics?range=7&range=30")).status, 400);
  assert.equal((await request("admin/analytics?role=admin")).status, 400);
  assert.deepEqual(await (await request("admin/me")).json(), { status: "success", data: { role: "admin" } });
  assert.deepEqual(await (await request("admin/overview")).json(), { status: "success", data: totals });
  assert.equal(calls, 7);
  const report = await request("admin/analytics?range=7");
  assert.equal(report.status, 200);
  assert.equal((await report.json()).data.daily.length, 7);
  const original = adminModels.users.countDocuments;
  const ready = Promise.withResolvers();
  const gate = Promise.withResolvers();
  let started = 0;
  adminModels.users.countDocuments = () => ({ hint() { return this; }, maxTimeMS() {
    if (++started === 4) ready.resolve();
    return gate.promise;
  } });
  const pending = Array.from({ length: 4 }, () => request("admin/overview"));
  try {
    await ready.promise;
    assert.equal((await request("admin/overview")).status, 503);
    assert.equal(started, 4);
    assert.equal((await request("admin/system/health")).status, 200);
  } finally {
    gate.resolve(2);
    adminModels.users.countDocuments = original;
    await Promise.all(pending);
  }
  for (const key of Object.keys(totals)) totals[key] = 0;
  assert.deepEqual((await (await request("admin/overview")).json()).data, totals);
  failure = true;
  assert.equal((await request("admin/ai-analytics")).status, 503);
  assert.equal((await request("admin/analytics")).status, 503);
  const failed = await request("admin/overview");
  assert.equal(failed.status, 503);
  assert.doesNotMatch(await failed.text(), /private|stack|secret/);
  account.isActive = false;
  for (const path of systemPaths) assert.equal((await request(path)).status, 401);
  assert.equal((await request("admin/ai-analytics")).status, 401);
  assert.equal((await request("admin/analytics")).status, 401);
  assert.equal((await request("admin/overview")).status, 401);
  account.isActive = true;
  account.role = "user";
  for (const path of systemPaths) assert.equal((await request(path)).status, 403);
  assert.equal((await request("admin/ai-analytics")).status, 403);
  assert.equal((await request("admin/analytics")).status, 403);
  assert.equal((await request("admin/overview")).status, 403);
});
