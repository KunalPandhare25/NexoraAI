import { settings } from "../../config/monitoring.js";
import { round } from "./measurements.js";

export async function bounded(operation, ms) {
  const controller = new AbortController();
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(Object.assign(Error("Check timed out"), { name: "TimeoutError" }));
        controller.abort();
      }, ms);
    });
    return await Promise.race([operation(controller.signal), timeout]);
  } finally { clearTimeout(timer); }
}

export function databaseCheck(connection, ms = settings.pingMs) {
  let failures = 0, lastSuccess = null, lastFailure = null;
  return async () => {
    const state = ["disconnected", "connected", "connecting", "disconnecting"][connection.readyState] ?? "unknown";
    let latency = null, issue = null;
    if (state !== "connected") issue = "disconnected";
    else {
      try {
        const start = performance.now();
        await bounded(signal => connection.db.command({ ping: 1 }, { signal, timeoutMS: ms }), ms);
        latency = round(performance.now() - start);
        lastSuccess = new Date();
        failures = 0;
      } catch (error) {
        issue = /timeout/i.test(error?.name) ? "timeout" : "ping_failed";
      }
    }
    if (issue) { failures++; lastFailure = issue; }
    else if (latency > 500) issue = "slow_ping";
    const status = state === "unknown" ? "unknown" :
      failures >= 2 ? "unavailable" : issue ? "degraded" : "operational";
    return { service: "mongodb", status, checkedAt: new Date(), state, latency, lastSuccess, failures, lastFailure, issue };
  };
}

const count = condition => ({ $sum: { $cond: [condition, 1, 0] } });
const success = { $eq: ["$status", "successful"] };
const failure = { $in: ["$status", ["failed", "timed_out", "rate_limited"]] };

export async function geminiCheck(Events, config = settings, now = new Date()) {
  const unknown = { service: "gemini", status: "unknown", checkedAt: now, minutes: config.window,
    minimum: config.minimum, issue: "telemetry_unavailable" };
  try {
    const [row] = await bounded(signal => Events.aggregate([
      { $match: { startedAt: { $gte: new Date(+now - config.window * 60000), $lte: now },
        provider: "gemini", status: { $ne: "cancelled" }, errorCategory: { $ne: "internal_failure" } } },
      { $group: { _id: null, successes: count(success), failures: count(failure),
        timeouts: count({ $eq: ["$status", "timed_out"] }),
        limited: count({ $eq: ["$errorCategory", "provider_rate_limit"] }),
        latency: { $avg: "$durationMs" },
        lastSuccess: { $max: { $cond: [success, "$completedAt", null] } },
        lastFailure: { $max: { $cond: [failure, "$completedAt", null] } } } },
    ]).option({ maxTimeMS: 2500, signal }), 3000);
    const successes = row?.successes ?? 0, failures = row?.failures ?? 0;
    const samples = successes + failures, rate = failures * 100 / samples;
    const latency = round(row?.latency);
    const status = samples < config.minimum ? "unknown" : rate >= config.critical ? "unavailable" :
      rate >= config.warn || latency >= config.slowMs ? "degraded" : "operational";
    const issue = samples < config.minimum ? "insufficient_samples" : rate >= config.warn ? "provider_errors" :
      latency >= config.slowMs ? "slow_generation" : null;
    return { ...unknown, status, issue, successes, failures, latency, samples, timeouts: row?.timeouts ?? 0,
      limited: row?.limited ?? 0, lastSuccess: row?.lastSuccess ?? null, lastFailure: row?.lastFailure ?? null };
  } catch { return unknown; }
}

export function serviceCheck(service, successes, failures, checkedAt) {
  const n = successes + failures;
  const status = !n ? "unknown" : failures >= 3 && !successes ? "unavailable" :
    failures && failures / n >= 0.05 ? "degraded" : "operational";
  const issue = ["unknown", "operational"].includes(status) ? null :
    service === "documents" ? "worker_failure" : service === "analytics" ? "write_failure" : "server_errors";
  return { service, status, checkedAt, successes, failures, issue };
}

export function incidentTracker() {
  const states = new Map();
  return function observe({ service, status, issue, checkedAt }) {
    const state = states.get(service) ?? { count: 0 };
    states.set(service, state);
    if (state.candidate !== status) {
      state.count = 0;
      state.candidate = status;
      state.since = checkedAt;
    }
    if (status === "unknown" || ++state.count < 2) return;
    if (status === "operational") {
      if (!state.active) return;
      const resolved = { ...state.active, recoveredAt: checkedAt };
      state.active = null;
      return resolved;
    }
    if (state.active && (state.active.severity === status || status !== "unavailable")) return;
    state.active = { service, severity: status, category: issue,
      startedAt: state.active?.startedAt ?? state.since, recoveredAt: null };
    return state.active;
  };
}
