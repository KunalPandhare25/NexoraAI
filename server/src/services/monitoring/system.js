import { randomUUID } from "node:crypto";
import { connection } from "../../config/db.js";
import { settings } from "../../config/monitoring.js";
import Events from "../../models/AIUsageEvent.js";
import { Incident, Sample, columns, issues, services } from "../../models/SystemMetrics.js";
import { requests, operations, runtimeMeter } from "./measurements.js";
import { bounded, databaseCheck, geminiCheck, incidentTracker, serviceCheck } from "./checks.js";

const pageSize = 240;
const incidentSize = 10;
const date = value => value instanceof Date && Number.isFinite(+value) ? value : null;
const number = value => Number.isFinite(value) ? value : null;
const publicSample = row => ({ time: date(row.time), ...Object.fromEntries(columns.map(k => [k, number(row[k])])) });
function publicIncident(row) {
  return { service: services.includes(row.service) ? row.service : "unknown",
    severity: ["degraded", "unavailable"].includes(row.severity) ? row.severity : "unknown",
    category: issues.includes(row.category) ? row.category : "unknown",
    startedAt: date(row.startedAt), recoveredAt: date(row.recoveredAt),
    state: date(row.recoveredAt) ? "resolved" : "open" };
}

export function createMonitor({ db = connection, samples = Sample, incidents = Incident, events = Events,
  runtime = runtimeMeter(), traffic = requests, passive = operations, config = settings } = {}) {
  const run = randomUUID();
  const ping = databaseCheck(db, config.pingMs);
  const observe = incidentTracker();
  const pending = new Map();
  let latest, timer, current;
  function collect() {
    current ??= sampleOnce().finally(() => { current = undefined; });
    return current;
  }

  async function sampleOnce() {
    const time = new Date();
    const processStats = runtime.read();
    const http = traffic.drain();
    const results = passive.drain();
    const [mongo, gemini] = await Promise.all([ping(), db.readyState === 1 ? geminiCheck(events, config, time)
      : { service: "gemini", status: "unknown", issue: "telemetry_unavailable", checkedAt: time }]);
    const responses = (service, row) => serviceCheck(service, row.completed - row["5xx"], row["5xx"], time);
    const checks = [
      responses("api", http.all), mongo, gemini, responses("authentication", http.authentication),
      ...["documents", "analytics"].map(key => serviceCheck(key, results[key]?.successes ?? 0,
        results[key]?.failures ?? 0, results[key]?.checkedAt ?? null)),
    ];
    for (const check of checks) {
      const incident = observe(check);
      if (incident) pending.set(incident.service + ":" + Number(incident.startedAt), incident);
    }
    while (pending.size > 128) pending.delete(pending.keys().next().value);
    latest = { time, runtime: processStats, http, checks, interval: config.interval, days: config.days };
    if (mongo.latency == null) {
      latest.historyWriteFailed = true;
      return;
    }
    const sample = publicSample({ ...http.all, ...processStats, time,
      averageMs: http.normal.averageMs, medianMs: http.normal.medianMs, p95Ms: http.normal.p95Ms,
      pingMs: mongo.latency, normalCompleted: http.normal.completed, streamCompleted: http.stream.completed,
      streamAverageMs: http.stream.averageMs, streamMedianMs: http.stream.medianMs, streamP95Ms: http.stream.p95Ms });
    const batch = [...pending.values()];
    const writes = [bounded(signal => samples.updateOne({ run, time }, { $setOnInsert: sample },
      { upsert: true, maxTimeMS: 2500, signal }), 3000)];
    if (batch.length) writes.push(bounded(signal => incidents.bulkWrite(batch.map(item => ({
      updateOne: { filter: { run, service: item.service, startedAt: item.startedAt },
        update: { $set: item }, upsert: true },
    })), { signal, ordered: false, timeoutMS: 2500 }), 3000).then(() => pending.clear()));
    const outcomes = await Promise.allSettled(writes);
    latest.historyWriteFailed = outcomes.some(row => row.status === "rejected");
  }

  function start() {
    if (timer) return;
    runtime.start();
    const tick = () => { void collect().catch(() => {}); };
    timer = setInterval(tick, config.interval * 1000);
    timer.unref();
    tick();
  }
  function stop() {
    clearInterval(timer);
    timer = null;
    runtime.stop();
    return current;
  }

  const history = async (kind, hours, page, exporting = false) => {
    const incident = kind === "incidents";
    const Model = incident ? incidents : samples;
    const key = incident ? "startedAt" : "time";
    const size = incident ? incidentSize : exporting ? 20160 : pageSize;
    const cutoff = Date.now() - Math.min(config.days * 24, hours) * 3600000;
    const select = incident ? "service severity category startedAt recoveredAt" : "time " + columns.join(" ");
    const rows = await bounded(signal => Model.find({ run, [key]: { $gte: new Date(cutoff) } }, select)
      .sort(incident ? { startedAt: -1, service: 1 } : { time: -1 })
      .skip((page - 1) * size).limit(size + 1).maxTimeMS(5000).setOptions({ signal }).lean(), 6000);
    return { startedAt: latest?.runtime.startedAt, rows: rows.slice(0, size).map(incident ? publicIncident : publicSample),
      page, hasMore: rows.length > size, hours, interval: config.interval };
  };
  return { collect, start, stop, history, health() {
    return { ...latest, stale: !latest || Date.now() - latest.time > config.interval * 2000,
      servedAt: new Date(), scope: "current-process" };
  } };
}

export const monitor = createMonitor();
