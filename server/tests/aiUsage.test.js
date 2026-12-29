import assert from "node:assert/strict";
import test from "node:test";
import { aggregate } from "mingo";
import Events, { retentionDays } from "../src/models/AIUsageEvent.js";
import { usageRecorder, saveUsage } from "../src/services/aiUsage.js";

test("usage persistence limits concurrent writes and hands off slots after failure", async () => {
  const gate = Promise.withResolvers();
  let active = 0, peak = 0, calls = 0;
  const events = { async updateOne() {
    const first = ++calls === 1;
    peak = Math.max(peak, ++active);
    await gate.promise;
    active--;
    if (first) throw Error("fixture");
  } };
  const batch = Array.from({ length: 24 }, (_, requestKey) => saveUsage({ requestKey }, events));
  gate.resolve();
  const outcomes = await Promise.allSettled(batch);
  assert.equal(peak, 8);
  assert.equal(calls, batch.length);
  assert.equal(outcomes.filter(row => row.status === "rejected").length, 1);
});
import { usageReport, usageFilters, usageCsv } from "../src/services/usageReport.js";
import { createGeminiService } from "../src/services/gemini.service.js";

const messages = [{ role: "user", content: "PRIVATE prompt" }];
const userId = "a".repeat(24);
const response = { text: "PRIVATE answer", modelVersion: "gemini-demo-001",
  usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 4, totalTokenCount: 21, thoughtsTokenCount: 5 } };
const settings = { apiKey: "PRIVATE API", model: "gemini-demo", logger: {} };
const now = new Date("2026-09-30T12:00:00Z");
const fakeModel = rows => ({ aggregate: pipeline => ({ option({ maxTimeMS }) {
  assert.equal(maxTimeMS, 8000);
  return aggregate(rows, pipeline);
} }) });

test("finalization once, atomic insert only, stable scopes and retention", async () => {
  const events = [];
  for (const scope of ["one", "one", "two"]) {
    const usage = usageRecorder({ userId, scope, requestId: "logical", write: event => events.push(event) });
    usage.finish({ code: "local_limit" });
    usage.finish();
  }
  assert.equal(events.length, 3);
  assert.equal(events[0].errorCategory, "local_rate_limit");
  assert.equal(events[0].durationMs, null);
  assert.equal(events[0].provider, null);
  const stored = new Map();
  for (const row of events) {
    await new Events(row).validate();
    await saveUsage(row, { updateOne(filter, update, options) {
      assert.equal(options.upsert, true);
      assert.deepEqual(Object.keys(update), ["$setOnInsert"]);
      if (!stored.has(filter.requestKey)) stored.set(filter.requestKey, update.$setOnInsert);
    } });
  }
  assert.equal(stored.size, 2);
  assert.ok(Events.schema.indexes().some(([key, options]) => key.requestKey && options.unique));
  assert.ok(Events.schema.indexes().some(([key, options]) => key.startedAt && options.expireAfterSeconds === retentionDays * 86400));
});

test("guest streams use cumulative provider usage, missing measurements stay null and errors stay private", async () => {
  const events = [];
  const service = createGeminiService({ ...settings, writeUsage: row => events.push(row),
    async *generateContentStream() {
      yield { text: "PRIVATE", usageMetadata: { candidatesTokenCount: 2 } };
      yield { ...response, text: "" };
    }, generateContent: async () => ({ text: "OK" }) });
  await service.streamGuestReply(messages, { requestId: "guest-logical", action: "edit" });
  await service.generateGuestReply(messages);
  const [stream, plain] = events;
  assert.equal(stream.userId, null);
  assert.equal(stream.audience, "guest");
  assert.equal(stream.status, "successful");
  assert.equal(stream.purpose, "edit");
  assert.equal(stream.model, "gemini-demo-001");
  assert.equal(stream.inputTokens, 12);
  assert.equal(stream.outputTokens, 4);
  assert.equal(stream.totalTokens, 21);
  assert.ok(Number.isInteger(stream.firstTextMs));
  assert.equal(plain.firstTextMs, null);
  assert.equal(plain.totalTokens, null);
  assert.doesNotMatch(JSON.stringify(events), /PRIVATE|thoughts|guest-logical/);
  await new Events(stream).validate();
});

test("authenticated generation, retries, edits, regeneration, project features and Insights", async () => {
  const events = [];
  const turn = { messages, projectInstructions: "PRIVATE", knowledge: [{ text: "PRIVATE" }],
    memory: [{ text: "PRIVATE" }], metadata: { assistantMessageId: "test" } };
  const conversations = {
    startAiTurn: async () => turn, startStreamingAiTurn: async () => turn,
    completeAiTurn: async () => ({ message: { content: "PRIVATE" } }), finishStreamingAiTurn: async () => ({}),
  };
  const service = createGeminiService({ ...settings, conversations, writeUsage: row => events.push(row),
    generateContent: async () => response });
  await service.generateConversationReply(userId, "chat", { requestId: "request" });
  for (const action of ["edit", "regenerate"])
    await service.streamConversationReply(userId, "chat", { requestId: action, action });
  await service.generateInsights("PRIVATE", { userId, requestId: "lease" });
  await assert.rejects(service.generateInsights("PRIVATE", { messages }));
  turn.completed = true;
  turn.assistantMessage = { content: "PRIVATE" };
  await service.generateConversationReply(userId, "chat", { requestId: "request" });
  assert.deepEqual(events.map(e => e.purpose), ["chat", "edit", "regenerate", "insights", "insights"]);
  for (const row of events.slice(0, 3)) {
    assert.equal(row.audience, "authenticated");
    assert.equal(row.userId, userId);
    assert.ok(row.knowledge && row.memory && row.instructions);
    assert.equal(row.firstTextMs, null);
  }
  assert.equal(events[3].totalTokens, 21);
  assert.equal(events[4].errorCategory, "invalid_response");
  assert.doesNotMatch(JSON.stringify(events), /PRIVATE/);
});

