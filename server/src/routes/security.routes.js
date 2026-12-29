import { Router } from "express";
import Events, { rules, routes, exportLimit, retention } from "../models/SecurityEvent.js";
import Actions from "../models/AdminAction.js";
import { diagnostics } from "../services/security.js";
import { auditText, cell } from "./adminUsers.js";

const day = 86400000;
const timeout = 6000;
const id = /^[a-f0-9]{24}$/;
const types = Object.keys(rules);
const actions = ["suspend", "reactivate", "revoke", "promote"];
const values = index => [...new Set(Object.values(rules).map(row => row[index]))];
const options = { category: values(0), severity: values(1), type: types };
function check(ok) {
  if (!ok) throw Object.assign(Error(), { invalidReport: true });
}
const date = s => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().startsWith(s);

export function reportQuery(q, audit = false, csv = false, overview = false, now = Date.now()) {
  const fields = audit ? { action: actions } : options;
  const allowed = ["days", "from", "to"];
  if (!overview) allowed.push("search", "order", "account", ...Object.keys(fields), ...(csv ? [] : ["page"]));
  check(Object.entries(q).every(([k,v]) => allowed.includes(k) && typeof v === "string"));
  const { days = "7", from, to, page = "1", order = "desc", search = "", account } = q;
  check(["1","7","30"].includes(days) && /^[1-9]\d{0,3}$/.test(page) && ["asc","desc"].includes(order));
  let end = now, start = now - days * day;
  if (from !== undefined || to !== undefined) {
    check(q.days === undefined && date(from) && date(to) && from <= to && Date.parse(to) <= now);
    start = Date.parse(from);
    end = Math.min(now, Date.parse(to) + day);
    check(Date.parse(to) + day - start <= 90 * day && end > start);
  }
  const filter = { createdAt: { $gte: new Date(start), $lt: new Date(end) } };
  if (!audit) filter.createdAt.$gte = new Date(Math.max(start, now - retention * day));
  for (const [key,list] of Object.entries(fields)) if (q[key] !== undefined) {
    check(list.includes(q[key]));
    filter[key] = q[key];
  }
  check(search.length <= 80 && !/\p{C}/u.test(search));
  if (account !== undefined) check(id.test(account));
  const ref = value => audit ? { $or: [{ actor: value }, { target: value }] } : { account: value };
  if (account) Object.assign(filter, ref(account));
  if (search.trim()) {
    const term = search.trim().toLowerCase();
    const matches = (audit ? actions : types).filter(t =>
      (t.replaceAll("_"," ") + " " + (rules[t]?.[3] ?? "")).toLowerCase().includes(term) || t.includes(term));
    const or = [{ [audit ? "action" : "type"]: { $in: matches } }];
    if (id.test(term)) or.push({ _id: term }, ref(term));
    if (audit) or.push({ reason: new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") });
    filter.$and = [{ $or: or }];
  }
  const direction = order === "asc" ? 1 : -1;
  return { filter, start, end, now, page: +page, sort: { createdAt: direction, _id: direction } };
}

async function summarize(events, audits, { start, end, now }) {
  const cutoff = now - retention * day;
  const previous = start - (end - start);
  const step = end - start <= day ? day / 24 : day;
  const group = model => model.aggregate([
    { $match: { createdAt: { $gte: new Date(model === events ? Math.max(cutoff, previous) : previous), $lt: new Date(end) } } },
    { $group: { _id: { bucket: { $floor: { $divide: [{ $subtract: ["$createdAt", new Date(start)] }, step] } },
      type: model === events ? "$type" : "action" }, n: { $sum: 1 } } },
  ]).option({ maxTimeMS: timeout });
  const [security, admin, first, firstAudit] = await Promise.all([group(events), group(audits),
    ...[events,audits].map(m => m.findOne(m === events ? { createdAt: { $gte: new Date(cutoff) } } : {}, "createdAt")
      .sort({ createdAt: 1 }).maxTimeMS(timeout).lean())]);
  const earliest = first ? +first.createdAt : Infinity;
  const earliestAudit = firstAudit ? +firstAudit.createdAt : Infinity;
  const totals = { events: 0, login: 0, failed: 0, actions: 0, limited: 0, unauthorized: 0, sessions: 0, high: 0 };
  const prior = { ...totals };
  const counts = list => Object.fromEntries(list.map(key => [key,0]));
  const categories = counts(options.category), severity = counts(options.severity);
  const timeline = Array.from({ length: Math.ceil((end-start)/step) }, (_, i) => {
    const time = start + step*i;
    const zero = time + step <= earliest ? null : 0;
    return { time: new Date(time), events: zero, login: zero, failed: zero, actions: time + step <= earliestAudit ? null : 0 };
  });
  for (const { _id: { bucket, type }, n } of [...security,...admin]) {
    const total = bucket < 0 ? prior : totals;
    const point = timeline[bucket];
    const add = key => {
      total[key] += n;
      if (point && Object.hasOwn(point,key)) point[key] += n;
    };
    if (type === "action") { add("actions"); continue; }
    if (!types.includes(type)) throw Error();
    const [category, level] = rules[type];
    add("events");
    if (point) { categories[category] += n; severity[level] += n; }
    if (type === "login") add("login");
    if (["login_failed","suspended_login"].includes(type)) add("failed");
    if (type === "rate_limit") add("limited");
    if (category === "access") add("unauthorized");
    if (category === "session") add("sessions");
    if (["High","Critical"].includes(level)) add("high");
  }
  for (const key of Object.keys(totals)) {
    const since = key === "actions" ? earliestAudit : earliest;
    if (end <= since && !totals[key]) totals[key] = null;
    if (previous < since || (key !== "actions" && diagnostics.failures)) prior[key] = null;
  }
  return { totals, prior, timeline, categories, severity, first: first?.createdAt, firstAudit: firstAudit?.createdAt,
    partial: start < earliest, auditPartial: start < earliestAudit, diagnostics };
}

const eventFields = "createdAt type account route correlation count minutes";
const auditFields = "createdAt actor target action reason";
async function present(rows, audit, users) {
  const refs = [...new Set(rows.flatMap(r => audit ? [r.actor,r.target] : [r.account]).filter(Boolean).map(String))];
  const accounts = refs.length ? await users.find({ _id: { $in: refs } }, "fullName").limit(refs.length).maxTimeMS(timeout).lean() : [];
  const names = new Map(accounts.map(a => [String(a._id), auditText(a.fullName).slice(0,100)]));
  const label = ref => ref && id.test(String(ref)) ? (names.get(String(ref)) || "Historical account") + " · " + ref : "";
  return rows.map(r => {
    const base = { id: String(r._id), timestamp: r.createdAt.toISOString() };
    if (audit) {
      if (!actions.includes(r.action)) throw Error();
      return { ...base, administrator: r.action === "promote" ? "CLI operator" : label(r.actor),
        target: label(r.target), action: r.action, reason: auditText(r.reason), outcome: "success" };
    }
    if (!types.includes(r.type)) throw Error();
    const [category,severity,outcome,description] = rules[r.type];
    const explanation = category === "alert" && Number.isInteger(r.count) && Number.isInteger(r.minutes) &&
      r.count > 0 && r.count <= 100 && r.minutes > 0 && r.minutes <= 60 ?
      r.count + " occurrences from one source within " + r.minutes + " minutes. Indicator only." : "";
    return { ...base, type: r.type, category, severity, outcome, description, account: label(r.account),
      route: routes.includes(r.route) ? r.route : "other", explanation,
      correlation: /^[a-f0-9-]{36}$/.test(r.correlation) ? r.correlation : "" };
  });
}

export function securityRouter({ events = Events, actions: audits = Actions, users }) {
  const router = Router();
  const send = (res,data) => res.json({ status: "success", data });
  router.get("/security/overview", async (req,res) =>
    send(res, await summarize(events,audits,reportQuery(req.query,false,false,true))));
  router.get("/security/events/:id", async (req,res) => {
    check(id.test(req.params.id) && !Object.keys(req.query).length);
    const row = await events.findOne({ _id: req.params.id, createdAt: { $gte: new Date(Date.now() - retention * day) } },
      eventFields).maxTimeMS(timeout).lean();
    if (!row) return res.status(404).json({ status: "error", message: "Event unavailable." });
    send(res,(await present([row],false,users))[0]);
  });
  for (const audit of [false,true]) {
    const path = audit ? "/audit-logs" : "/security";
    router.get([audit ? path : path + "/events", path + "/export.csv"], async (req,res) => {
      const csv = req.path.toLowerCase().replace(/\/$/, "").endsWith(".csv");
      const { filter, page, sort, start, end } = reportQuery(req.query,audit,csv);
      const size = csv ? exportLimit : 20;
      const rows = await (audit ? audits : events).find(filter,audit ? auditFields : eventFields)
        .sort(sort).skip((page-1)*size).limit(size+1).maxTimeMS(timeout).lean();
      if (csv && rows.length > size) return res.status(422).json({ message: "Narrow report filters." });
      const data = await present(rows.slice(0,size),audit,users);
      if (!csv) return send(res,{ rows: data, page, more: rows.length > size && page < 9999,
        filters: audit ? { action: actions } : options, failures: audit ? 0 : diagnostics.failures });
      const fields = audit ? ["id","timestamp","administrator","target","action","reason","outcome"] :
        ["id","timestamp","type","category","account","severity","outcome","description","route","explanation"];
      const stamp = ms => new Date(ms).toISOString().slice(0,10);
      res.set("Access-Control-Expose-Headers", "Content-Disposition")
        .attachment("nexora-" + path.slice(1) + "-" + stamp(start) + "_" + stamp(end-1) + ".csv")
        .type("text/csv").send("\uFEFF" + [fields.join(","), ...data.map(r => fields.map(k => cell(r[k])).join(","))].join("\r\n"));
    });
  }
  router.use((err,req,res,next) => err.invalidReport ?
    res.status(400).json({ message: "Invalid filters or date range." }) : next(err));
  return router;
}
