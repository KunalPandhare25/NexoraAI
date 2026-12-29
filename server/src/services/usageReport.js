import Events, { categories, modelPattern, purposes, retentionDays, statuses } from "../models/AIUsageEvent.js";
import { reportingWindow, comparison } from "./adminAnalytics.js";

const day = 86400000;
const maxModels = 1000;
const tokens = ["inputTokens", "outputTokens", "totalTokens"];
const features = ["instructions", "knowledge", "memory"];
const count = condition => ({ $sum: { $cond: [condition, 1, 0] } });
const match = (field, value) => count({ $eq: ["$" + field, value] });
const measured = key => count({ $isNumber: "$" + key });
const date = { $dateToString: { format: "%Y-%m-%d", date: "$startedAt", timezone: "+00:00" } };
const fields = {
  requests: { $sum: 1 }, successful: match("status", "successful"),
  failed: count({ $in: ["$status", ["failed", "timed_out", "rate_limited"]] }),
  cancelled: match("status", "cancelled"), timedOut: match("status", "timed_out"),
  rateLimited: match("status", "rate_limited"), guest: match("audience", "guest"),
  authenticated: match("audience", "authenticated"), beforeProvider: match("provider", null),
  durationSamples: measured("durationMs"), firstTextSamples: measured("firstTextMs"),
  averageMs: { $avg: "$durationMs" }, firstTextMs: { $avg: "$firstTextMs" },
};
for (const key of tokens) {
  fields[key] = { $sum: "$" + key };
  fields[key + "Samples"] = measured(key);
}
for (const key of features) fields[key] = match(key, true);
for (const key of purposes) fields[key] = match("purpose", key);
for (const key of categories) fields[key] = match("errorCategory", key);
const percentiles = { $percentile: { input: "$durationMs", p: [0.5, 0.95], method: "approximate" } };
const round = value => Number.isFinite(value) ? Math.round(value * 100) / 100 : null;

export function usageFilters(query, now) {
  const { model, purpose, status, audience, ...dates } = query;
  const period = reportingWindow(dates, now);
  const filter = {};
  for (const [key, value, allowed] of [["purpose", purpose, purposes], ["status", status, statuses],
    ["audience", audience, ["guest", "authenticated"]], ["model", model, null]]) {
    if (value === undefined) continue;
    if (typeof value !== "string" || !(allowed ? allowed.includes(value) : modelPattern.test(value)))
      throw Object.assign(Error("Invalid usage filter."), { statusCode: 400 });
    filter[key] = value;
  }
  return { period, filter };
}

function metrics(row = {}) {
  const result = {};
  for (const key of Object.keys(fields)) result[key] = row[key] ?? 0;
  result.successRate = result.requests ? round(result.successful * 100 / result.requests) : null;
  for (const key of tokens) {
    const samples = result[key + "Samples"];
    if (!samples) result[key] = null;
    result[key + "Coverage"] = result.requests ? round(100 * samples / result.requests) : null;
  }
  result.averageMs = round(row.averageMs);
  result.firstTextMs = round(row.firstTextMs);
  if (row.percentiles || !row._id) {
    result.medianMs = result.durationSamples ? round(row.percentiles?.[0]) : null;
    result.p95Ms = result.durationSamples ? round(row.percentiles?.[1]) : null;
  }
  return result;
}

export async function usageReport(query, Model = Events, now = new Date()) {
  const { period, filter } = usageFilters(query, now);
  const cutoff = now.getTime() - retentionDays * day;
  const run = async pipeline => Model.aggregate(pipeline).option({ maxTimeMS: 8000 });
  async function summarize(window, detailed) {
    const startedAt = { $gte: new Date(Math.max(cutoff, Date.parse(window.start))), $lt: new Date(window.endExclusive) };
    const [data] = await run([
      { $match: { ...filter, startedAt } },
      { $facet: {
        summary: [{ $group: { _id: null, ...fields, percentiles } }],
        users: [{ $match: { userId: { $ne: null } } }, { $group: { _id: "$userId" } }, { $count: "count" }],
        ...(detailed && {
          daily: [{ $group: { _id: date, ...fields } }],
          models: [{ $match: { model: { $ne: null } } },
            { $group: { _id: "$model", ...fields, percentiles } }, { $sort: { requests: -1, _id: 1 } },
            { $limit: maxModels + 1 }],
        }),
      } },
    ]);
    if (data.models?.length > maxModels)
      throw Object.assign(Error("Narrow the reporting period."), { statusCode: 422 });
    return { ...data, summary: { ...metrics(data.summary[0]), users: data.users[0]?.count ?? 0 } };
  }
  const [selected, prior, earliest] = await Promise.all([
    summarize(period.current, true), summarize(period.previous, false),
    run([{ $match: { startedAt: { $gte: new Date(cutoff) } } }, { $sort: { startedAt: 1 } },
      { $limit: 1 }, { $project: { _id: 0, startedAt: 1 } }]),
  ]);
  const first = earliest[0]?.startedAt ?? null;
  const current = selected.summary;
  const previous = prior.summary;
  const comparable = first && first <= new Date(period.previous.start);
  const changes = Object.fromEntries(Object.keys(current).map(key =>
    [key, comparable ? comparison(current[key], previous[key]) : null]));
  const byDay = new Map(selected.daily.map(row => [row._id, row]));
  const daily = Array.from({ length: period.days }, (_, i) => {
    const ms = Date.parse(period.current.start) + day * i;
    const date = new Date(ms).toISOString().slice(0, 10);
    const available = first != null && ms + day > first.getTime();
    return { date, available, ...(available && metrics(byDay.get(date))) };
  });
  const models = selected.models.filter(row => modelPattern.test(row._id))
    .map(row => ({ model: row._id, ...metrics(row) }));
  return { period, current, previous, changes, daily, models, firstRecordedAt: first,
    comparable: Boolean(comparable), retentionDays, generatedAt: now.toISOString() };
}

function cell(value) {
  const text = String(value ?? "").replace(/[\r\n\t]/g, " ");
  const prefix = /^[\s\p{C}]*[=+@\-＝＋＠－]/u.test(text) ? "'" : "";
  return '"' + prefix + text.replaceAll('"', '""') + '"';
}

export function usageCsv(report) {
  const keys = Object.keys(report.current);
  const rows = [["Scope", "Label", ...keys]];
  const add = (name, label, row) => rows.push([name, label, ...keys.map(k => row[k])]);
  for (const key of ["current", "previous"]) {
    const window = report.period[key];
    const unavailable = key === "previous" ? !report.comparable : !report.daily.some(day => day.available);
    add(key, window.start + " to " + window.endExclusive + " (exclusive)" +
      (unavailable ? " - insufficient history" : ""), unavailable ? {} : report[key]);
  }
  for (const row of report.daily) add("UTC day", row.date, row);
  for (const row of report.models) add("Model", row.model, row);
  return "\uFEFF" + rows.map(row => row.map(cell).join(",")).join("\r\n");
}
