import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import Project from "../models/Project.js";
import { tokens, firstMatch, termScore } from "./knowledge/retrieval.js";

import { memoryLimits as limits } from "../config/knowledge.js";

const active = (userId, projectId) => ({
  userId, projectId, isArchived: false, excludedFromProjectMemory: { $ne: true },
});

export function rankMemory(rows, chats, words, options = limits) {
  const wanted = new Set(words);
  const titles = new Map(chats.map(chat => [String(chat._id), chat.title]));
  const ranked = [];
  for (const row of rows) {
    const title = titles.get(String(row.conversationId));
    if (!title || row.status !== "complete" || !["user", "assistant"].includes(row.role) ||
        row.branchId || row.version > 1 || !row.content || !row.createdAt) continue;
    const hit = firstMatch(row.content, wanted);
    if (hit === undefined) continue;
    const start = Math.max(0, hit - 80);
    const content = row.content.slice(start, start + 1100).trim();
    const score = termScore(content, words, wanted);
    if (score) ranked.push({ row, title, content, score });
  }
  ranked.sort((a,b) => b.score - a.score || b.row.createdAt - a.row.createdAt);
  const selected = [], seen = [];
  let remaining = options.characters;
  for (const { row, title, content } of ranked) {
    const key = content.toLowerCase().replace(/\s+/g, " ");
    if (seen.some(old => old.includes(key) || key.includes(old) ||
        (key.length >= 100 && (old.includes(key.slice(0,100)) || old.includes(key.slice(-100)))))) continue;
    const text = JSON.stringify({ role: row.role, date: row.createdAt, content });
    if (text.length > remaining) continue;
    selected.push({ text, source: {
      conversationId: String(row.conversationId), messageId: String(row._id),
      title, date: row.createdAt, role: row.role, excerpt: content.slice(0,220),
    } });
    seen.push(key);
    remaining -= text.length;
    if (selected.length >= options.results) break;
  }
  return selected;
}

// Use independent live reads so a Mongo timeout cannot abort the turn transaction.
export async function retrieveMemory({ userId, projectId, conversationId, query },
  { Chats = Conversation, Messages = Message, Projects = Project, options = limits } = {}) {
  const words = [...new Set(tokens(query))].slice(0,16);
  if (!words.length) return [];
  const deadline = Date.now() + options.timeout;
  const run = request => request.maxTimeMS(Math.max(1, deadline - Date.now())).lean();
  try {
    const chats = await run(Chats.find({ ...active(userId, projectId), _id: { $ne: conversationId } }, "title")
      .sort({ lastMessageAt: -1, _id: -1 }).limit(options.chats));
    if (!chats.length || Date.now() >= deadline) return [];
    const ids = chats.map(chat => chat._id);
    // Branch/version choices live on the client. Check entire histories, even
    // when the fork or replacement is outside the recent message window.
    const ambiguous = await Messages.distinct("conversationId", {
      conversationId: { $in: ids }, $or: [{ branchId: { $exists: true } }, { version: { $gt: 1 } }],
    }).maxTimeMS(Math.max(1, deadline - Date.now()));
    const blocked = new Set(ambiguous.map(String));
    const eligible = ids.filter(id => !blocked.has(String(id)));
    if (!eligible.length || Date.now() >= deadline) return [];
    const rows = await run(Messages.find({ conversationId: { $in: eligible }, status: "complete",
      role: { $in: ["user","assistant"] } }, "conversationId role content createdAt status branchId version")
      .sort({ createdAt: -1, _id: -1 }).limit(options.candidates));
    if (Date.now() >= deadline) return [];
    // Recheck source ownership and opt-in after the potentially expensive reads.
    const selected = rankMemory(rows, chats, words, options);
    if (!selected.length || Date.now() >= deadline) return [];
    const [project, current] = await Promise.all([
      run(Projects.findOne({ _id: projectId, userId, memoryEnabled: true }, "_id")),
      run(Chats.find({ ...active(userId, projectId),
        _id: { $in: [...new Set(selected.map(item => item.source.conversationId))] } }, "_id")),
    ]);
    if (!project || Date.now() >= deadline) return [];
    const allowed = new Set(current.map(chat => String(chat._id)));
    return selected.filter(item => allowed.has(item.source.conversationId)).map(({ text, source }) =>
      ({ text, source: { ...source, projectId: String(projectId) } }));
  } catch (error) {
    if (error.code === 50 || error.name === "MongoOperationTimeoutError") return [];
    throw error;
  }
}

export async function availableMemory(userId, projectId, refs,
  { Projects = Project, Chats = Conversation, Messages = Message } = {}) {
  const valid = id => typeof id === "string" && /^[a-f0-9]{24}$/.test(id);
  if (!valid(projectId) || !Array.isArray(refs) || !refs.length || refs.length > 5 ||
      refs.some(ref => !valid(ref?.conversationId) || !valid(ref?.messageId)))
    throw Object.assign(new Error("Invalid memory references."), { statusCode: 400 });
  if (!await Projects.exists({ userId, _id: projectId })) return [];
  const chats = await Chats.find({ ...active(userId, projectId),
    _id: { $in: refs.map(ref => ref.conversationId) } }, "_id").maxTimeMS(600).lean();
  const owned = new Set(chats.map(chat => String(chat._id)));
  const pairs = refs.filter(ref => owned.has(ref.conversationId))
    .map(ref => ({ _id: ref.messageId, conversationId: ref.conversationId }));
  if (!pairs.length) return [];
  const rows = await Messages.find({ $or: pairs, status: "complete" }, "_id").maxTimeMS(600).lean();
  return rows.map(row => String(row._id));
}
