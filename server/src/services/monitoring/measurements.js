import { monitorEventLoopDelay } from "node:perf_hooks";
import { version } from "node:process";
import pkg from "../../../package.json" with { type: "json" };
import env from "../../config/env.js";

export const round = n => Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
export const categories = ["authentication", "conversations", "generation", "projects", "administration", "other"];
export const bands = ["1xx", "2xx", "3xx", "4xx", "5xx"];
const routes = new Map([["auth", "authentication"], ["conversations", "conversations"],
  ["ai", "generation"], ["projects", "projects"], ["admin", "administration"]]);

// Called at the /api mount. No path, parameter or request object is retained.
export function classify(path) {
  const value = path.split("?")[0].toLowerCase();
  if (/^\/(health|admin\/(system|me))(\/|$)/.test(value)) return null;
  if (/^\/conversations\/[^/]+\/insights\/?$/.test(value)) return "generation";
  return routes.get(value.split("/")[1]) ?? "other";
}

function accumulator() {
  // Constant-space logarithmic bins with at most 2% rounding above one millisecond.
  const bins = new Float64Array(1024);
  const step = Math.log(1.02);
  let total = 0, completed = 0;
  function percentile(fraction) {
    if (!completed) return null;
    let rank = Math.ceil(completed * fraction);
    for (let i = 0; i < bins.length; i++) {
      rank -= bins[i];
      if (rank <= 0) return round(Math.expm1(i * step));
    }
    return null;
  }
  const counts = { requests: 0, cancelled: 0, ...Object.fromEntries(bands.map(key => [key, 0])) };
  return {
    start() { counts.requests++; },
    finish(code, duration) {
      if (code == null) { counts.cancelled++; return; }
      completed++;
      counts[Math.floor(code / 100) + "xx"]++;
      total += duration;
      bins[Math.min(bins.length - 1, Math.ceil(Math.log1p(duration) / step))]++;
    },
    read() {
      return { ...counts, completed, averageMs: round(total / completed),
        medianMs: percentile(0.5), p95Ms: percentile(0.95),
        clientErrorRate: round(counts["4xx"] * 100 / completed),
        serverErrorRate: round(counts["5xx"] * 100 / completed) };
    },
  };
}

export function requestMeter(clock = () => performance.now()) {
  const fresh = () => Object.fromEntries(["all", "normal", "stream", ...categories].map(k => [k, accumulator()]));
  let stats = fresh();
  return {
    middleware(req, res, next) {
      const category = classify(req.path);
      if (!category || req.method === "OPTIONS") return next();
      const keys = ["all", category, /^\/ai\/(guest\/)?chat\/stream\/?$/i.test(req.path) ? "stream" : "normal"];
      for (const key of keys) stats[key].start();
      const start = clock();
      let done = false;
      const end = code => {
        if (done) return;
        done = true;
        const duration = Math.max(0, clock() - start);
        for (const key of keys) stats[key].finish(code, duration);
      };
      res.once("finish", () => end(res.statusCode));
      res.once("close", () => end(res.writableFinished ? res.statusCode : null));
      next();
    },
    drain() {
      const prior = stats;
      stats = fresh();
      return Object.fromEntries(Object.entries(prior).map(([k, v]) => [k, v.read()]));
    },
  };
}

export function runtimeMeter(proc = process, clock = () => performance.now(), loop = monitorEventLoopDelay({ resolution: 10 })) {
  const startedAt = new Date(Date.now() - proc.uptime() * 1000);
  let baseline, at;
  return {
    start() { loop.enable(); baseline = proc.cpuUsage(); at = clock(); },
    stop() { loop.disable(); },
    read() {
      const now = clock(), cpu = proc.cpuUsage(), memory = proc.memoryUsage();
      const elapsed = now - at;
      const cpuPercent = baseline && elapsed >= 100 ?
        round((cpu.user + cpu.system - baseline.user - baseline.system) / (elapsed * 10)) : null;
      baseline = cpu;
      at = now;
      const loopP95Ms = loop.count ? round(loop.percentile(95) / 1e6) : null;
      loop.reset();
      return { startedAt, uptimeSeconds: Math.floor(proc.uptime()), node: version,
        application: pkg.version, environment: env.nodeEnv, cpuPercent,
        intervalMs: round(elapsed), loopP95Ms, rss: memory.rss, heapUsed: memory.heapUsed,
        heapTotal: memory.heapTotal, heapPercent: round(memory.heapUsed * 100 / memory.heapTotal) };
    },
  };
}

export function passiveMeter() {
  let results = {};
  return {
    record(key, success) {
      const row = results[key] ??= { successes: 0, failures: 0 };
      row[success ? "successes" : "failures"]++;
      row.checkedAt = new Date();
    },
    drain() { const previous = results; results = {}; return previous; },
  };
}
export const operations = passiveMeter();
export const requests = requestMeter();
