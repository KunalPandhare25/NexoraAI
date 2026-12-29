const day = 86400000;
const stamp = ms => new Date(ms).toISOString().slice(0, 10);
const entities = ["users", "conversations", "projects", "projectFiles", "savedMessages", "sharedConversations"];
const metrics = [...entities, "userMessages", "aiResponses", "activeUsers"];

export function reportingWindow(query, now = new Date()) {
  const invalid = () => { throw Object.assign(Error("Invalid analytics range."), { statusCode: 400 }); };
  const today = Date.parse(stamp(now));
  const { range = "30", start, end } = query;
  let first, last;
  if (range === "custom") {
    const parse = value => {
      if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) invalid();
      const ms = Date.parse(value);
      if (!Number.isFinite(ms) || ms < 0 || stamp(ms) !== value) invalid();
      return ms;
    };
    first = parse(start);
    last = parse(end);
    if (Object.keys(query).length !== 3 || last > today || last < first || last - first >= 90 * day) invalid();
  } else {
    if (!["7", "30", "90"].includes(range) || Object.keys(query).some(k => k !== "range")) invalid();
    first = today - (Number(range) - 1) * day;
    last = today;
  }
  const span = last - first + day;
  const until = Math.min(last + day, now.getTime());
  const interval = offset => ({ start: stamp(first - offset), end: stamp(last - offset),
    endExclusive: new Date(until - offset).toISOString() });
  return { current: interval(0), previous: interval(span), partial: last === today, days: span / day };
}

const dateKey = { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "+00:00" } };
const sumIf = condition => ({ $sum: { $cond: [condition, 1, 0] } });
const user = { $eq: ["$role", "user"] };
const assistant = { $and: [{ $eq: ["$role", "assistant"] }, { $eq: ["$status", "complete"] }] };

// Collapse messages before joining their owners. Only aggregate counters leave MongoDB.
export function activityPipeline(match, start) {
  const ownerCounts = {
    userMessages: { $sum: "$userMessages" }, aiResponses: { $sum: "$aiResponses" },
    known: { $max: "$known" }, uncertain: { $max: "$uncertain" },
  };
  const summarize = key => [
    { $group: { _id: { key, owner: "$owner" }, ...ownerCounts } },
    { $group: { _id: "$_id.key", userMessages: { $sum: "$userMessages" },
      aiResponses: { $sum: "$aiResponses" }, activeUsers: { $sum: "$known" },
      unknown: sumIf({ $gt: ["$uncertain", "$known"] }) } },
  ];
  return [
    { $match: match },
    { $group: { _id: { date: dateKey, chat: "$conversationId" },
      userMessages: sumIf(user), aiResponses: sumIf(assistant),
      generated: sumIf({ $and: [user, { $eq: [{ $type: "$generationId" }, "string"] }] }) } },
    { $lookup: { from: "conversations", localField: "_id.chat", foreignField: "_id", as: "chat" } },
    { $project: { userMessages: 1, aiResponses: 1, generated: 1,
      owner: { $first: "$chat.userId" }, imported: { $first: "$chat.guestImportId" } } },
    { $set: {
      known: { $cond: [{ $and: [{ $ne: [{ $ifNull: ["$owner", null] }, null] },
        { $gt: ["$userMessages", 0] }, { $or: [{ $gt: ["$generated", 0] },
          { $ne: [{ $type: "$imported" }, "string"] }] }] }, 1, 0] },
      uncertain: { $cond: [{ $gt: ["$userMessages", 0] }, 1, 0] },
    } },
    { $facet: { daily: summarize("$_id.date"),
      periods: summarize({ $cond: [{ $gte: ["$_id.date", start] }, "current", "previous"] }) } },
  ];
}

export function comparison(value, prior) {
  if (value == null || prior == null || prior === 0) return null;
  return Math.round((value - prior) * 1000 / prior) / 10;
}

export async function analytics(models, query, now = new Date()) {
  const period = reportingWindow(query, now);
  const match = { $or: [period.previous, period.current].map(window => ({
    createdAt: { $gte: new Date(window.start), $lt: new Date(window.endExclusive) },
  })) };
  const run = async (model, pipeline, hint) => model.aggregate(pipeline)
    .option({ maxTimeMS: 8000, ...(hint && { hint }) });
  const count = async model => model.countDocuments({}).hint("_id_").maxTimeMS(5000);
  const dailyCounts = [{ $match: match }, { $group: { _id: dateKey, count: { $sum: 1 } } }];
  const [counts, [accounts], [activity], messages] = await Promise.all([
    Promise.all(entities.filter(key => key !== "users").map(async key => {
      const model = models[key];
      const [daily, total] = await Promise.all([
        run(model, dailyCounts),
        count(model),
      ]);
      return { key, daily, total };
    })),
    // Lifetime status already scans the account index. Emit at most 180 UTC buckets alongside it.
    run(models.users, [{ $project: { _id: 0, createdAt: 1, isActive: 1 } }, { $facet: {
      daily: dailyCounts,
      statuses: [{ $group: { _id: null, users: { $sum: 1 },
        enabled: sumIf({ $eq: ["$isActive", true] }), disabled: sumIf({ $eq: ["$isActive", false] }) } }],
    } }],
      { createdAt: 1, isActive: 1 }),
    run(models.messages, activityPipeline(match, period.current.start)),
    run(models.messages, [{ $group: { _id: null, messages: { $sum: 1 },
      userMessages: sumIf(user), aiResponses: sumIf(assistant) } }],
      { createdAt: 1, role: 1, status: 1 }),
  ]);
  const { daily, statuses } = accounts ?? { daily: [], statuses: [] };
  counts.push({ key: "users", daily });
  const lifetime = Object.fromEntries(counts.map(row => [row.key, row.total]));
  for (const key of ["users", "enabled", "disabled"]) lifetime[key] = statuses[0]?.[key] ?? 0;
  for (const key of ["messages", "userMessages", "aiResponses"]) lifetime[key] = messages[0]?.[key] ?? 0;
  const empty = () => Object.fromEntries(metrics.map(k => [k, 0]));
  const rows = new Map(Array.from({ length: period.days * 2 }, (_, i) => {
    const date = stamp(Date.parse(period.previous.start) + day * i);
    return [date, { date, ...empty() }];
  }));
  for (const { key, daily } of counts) for (const row of daily) rows.get(row._id)[key] = row.count;
  for (const row of activity.daily) Object.assign(rows.get(row._id), {
    userMessages: row.userMessages, aiResponses: row.aiResponses,
    activeUsers: row.unknown ? null : row.activeUsers,
  });
  const totals = { current: empty(), previous: empty() };
  for (const row of rows.values()) {
    const target = row.date >= period.current.start ? totals.current : totals.previous;
    for (const key of metrics) if (key !== "activeUsers") target[key] += row[key];
  }
  for (const row of activity.periods) totals[row._id].activeUsers = row.unknown ? null : row.activeUsers;
  const changes = Object.fromEntries(metrics.map(key => [key, comparison(totals.current[key], totals.previous[key])]));
  return { period, lifetime, ...totals, changes, daily: [...rows.values()].slice(period.days),
    generatedAt: now.toISOString() };
}
