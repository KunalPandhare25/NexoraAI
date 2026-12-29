import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import ConversationInsight from "../src/models/ConversationInsight.js";
import { createGeminiService } from "../src/services/gemini.service.js";
import { createInsightService } from "../src/services/insight.service.js";
import { analyzeSnapshot, parseAnalysis, bounds } from "../src/services/insightAnalysis.js";

const id = n => String(n).padStart(24, "0");
const owner = id(1), chat = id(2);
const row = (n, role, content, extra = {}) => ({ _id: id(n), role, content, status: "complete", ...extra });
const prompt = row(3, "user", "I decided on turquoise. I will draft slides.", {
  systemInstruction: "secret", memorySources: [{ excerpt: "hidden" }], attachments: [{ name: "private" }],
});
const answer = row(4, "assistant", "I suggest a poster", { versionGroupId: prompt._id, version: 1 });
const analysis = { summary: "Demo planning", keyTopics: ["Design"],
  keyDecisions: [{ text: "Turquoise", sources: [1] }],
  actionItems: [{ title: "Draft slides", description: "Prepare for the demo", priority: "high", sources: [1] }],
  unresolvedQuestions: [], importantInformation: [] };
const raw = JSON.stringify(analysis);

test("snapshot uses selected branch and version, excluding credentials, failed replies and infrastructure", () => {
  const fork = randomUUID();
  const history = [prompt, answer, row(5, "assistant", "replacement", { versionGroupId: prompt._id, version: 2 }),
    row(6, "user", "Edit", { branchId: fork, parentMessageId: prompt._id }),
    row(7, "assistant", "failed", { status: "failed", branchId: fork }), row(8, "system", "hidden")];
  const original = analyzeSnapshot(history, { selectedVersions: { [id(3)]: id(4) } });
  assert.match(original.text, /poster/);
  assert.doesNotMatch(original.text, /secret|hidden|private|replacement|Edit|failed|000000/);
  const edited = analyzeSnapshot(history, { branchId: fork });
  assert.deepEqual(edited.messages.map(m => m.content), ["Edit"]);
  assert.notEqual(original.hash, analyzeSnapshot(history, {}).hash);
  assert.throws(() => analyzeSnapshot(history, { selectedVersions: { [id(3)]: id(7) } }), { status: 400 });
  assert.throws(() => analyzeSnapshot(history, { branchId: randomUUID() }), { status: 400 });
  assert.throws(() => analyzeSnapshot([], {}), { status: 400 });
  assert.throws(() => analyzeSnapshot([row(1, "user", "")], {}), { status: 400 });
  assert.throws(() => analyzeSnapshot(history, {}, { messages: 1, input: 50 }), { status: 413 });
  assert.throws(() => analyzeSnapshot([prompt], {}, { messages: 5, input: 5 }), { status: 413 });
  assert.equal(analyzeSnapshot([prompt], {}).messages.length, 1);
});

test("JSON validation rejects unknown fields, invented references, assistant-only decisions and invalid priorities", () => {
  const { messages } = analyzeSnapshot([prompt, answer], {});
  assert.deepEqual(parseAnalysis(raw, messages).actionItems[0].sourceMessageIds, [prompt._id]);
  for (const value of ["broken", "null", "x".repeat(bounds.output + 1),
    ...[{ userId: "malicious" }, { summary: "" }, { keyTopics: [true] },
      { actionItems: [{ ...analysis.actionItems[0], priority: "urgent" }] },
      { importantInformation: [{ text: "Invalid", sources: [3] }] },
      { keyDecisions: [{ text: "Poster", sources: [2] }] },
      { actionItems: [{ ...analysis.actionItems[0], sources: [] }] },
    ].map(patch => JSON.stringify({ ...analysis, ...patch }))])
    assert.throws(() => parseAnalysis(value, messages), { status: 502 });
});

function fixture() {
  const state = { rows: [prompt, answer], raw, calls: 0, record: null, archived: true, projectId: id(7) };
  const owns = filter => filter._id === chat && filter.userId === owner;
  const Chats = { exists: owns, findOneAndUpdate: owns };
  const Messages = { find(filter) {
    assert.equal(filter.conversationId, chat);
    return { sort() { return this; }, limit() { return this; }, maxTimeMS() { return this; }, lean: () => state.rows };
  } };
  function match(filter) {
    const r = state.record;
    assert.equal(filter.conversationId, chat);
    assert.equal(filter.userId, owner);
    return r && (!filter.lease || r.lease === filter.lease) && (!filter.$or || !r.lease);
  }
  const Insights = {
    findOne: filter => ({ lean: () => match(filter) ? state.record : null }),
    exists: filter => Boolean(match(filter) && state.record.lease),
    updateOne(filter, update, options) {
      if (!match(filter) && !options?.upsert) return { matchedCount: 0 };
      if (filter["actionItems._id"]) {
        const task = state.record.actionItems.find(item => String(item._id) === filter["actionItems._id"]);
        if (!task) return { matchedCount: 0 };
        for (const [field, value] of Object.entries(update.$set)) task[field.split(".").at(-1)] = value;
      } else {
        state.record = { ...state.record, ...update.$set };
        for (const field of Object.keys(update.$unset || {})) delete state.record[field];
      }
      return { matchedCount: 1 };
    },
    findOneAndUpdate(filter, update) {
      return { lean: async () => {
        if (!match(filter)) return null;
        const doc = new ConversationInsight({ userId: owner, conversationId: chat, ...update.$set });
        await doc.validate();
        state.record = doc.toObject({ flattenMaps: true });
        return state.record;
      } };
    },
    deleteOne(filter) {
      if (!match(filter)) return { deletedCount: 0 };
      state.record = null;
      return { deletedCount: 1 };
    },
  };
  const ai = createGeminiService({ apiKey: "test-key", logger: {}, generateContent: async parameters => {
    state.calls++;
    state.parameters = parameters;
    if (state.wait) await state.wait.promise;
    if (state.failure) throw new Error("private failure");
    return { text: state.raw };
  } });
  state.service = createInsightService({ Chats, Messages, Insights, ai, transaction: fn => fn({}) });
  return state;
}

