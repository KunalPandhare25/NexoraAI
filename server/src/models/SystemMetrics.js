import mongoose from "mongoose";
import { settings } from "../config/monitoring.js";

export const services = ["api", "mongodb", "gemini", "authentication", "documents", "analytics"];
export const issues = ["disconnected", "timeout", "ping_failed", "slow_ping", "server_errors",
  "provider_errors", "slow_generation", "worker_failure", "write_failure"];
export const columns = ["intervalMs", "cpuPercent", "rss", "heapUsed", "heapTotal", "heapPercent",
  "loopP95Ms", "pingMs", "requests", "completed", "cancelled", "1xx", "2xx", "3xx", "4xx", "5xx",
  "serverErrorRate", "clientErrorRate", "averageMs", "medianMs", "p95Ms", "streamAverageMs",
  "streamMedianMs", "streamP95Ms", "streamCompleted", "normalCompleted"];
const options = { versionKey: false, strict: "throw", bufferCommands: false };
const sample = new mongoose.Schema({
  run: { type: String, required: true },
  time: { type: Date, required: true },
  ...Object.fromEntries(columns.map(k => [k, Number])),
}, options);
sample.index({ run: 1, time: -1 }, { unique: true });
sample.index({ time: 1 }, { expireAfterSeconds: settings.days * 86400 });
const incident = new mongoose.Schema({
  run: { type: String, required: true },
  service: { type: String, enum: services, required: true },
  startedAt: { type: Date, required: true },
  recoveredAt: { type: Date, default: null },
  severity: { type: String, enum: ["degraded", "unavailable"], required: true },
  category: { type: String, enum: issues, required: true },
}, options);
incident.index({ run: 1, startedAt: -1, service: 1 }, { unique: true });
incident.index({ startedAt: 1 }, { expireAfterSeconds: settings.days * 86400 });
export const Sample = mongoose.model("SystemSample", sample);
export const Incident = mongoose.model("SystemIncident", incident);
