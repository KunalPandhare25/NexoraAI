import { Router } from "express";
import mongoose from "mongoose";
import RefreshSession from "../models/RefreshSession.js";
import AdminAction from "../models/AdminAction.js";
import { runMongoTransaction } from "../services/conversation.service.js";

const fields = "fullName email role isActive createdAt lastLogin";
const present = ({ _id, fullName, email, role, isActive, createdAt, lastLogin }) =>
  ({ id: String(_id), fullName, email, role, isActive, createdAt, lastLogin: lastLogin ?? null });
const fail = (code = 400, message = "Invalid user management request.") => {
  throw Object.assign(new Error(message), { directoryStatus: code });
};
const limit = 1000;
const timeout = 6000;

export function directoryQuery(query, exporting = false) {
  const allowed = ["search", "role", "status", "from", "to", "sort", "order"];
  if (!exporting) allowed.push("page", "limit");
  if (Object.entries(query).some(([key, value]) => !allowed.includes(key) || typeof value !== "string")) fail();
  const { search = "", role, status, from, to, sort = "createdAt", order = "desc",
    page = "1", limit: size = "20" } = query;
  if (!/^[1-9]\d{0,4}$/.test(page) || !/^[1-9]\d?$/.test(size) || +size > 50 ||
      !["createdAt", "lastLogin", "fullName"].includes(sort) || !["asc", "desc"].includes(order) ||
      search.length > 100 || /\p{Cc}/u.test(search)) fail();
  const filter = {};
  if (search.trim()) {
    const literal = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ fullName: literal }, { email: literal }];
  }
  if (status !== undefined) {
    if (!["enabled", "suspended"].includes(status)) fail();
    filter.isActive = status === "enabled";
  }
  if (role !== undefined) {
    if (!["admin", "user"].includes(role)) fail();
    filter.role = role;
  }
  for (const date of [from, to]) {
    if (date !== undefined && (!/^\d{4}-\d\d-\d\d$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) fail();
  }
  if (from && to && from > to) fail();
  if (from || to) filter.createdAt = { ...(from && { $gte: new Date(from) }),
    ...(to && { $lt: new Date(Date.parse(to) + 86400000) }) };
  const direction = order === "asc" ? 1 : -1;
  return { filter, sort: { [sort]: direction, _id: direction }, page: +page, size: +size };
}

export function cell(value) {
  const text = String(value).replace(/[\r\n\t]/g, " ");
  const prefix = /^[\s\p{C}]*[=+@\-＝＋＠－]/u.test(text) ? "'" : "";
  return '"' + prefix + text.replaceAll('"', '""') + '"';
}

export function csv(rows) {
  const date = value => value ? new Date(value).toISOString() : "";
  return "\uFEFFFull name,Email,Role,Status,Registered UTC,Last login UTC\r\n" +
    rows.map(row => [row.fullName, row.email, row.role, row.isActive ? "Enabled" : "Suspended",
      date(row.createdAt), date(row.lastLogin)].map(cell).join(",")).join("\r\n");
}

export function auditText(input) {
  if (typeof input !== "string") return "";
  const text = input.slice(0,240);
  return /(?:mongodb(?:\+srv)?:|bearer\s|AIza[\w-]{30}|eyJ[\w-]+\.|(?:password|secret|cookie|token|api[_ -]?key)\s*[:=]|(?:\d{1,3}\.){3}\d{1,3}|(?:[a-f\d]{0,4}:){2,}[a-f\d:]+|[\w-]{40,})/i.test(text)
    ? "[redacted]" : text;
}

export async function changeAccount(models, actor, target, body, revoke) {
  if (actor === target) fail(403, "You cannot change your own account here.");
  if (body?.confirmed !== true || (!revoke && typeof body.isActive !== "boolean")) fail();
  const action = revoke ? "revoke" : body.isActive ? "reactivate" : "suspend";
  const reason = action === "suspend" && typeof body.reason === "string" ? body.reason.trim() : "";
  if (Object.keys(body).length !== (revoke ? 1 : action === "suspend" ? 3 : 2) ||
      (action === "suspend" && (!reason || reason.length > 240 || /\p{Cc}/u.test(reason)))) fail();
  const transaction = models.transaction ?? runMongoTransaction;
  return transaction(async session => {
    const account = await models.users.findOne({ _id: target }, "role isActive").session(session).lean();
    if (!account) fail(404, "Account not found.");
    if (account.role !== "user") fail(403, "Administrator accounts are protected.");
    if (!revoke && account.isActive === body.isActive) fail(409, "Account status already changed. Refresh the directory.");
    const update = action === "reactivate" ? { $set: { isActive: true } } :
      { $inc: { sessionVersion: 1 }, ...(!revoke && { $set: { isActive: false } }) };
    const result = await models.users.updateOne({ _id: target, role: "user", isActive: account.isActive },
      update, { session, runValidators: true });
    if (result.modifiedCount !== 1) fail(409, "Account changed. Refresh the directory.");
    if (action !== "reactivate") await (models.sessions ?? RefreshSession).updateMany(
      { userId: target, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session });
    await (models.actions ?? AdminAction).create([{ actor, target, action, reason: auditText(reason) }], { session });
    return { action };
  });
}

