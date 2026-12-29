import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { aggregate } from "mingo";
import { settings } from "../src/config/monitoring.js";
import { Sample, Incident } from "../src/models/SystemMetrics.js";
import { systemCsv } from "../src/routes/system.routes.js";
import { classify, passiveMeter, requestMeter, runtimeMeter } from "../src/services/monitoring/measurements.js";
import { databaseCheck, geminiCheck, incidentTracker, serviceCheck } from "../src/services/monitoring/checks.js";
import { createMonitor } from "../src/services/monitoring/system.js";

test("route categories, polling exclusions, timing, status codes, cancelled and cross-interval streams", () => {
  assert.equal(classify("/admin/system/incidents?page=2"), null);
  assert.equal(classify("/admin/me"), null);
  assert.equal(classify("/health"), null);
  assert.equal(classify("/auth/refresh"), "authentication");
  assert.equal(classify("/conversations/private/insights"), "generation");
  assert.equal(classify("/projects/private"), "projects");
  assert.equal(classify("/admin/users"), "administration");
  assert.equal(classify("/shares/private"), "other");
  let ms = 0;
  const traffic = requestMeter(() => ms);
  function begin(path) {
    const res = new EventEmitter();
    traffic.middleware({ path, headers: { authorization: "PRIVATE" }, body: "PRIVATE" }, res, () => {});
    return (statusCode, duration) => {
      ms += duration;
      res.statusCode = statusCode;
      if (statusCode) res.emit("finish");
      res.emit("close");
    };
  }
  begin("/admin/system/metrics")(200, 400);
  begin("/conversations/PRIVATE?key=PRIVATE")(201, 10);
  begin("/auth/login")(401, 20);
  begin("/projects")(503, 30);
  begin("/shares/PRIVATE")(null, 50);
  const close = begin("/ai/guest/chat/stream");
  const first = traffic.drain();
  assert.equal(first.all.requests, 5);
  assert.equal(first.all.completed, 3);
  assert.equal(first.all.cancelled, 1);
  assert.equal(first.normal.averageMs, 20);
  assert.ok(Math.abs(first.normal.medianMs - 20) < 1);
  assert.ok(Math.abs(first.normal.p95Ms - 30) < 1);
  assert.equal(first.all.clientErrorRate, 33.33);
  assert.equal(first.all.serverErrorRate, 33.33);
  assert.equal(first.authentication["4xx"], 1);
  assert.equal(first.stream.averageMs, null);
  assert.doesNotMatch(JSON.stringify(first), /PRIVATE|authorization|cookie/);
  close(200, 1300);
  const next = traffic.drain();
  assert.equal(next.stream.requests, 0);
  assert.equal(next.stream.averageMs, 1300);
  assert.equal(next.normal.completed, 0);
  assert.equal(next.all.completed, 1);
});

test("measured process CPU, heap and event loop have explicit missing states", () => {
  let clock = 0;
  const loop = { enable() {}, disable() {}, count: 0, percentile: () => 12300000, reset() {} };
  const runtime = runtimeMeter({ uptime: () => 60, cpuUsage: () => ({ user: clock * 800, system: clock * 400 }),
    memoryUsage: () => ({ rss: 2000, heapTotal: 800, heapUsed: 200, secret: "PRIVATE" }) }, () => clock, loop);
  runtime.start();
  assert.equal(runtime.read().cpuPercent, null);
  clock = 1000;
  loop.count = 2;
  const result = runtime.read();
  assert.equal(result.cpuPercent, 120);
  assert.equal(result.intervalMs, 1000);
  assert.equal(result.heapPercent, 25);
  assert.equal(result.loopP95Ms, 12.3);
  assert.equal(result.rss, 2000);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|pid|hostname|mongoUri/);
  runtime.stop();
});

test("bounded ping, safe failure categories, disconnect and reconnection", async () => {
  const db = { readyState: 1, db: { command: async () => ({ ok: 1 }) } };
  const ping = databaseCheck(db, 25);
  const healthy = await ping();
  assert.equal(healthy.status, "operational");
  assert.ok(healthy.latency >= 0);
  let aborted = false;
  db.db.command = (_cmd, { signal }) => new Promise(() => {
    signal.addEventListener("abort", () => { aborted = true; });
  });
  assert.equal((await ping()).lastFailure, "timeout");
  assert.ok(aborted);
  db.db.command = async () => { throw Error("PRIVATE mongodb://password"); };
  const failed = await ping();
  assert.equal(failed.status, "unavailable");
  assert.equal(failed.failures, 2);
  assert.equal(failed.lastSuccess, healthy.lastSuccess);
  assert.doesNotMatch(JSON.stringify(failed), /PRIVATE|password/);
  db.readyState = 0;
  assert.equal((await ping()).issue, "disconnected");
  db.readyState = 1;
  db.db.command = async () => ({ ok: 1 });
  const recovered = await ping();
  assert.equal(recovered.failures, 0);
  assert.equal(recovered.lastFailure, "disconnected");
  assert.equal(recovered.status, "operational");
});

const fakeEvents = rows => ({ aggregate: pipeline => ({ option: ({ maxTimeMS }) => {
  assert.equal(maxTimeMS, 2500);
  return aggregate(rows, pipeline);
} }) });