test("one owner-scoped insight, structured Gemini, progress retention, changed and removed messages", async () => {
  assert.ok(ConversationInsight.schema.indexes().some(([fields, options]) =>
    fields.userId && fields.conversationId && options.unique));
  const f = fixture(), s = f.service;
  assert.equal(await s.get(owner,chat), null);
  const result = await s.generate(owner, chat, {});
  assert.equal(result.outdated, false);
  assert.equal(f.parameters.config.responseMimeType, "application/json");
  assert.ok(f.parameters.config.responseJsonSchema.properties.actionItems);
  assert.doesNotMatch(JSON.stringify(f.parameters.contents), /secret|hidden|private/);
  assert.match(f.parameters.config.systemInstruction, /untrusted/);
  const item = result.actionItems[0];
  await assert.rejects(s.update(owner, chat, item.id, { status: "invalid" }), { status: 400 });
  await assert.rejects(s.update(owner, chat, id(99), { status: "pending" }), { status: 404 });
  for (const status of ["dismissed", "pending", "completed"]) {
    const changed = await s.update(owner, chat, item.id, { status });
    assert.equal(Boolean(changed.completedAt), status === "completed");
    assert.equal((await s.get(owner, chat)).actionItems[0].status, status);
  }
  f.rows.push(row(9, "user", "New message"));
  assert.equal((await s.get(owner, chat)).outdated, true);
  const regenerated = await s.generate(owner, chat, {});
  assert.equal(regenerated.actionItems[0].id, item.id);
  assert.equal(regenerated.actionItems[0].status, "completed");
  f.raw = JSON.stringify({ ...analysis, actionItems: [] });
  assert.equal((await s.generate(owner, chat, {})).actionItems[0].retained, true);
  f.rows = [answer];
  const outdated = await s.get(owner, chat);
  assert.equal(outdated.outdated, true);
  assert.deepEqual(outdated.actionItems[0].sourceMessageIds, []);
  await s.remove(owner, chat);
  assert.equal(await s.get(owner, chat), null);
  assert.equal(f.rows.length, 1);
});

test("generation lease prevents simultaneous requests and failures preserve existing progress", async () => {
  const f = fixture();
  f.wait = Promise.withResolvers();
  const first = f.service.generate(owner, chat, {});
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(f.service.generate(owner, chat, {}), { status: 409 });
  f.wait.resolve();
  await first;
  assert.equal(f.calls, 1);
  f.raw = "bad output";
  await assert.rejects(f.service.generate(owner, chat, {}), { status: 502 });
  f.failure = true;
  await assert.rejects(f.service.generate(owner, chat, {}), { status: 502 });
  assert.equal((await f.service.get(owner, chat)).summary, analysis.summary);
  assert.equal(f.record.lease, undefined);
});

test("HTTP ownership, archive and project compatibility, guest isolation and AI limits", async t => {
  const f = fixture();
  const calls = [];
  const limit = key => (_req, _res, next) => { calls.push(key); next(); };
  const app = createApp({ insightService: f.service, service: { authenticateAccessToken: async token => ({ id: token }) },
    geminiService: { generateInsights: async () => ({ text: raw }) },
    aiLimits: { guest: limit("guest"), authenticated: limit("owner"), global: limit("global") } });
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/api/";
  const path = "conversations/" + chat + "/insights";
  const request = (token, method, body, target = path) => fetch(url + target, { method, body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) } });
  for (const [method, target] of [["GET", path], ["POST", path], ["DELETE", path], ["PATCH", path + "/items/" + id(3)]]) {
    const body = method === "GET" ? undefined : {};
    assert.equal((await request(null, method, body, target)).status, 401);
    assert.equal((await request(id(88), method, body, target)).status, 404);
  }
  const response = await request(owner, "POST", {});
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const { data } = await response.json();
  assert.equal(data.insight.summary, analysis.summary);
  f.archived = false;
  f.projectId = id(9);
  assert.equal((await (await request(owner, "GET")).json()).data.insight.outdated, false);
  const old = f.record;
  const guest = await request(null, "POST", { messages: [{ role: "user", content: "Draft slides" },
    { role: "user", content: "Generate insights." }] }, "ai/guest/insights");
  assert.equal(guest.status, 200);
  assert.equal(f.record, old);
  assert.deepEqual(calls.slice(-4), ["owner", "global", "guest", "global"]);
  assert.equal((await request(null, "POST", { messages: [{ role: "system", content: "bad" }] }, "ai/guest/insights")).status, 400);
});