export function userRouter(auth, models) {
  const router = Router();
  const send = (res, data) => res.json({ status: "success", data });
  const count = (model, filter) => model.countDocuments(filter).maxTimeMS(timeout);

  router.get("/", async (req, res) => {
    const { filter, sort, page, size } = directoryQuery(req.query);
    const needsCount = Object.keys(filter).some(key => key !== "isActive");
    const [rows, filteredCount, summary] = await Promise.all([
      models.users.find(filter, fields).sort(sort).skip((page - 1) * size).limit(size).maxTimeMS(timeout).lean(),
      needsCount ? count(models.users, filter) : null,
      models.users.aggregate([{ $group: { _id: "$isActive", count: { $sum: 1 } } }]).option({ maxTimeMS: timeout }),
    ]);
    const enabled = summary.find(r => r._id === true)?.count ?? 0;
    const suspended = summary.find(r => r._id === false)?.count ?? 0;
    const matched = filteredCount ?? (filter.isActive === undefined
      ? summary.reduce((total, row) => total + row.count, 0)
      : filter.isActive ? enabled : suspended);
    send(res, { users: rows.map(present), page, limit: size, matched, total: enabled + suspended, enabled, suspended });
  });
  router.get("/export.csv", async (req, res) => {
    const { filter, sort } = directoryQuery(req.query, true);
    const rows = await models.users.find(filter, fields).sort(sort).limit(limit + 1).maxTimeMS(timeout).lean();
    if (rows.length > limit) fail(422, "Narrow the filters to 1,000 accounts or fewer.");
    res.attachment("nexora-users.csv").type("text/csv").send(csv(rows));
  });
  router.param("id", (req, res, next, id) => {
    if (!/^[a-f0-9]{24}$/.test(id) || Object.keys(req.query).length) fail();
    next();
  });
  router.get("/:id", async (req, res) => {
    const userId = new mongoose.Types.ObjectId(req.params.id);
    const user = await models.users.findOne({ _id: userId }, fields).maxTimeMS(timeout).lean();
    if (!user) fail(404, "Account not found.");
    const keys = ["projects", "projectFiles", "savedMessages", "sharedConversations"];
    const [counts, messages] = await Promise.all([
      Promise.all(keys.map(async key => [key, await count(models[key], { userId })])),
      models.conversations.aggregate([
        { $match: { userId } },
        { $lookup: { from: "messages", localField: "_id", foreignField: "conversationId",
          pipeline: [{ $count: "total" }], as: "counts" } },
        { $group: { _id: null, conversations: { $sum: 1 }, total: { $sum: { $first: "$counts.total" } } } },
      ]).option({ maxTimeMS: timeout }),
    ]);
    send(res, { user: present(user), counts: { ...Object.fromEntries(counts), conversations: messages[0]?.conversations ?? 0, messages: messages[0]?.total ?? 0 } });
  });
  const change = revoke => async (req, res) => {
    if (!await auth.verifyAdminCsrf(req.authUser.id, req.get("X-CSRF-Token"))) {
      req.security?.("csrf");
      fail(403, "Session verification failed.");
    }
    const change = await changeAccount(models, req.authUser.id, req.params.id, req.body, revoke);
    req.security?.(change.action, req.params.id);
    send(res, change);
  };
  router.patch("/:id/status", change(false));
  router.post("/:id/revoke-sessions", change(true));
  router.use((err, _req, res, next) => {
    if (!err.directoryStatus) return next(err);
    res.status(err.directoryStatus).json({ status: "error", message: err.message });
  });
  return router;
}
