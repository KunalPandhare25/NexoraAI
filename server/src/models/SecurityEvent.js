import mongoose from "mongoose";
import "./../config/env.js";

function integer(name, fallback, max) {
  const n = Number(process.env["SECURITY_" + name] ?? fallback);
  if (!Number.isInteger(n) || n < 1 || n > max) throw Error("Invalid SECURITY_" + name);
  return n;
}
export const retention = integer("RETENTION_DAYS", 90, 365);
export const exportLimit = integer("EXPORT_LIMIT", 5000, 10000);
export const windowMinutes = integer("WINDOW_MINUTES", 10, 60);
export const threshold = integer("ALERT_THRESHOLD", 5, 100);
export const rules = {
  registration: ["authentication", "Info", "success", "Account registered"],
  login: ["authentication", "Info", "success", "Login succeeded"],
  login_failed: ["authentication", "Warning", "denied", "Login rejected"],
  suspended_login: ["authentication", "High", "denied", "Suspended account login rejected"],
  logout: ["session", "Info", "success", "Signed out"],
  replay: ["session", "Critical", "denied", "Revoked refresh token reused or rotation conflict"],
  revoke: ["session", "Info", "success", "Sessions revoked"],
  suspend: ["account", "Warning", "success", "Account suspended"],
  reactivate: ["account", "Info", "success", "Account reactivated"],
  unauthorized: ["access", "Warning", "denied", "Authentication required"],
  invalid_credentials: ["access", "Warning", "denied", "Invalid or expired credentials"],
  admin_denied: ["access", "High", "denied", "Administrator permission denied"],
  csrf: ["validation", "Warning", "denied", "Session verification failed"],
  origin: ["validation", "Warning", "denied", "Origin rejected"],
  protected_fields: ["validation", "Warning", "denied", "Protected account fields rejected"],
  rate_limit: ["traffic", "Warning", "blocked", "Request limited"],
};
export const patterns = ["login_failed", "admin_denied", "rate_limit", "csrf", "origin"];
for (const type of patterns) rules["repeated_" + type] =
  ["alert", "High", "detected", "Repeated " + type.replaceAll("_", " ")];
export const routes = ["auth", "admin", "ai", "shares", "projects", "conversations", "bookmarks", "other"];
const choice = values => ({ type: String, required: true, enum: [...new Set(values)] });
const schema = new mongoose.Schema({
  createdAt: { type: Date, default: Date.now, required: true },
  type: choice(Object.keys(rules)),
  category: choice(Object.values(rules).map(v => v[0])),
  severity: choice(Object.values(rules).map(v => v[1])),
  outcome: choice(Object.values(rules).map(v => v[2])),
  description: choice(Object.values(rules).map(v => v[3])),
  account: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  route: choice(routes),
  correlation: { type: String, required: true, match: /^[a-f0-9-]{36}$/ },
  source: { type: String, match: /^[a-f0-9]{32}$/, select: false },
  count: { type: Number, min: 1, max: 100 },
  minutes: { type: Number, min: 1, max: 60 },
}, { strict: "throw", versionKey: false, bufferCommands: false });
schema.pre("validate", function () {
  const expected = Object.hasOwn(rules, this.type) && rules[this.type];
  if (!expected || expected.some((v,i) => v !== [this.category,this.severity,this.outcome,this.description][i]))
    this.invalidate("type", "Inconsistent classification");
  if (this.category === "alert" ? !Number.isInteger(this.count) || !Number.isInteger(this.minutes)
    : this.count != null || this.minutes != null) this.invalidate("count", "Invalid detection context");
});
schema.index({ createdAt: 1 }, { expireAfterSeconds: retention * 86400 });
for (const field of ["type", "category", "severity", "account"])
  schema.index({ [field]: 1, createdAt: -1 });
export default mongoose.model("SecurityEvent", schema);
