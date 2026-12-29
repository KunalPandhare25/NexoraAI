import { trackWrite } from "./monitoring/drain.js";
import { randomBytes, createHmac, randomUUID } from "node:crypto";
import { REFRESH_COOKIE_NAME } from "../utils/auth.constants.js";
import Event, { rules, routes, patterns, windowMinutes, threshold } from "../models/SecurityEvent.js";

const key = randomBytes(32);
export const diagnostics = { failures: 0, lastFailure: null };
export function monitorSecurity(write = row => Event.create(row), now = Date.now) {
  const buckets = new Map();
  let pending = 0;
  async function persist(row) {
    if (pending >= 64) return failure();
    pending++;
    try { await write(row); } catch { failure(); } finally { pending--; }
  }
  function failure() {
    diagnostics.failures++;
    if (!diagnostics.lastFailure || now() - diagnostics.lastFailure > 60000)
      console.warn("Security event persistence incomplete");
    diagnostics.lastFailure = new Date(now());
  }
  return (req, res, next) => {
    const group = (req.path.split("/", 3)[1] || "").toLowerCase();
    const route = routes.includes(group) ? group : "other";
    const restoration = /^\/auth\/(csrf|refresh)\/?$/i.test(req.path);
    const correlation = randomUUID();
    const seen = new Set();
    function record(type, account = req.authUser?.id) {
      if (seen.has(type) || !Object.hasOwn(rules, type)) return;
      seen.add(type);
      const context = { correlation, route };
      if (/^[a-f\d]{24}$/i.test(String(account))) context.account = String(account);
      function emit(name, details = {}) {
        const [category, severity, outcome, description] = rules[name];
        void trackWrite(() => persist({ ...context, ...details, type: name, category, severity, outcome, description }));
      }
      if (!patterns.includes(type) || !req.ip) return emit(type);
      context.source = createHmac("sha256", key).update(req.ip).digest("hex").slice(0, 32);
      emit(type);
      const id = type + context.source;
      const time = now();
      const bucket = buckets.get(id) ?? { hits: [], last: 0 };
      const cutoff = time - windowMinutes * 60000;
      if (bucket.last <= cutoff) bucket.alerted = false;
      bucket.last = time;
      bucket.hits = bucket.hits.filter(t => t > cutoff).slice(1 - threshold);
      if (threshold === 1) bucket.hits = [];
      bucket.hits.push(time);
      buckets.delete(id);
      if (buckets.size >= 10000) buckets.delete(buckets.keys().next().value);
      buckets.set(id, bucket);
      if (!bucket.alerted && bucket.hits.length >= threshold) {
        bucket.alerted = true;
        emit("repeated_" + type, { count: threshold, minutes: windowMinutes });
      }
    }
    req.security = record;
    res.once("finish", () => {
      if (res.statusCode === 429 && (req.rateLimit?.used > req.rateLimit?.limit || res.hasHeader("Retry-After")))
        record("rate_limit");
      if (restoration && !req.cookies?.[REFRESH_COOKIE_NAME]) return;
      if (!seen.size && res.statusCode === 401)
        record(req.get("authorization") || route === "auth" ? "invalid_credentials" : "unauthorized");
    });
    next();
  };
}