test("Gemini requires recent samples and excludes local limits, internal failures and cancellations", async () => {
  const now = new Date();
  const record = { provider: "gemini", status: "successful", startedAt: now, completedAt: now,
    errorCategory: null, durationMs: 500, secret: "PRIVATE" };
  const rows = [{ ...record, status: "cancelled" }, { ...record, startedAt: new Date(0) },
    { ...record, status: "failed", errorCategory: "internal_failure" },
    { ...record, provider: null, status: "rate_limited", errorCategory: "local_rate_limit" }];
  const config = { minimum: 5, warn: 20, critical: 80, window: 15, slowMs: 1000 };
  const check = () => geminiCheck(fakeEvents(rows), config, now);
  assert.equal((await check()).status, "unknown");
  rows.push(record, record, record);
  assert.equal((await check()).samples, 3);
  rows.push({ ...record, status: "timed_out" },
    { ...record, status: "rate_limited", errorCategory: "provider_rate_limit" });
  const result = await check();
  assert.equal(result.failures, 2);
  assert.equal(result.limited, 1);
  assert.equal(result.timeouts, 1);
  assert.equal(result.successes, 3);
  assert.equal(result.status, "degraded");
  assert.equal(result.latency, 500);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
  rows.splice(0, rows.length, ...Array(5).fill({ ...record, status: "failed" }));
  assert.equal((await check()).status, "unavailable");
  rows.fill(record);
  assert.equal((await check()).status, "operational");
  config.slowMs = 400;
  assert.equal((await check()).issue, "slow_generation");
  assert.equal((await geminiCheck({ aggregate() { throw Error("PRIVATE"); } })).status, "unknown");
});

test("incidents require confirmation, deduplicate, escalate and resolve once", () => {
  const monitor = incidentTracker();
  let tick = 0;
  const send = status => monitor({ service: "api", status, issue: "server_errors", checkedAt: new Date(++tick) });
  assert.equal(send("degraded"), undefined);
  assert.equal(send("operational"), undefined);
  send("degraded");
  const open = send("degraded");
  assert.equal(open.severity, "degraded");
  assert.equal(send("degraded"), undefined);
  send("unavailable");
  const escalated = send("unavailable");
  assert.equal(escalated.severity, "unavailable");
  assert.equal(escalated.startedAt, open.startedAt);
  assert.equal(send("unknown"), undefined);
  assert.equal(send("operational"), undefined);
  assert.ok(send("operational").recoveredAt instanceof Date);
  assert.equal(send("operational"), undefined);
  assert.equal(serviceCheck("authentication", 0, 0, null).status, "unknown");
  assert.equal(serviceCheck("documents", 0, 3, new Date()).status, "unavailable");
});

test("per-run history, retention, queued outage incidents, missing samples and CSV privacy", async () => {
  for (const model of [Sample, Incident]) {
    assert.ok(model.schema.indexes().some(([, opts]) => opts.expireAfterSeconds === settings.days * 86400));
    assert.ok(model.schema.indexes().some(([fields, opts]) => opts.unique && fields.run));
  }
  const db = { readyState: 0, db: { command: async () => ({ ok: 1 }) } };
  const writes = [], actions = [], runs = [];
  const runtime = { read: () => ({ startedAt: new Date(0), rss: 256, machine: "PRIVATE" }) };
  const samples = {
    updateOne(key, update) { writes.push({ ...key, ...update.$setOnInsert }); },
    find(filter) {
      runs.push(filter.run);
      assert.ok(filter.time.$gte instanceof Date);
      return {
        sort() { return this; }, skip() { return this; }, limit() { return this; },
        maxTimeMS() { return this; }, setOptions() { return this; },
        lean() { return writes.filter(row => row.run === filter.run).map(row => ({ ...row, token: "PRIVATE" })); },
      };
    },
  };
  const passive = passiveMeter();
  const config = { db, runtime, samples, traffic: requestMeter(), passive, events: fakeEvents([]),
    incidents: { bulkWrite(batch) { actions.push(...batch); } } };
  const monitor = createMonitor(config);
  assert.equal(monitor.health().stale, true);
  for (let i = 0; i < 4; i++) await monitor.collect();
  assert.equal(monitor.health().historyWriteFailed, true);
  assert.equal(writes.length, 0);
  assert.equal((await monitor.history("metrics", 1, 1)).rows.length, 0);
  db.readyState = 1;
  passive.record("analytics", true);
  await monitor.collect();
  assert.equal(monitor.health().checks.find(c => c.service === "analytics").status, "operational");
  await monitor.collect();
  assert.equal(actions.length, 2);
  assert.deepEqual(actions[0].updateOne.filter, actions[1].updateOne.filter);
  assert.ok(actions[1].updateOne.update.$set.recoveredAt);
  const history = await monitor.history("metrics", 1, 1);
  assert.equal(history.rows[0].rss, 256);
  assert.doesNotMatch(JSON.stringify(history) + systemCsv(history.rows), /PRIVATE|token|machine|run"/);
  assert.match(systemCsv([{ time: new Date(), rss: " =test" }]), /"' =test"/);
  const restarted = createMonitor(config);
  assert.equal((await restarted.history("metrics", 1, 1)).rows.length, 0);
  assert.notEqual(runs.at(-1), runs[0]);
});
