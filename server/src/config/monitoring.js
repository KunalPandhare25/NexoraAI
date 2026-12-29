import "./env.js";

function integer(key, fallback, min, max) {
  const value = Number(process.env[key] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) throw Error("Invalid " + key);
  return value;
}

export const settings = {
  interval: integer("SYSTEM_SAMPLE_SECONDS", 60, 30, 300),
  days: integer("SYSTEM_RETENTION_DAYS", 7, 1, 30),
  pingMs: integer("SYSTEM_PING_TIMEOUT_MS", 2000, 100, 5000),
  window: integer("SYSTEM_GEMINI_WINDOW_MINUTES", 15, 1, 60),
  minimum: integer("SYSTEM_GEMINI_MIN_SAMPLES", 5, 2, 1000),
  warn: integer("SYSTEM_GEMINI_DEGRADED_PERCENT", 20, 1, 99),
  critical: integer("SYSTEM_GEMINI_UNAVAILABLE_PERCENT", 80, 2, 100),
  slowMs: integer("SYSTEM_GEMINI_SLOW_MS", 15000, 100, 120000),
};
if (settings.warn >= settings.critical) throw Error("Invalid Gemini monitoring thresholds.");
