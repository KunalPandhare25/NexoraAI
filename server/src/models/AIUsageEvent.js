import mongoose from "mongoose";
import "../config/env.js";

export const retentionDays = Number(process.env.AI_USAGE_RETENTION_DAYS ?? 180);
if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650)
  throw Error("AI_USAGE_RETENTION_DAYS must be an integer from 1 to 3650.");

export const purposes = ["chat", "regenerate", "edit", "insights"];
export const statuses = ["successful", "failed", "cancelled", "timed_out", "rate_limited"];
export const categories = ["provider_rate_limit", "local_rate_limit", "provider_unavailable",
  "request_timeout", "invalid_response", "network_failure", "user_cancellation", "internal_failure", "unknown"];
export const modelPattern = /^[a-z0-9][a-z0-9._:/-]{0,149}$/i;
const measurement = { type: Number, min: 0, default: null };
const schema = new mongoose.Schema({
  requestKey: { type: String, required: true, unique: true, match: /^[a-f0-9]{64}$/ },
  userId: { type: mongoose.Schema.Types.ObjectId, default: null },
  audience: { type: String, required: true, enum: ["guest", "authenticated"] },
  provider: { type: String, enum: ["gemini"], default: null },
  model: { type: String, match: modelPattern, default: null },
  purpose: { type: String, enum: purposes, required: true },
  status: { type: String, enum: statuses, required: true },
  errorCategory: { type: String, enum: categories, default: null },
  startedAt: { type: Date, required: true },
  completedAt: { type: Date, required: true },
  durationMs: measurement, firstTextMs: measurement,
  inputTokens: measurement, outputTokens: measurement, totalTokens: measurement,
  instructions: Boolean, knowledge: Boolean, memory: Boolean,
}, { strict: "throw", versionKey: false, bufferCommands: false });
schema.index({ startedAt: 1 }, { expireAfterSeconds: retentionDays * 86400 });
for (const key of ["model", "purpose", "status", "audience"]) schema.index({ [key]: 1, startedAt: 1 });
export default mongoose.models.AIUsageEvent || mongoose.model("AIUsageEvent", schema);