test("stream cancellation and timeout keep available measurements", async () => {
  for (const [code, status] of [["client-disconnect", "cancelled"], ["total-timeout", "timed_out"], ["idle-timeout", "timed_out"]]) {
    const controller = new AbortController();
    const events = [];
    const service = createGeminiService({ ...settings, writeUsage: row => events.push(row),
      async *generateContentStream() { yield response; } });
    await service.streamGuestReply(messages, { signal: controller.signal, onDelta: () => controller.abort({ code }) });
    assert.equal(events.length, 1);
    assert.equal(events[0].status, status);
    assert.equal(events[0].outputTokens, 4);
  }
});

test("controlled provider error categories and writer failures never leak or break replies", async () => {
  for (const [error, category] of [[{ status: 429 }, "provider_rate_limit"], [{ status: 503 }, "provider_unavailable"],
    [{ code: "ECONNRESET" }, "network_failure"], [{ status: 504 }, "request_timeout"], [{}, "unknown"]]) {
    const events = [];
    const service = createGeminiService({ ...settings, writeUsage: row => events.push(row),
      generateContent: async () => { throw Object.assign(Error("PRIVATE error"), error); } });
    await assert.rejects(service.generateGuestReply(messages));
    assert.equal(events[0].errorCategory, category);
    assert.doesNotMatch(JSON.stringify(events), /PRIVATE/);
  }
  for (const writeUsage of [() => { throw Error(); }, async () => { throw Error(); }]) {
    const service = createGeminiService({ ...settings, writeUsage, generateContent: async () => response });
    assert.equal((await service.generateGuestReply(messages)).reply, response.text);
  }
});

test("bounded UTC filters, missing measurements and empty history", async () => {
  for (const query of [{ range: "all" }, { range: "custom", start: "2026-01-01", end: "2026-09-30" },
    { purpose: "user" }, { audience: ["guest"] }, { model: { $ne: null } }, { status: "bad" }, { userId }])
    assert.throws(() => usageFilters(query, now), { statusCode: 400 });
  const empty = await usageReport({}, fakeModel([]), now);
  assert.equal(empty.current.requests, 0);
  assert.equal(empty.current.successRate, null);
  assert.equal(empty.current.inputTokens, null);
  assert.equal(empty.current.p95Ms, null);
  assert.equal(empty.comparable, false);
  assert.equal(empty.daily.length, 30);
  assert.ok(empty.daily.every(row => !row.available));
});

test("aggregate coverage, distinct users, latency percentiles, partial prior days and CSV allowlist", async () => {
  const event = (day, opts = {}) => ({ startedAt: new Date("2026-09-" + day + "Z"),
    status: "successful", audience: "authenticated", userId, model: "gemini-test", provider: "gemini",
    purpose: "chat", durationMs: 100, inputTokens: 0, firstTextMs: null, requestKey: "PRIVATE", ...opts });
  const fixture = fakeModel([event("01"), event("22"), event("23T13:00:00"), event("24"), event("25", {
    inputTokens: 12, firstTextMs: 22, durationMs: 200, purpose: "regenerate", knowledge: true }),
    event("30", { model: "gemini-alt", durationMs: 300, inputTokens: null, audience: "guest", userId: null,
      errorCategory: "request_timeout", status: "timed_out" })]);
  const report = await usageReport({ range: "7" }, fixture, now);
  const { current } = report;
  assert.equal(current.requests, 3);
  assert.equal(current.failed, 1);
  assert.equal(current.successRate, 66.67);
  assert.equal(current.users, 1);
  assert.equal(current.inputTokens, 12);
  assert.equal(current.inputTokensCoverage, 66.67);
  assert.equal(current.totalTokens, null);
  assert.equal(current.firstTextSamples, 1);
  assert.equal(current.averageMs, 200);
  assert.equal(current.medianMs, 200);
  assert.equal(current.p95Ms, 300);
  assert.equal(report.previous.requests, 1);
  assert.equal(report.changes.requests, 200);
  assert.equal(report.daily.at(-1).request_timeout, 1);
  assert.equal(report.models.length, 2);
  const filtered = await usageReport({ range: "7", model: "gemini-test", purpose: "chat",
    audience: "authenticated", status: "successful" }, fixture, now);
  assert.equal(filtered.current.requests, 1);
  assert.equal(filtered.current.inputTokens, 0);
  report.models[0].model = " =test";
  assert.match(usageCsv(report), /"' =test"/);
  assert.doesNotMatch(JSON.stringify(report) + usageCsv(report), /PRIVATE|requestKey|userId/);
});
