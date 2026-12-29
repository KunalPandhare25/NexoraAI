import { parseSearch, matchPreview } from "../../../shared/chatSearch.mjs";
import Project from "../models/Project.js";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import Bookmark from "../models/Bookmark.js";
import ProjectFile from "../models/ProjectFile.js";
import ProjectChunk from "../models/ProjectChunk.js";

const types = ["all", "conversations", "messages", "files", "knowledge", "bookmarks"];
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const recent = { createdAt: -1, _id: -1 };

export function parseProjectSearch(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { type = "all", ...rest } = body;
  const options = parseSearch({ limit: 20, ...rest });
  return options && types.includes(type) ? { ...options, type } : null;
}

export async function searchProject(userId, projectId, body, {
  Projects = Project, Chats = Conversation, Messages = Message, Bookmarks = Bookmark,
  Files = ProjectFile, Chunks = ProjectChunk,
} = {}) {
  const options = parseProjectSearch(body);
  if (!options || typeof projectId !== "string" || !/^[a-f0-9]{24}$/i.test(projectId))
    throw fail(400, "Invalid project search.");
  const { q, type, filter, sort, from, to, page, limit } = options;
  const term = q.toLowerCase();
  const owner = { userId, projectId };
  const wants = category => type === "all" || type === category;
  const deadline = Date.now() + 3500;
  let truncated = false;
  const hits = [];
  const range = {};
  if (from) range.$gte = new Date(from);
  if (to) range.$lt = new Date(Date.parse(to) + 86400000);
  const inRange = date => (!from || date >= range.$gte) && (!to || date < range.$lt);
  const dates = from || to ? { createdAt: range } : {};

  async function read(query) {
    const ms = deadline - Date.now();
    if (ms <= 0) throw fail(503, "Search timed out.");
    try {
      return await query.maxTimeMS(ms).lean();
    } catch (error) {
      if (error.code === 50 || error.name === "MongoOperationTimeoutError")
        throw fail(503, "Search timed out.");
      throw error;
    }
  }

  async function window(query, size) {
    const rows = await read(query.limit(size + 1));
    if (rows.length > size) truncated = true;
    return rows.slice(0, size);
  }

  function add(category, id, date, fields, ...texts) {
    if (!wants(category) || !inRange(date)) return;
    let best;
    for (const text of texts) {
      if (!text) continue;
      const normalized = text.toLowerCase();
      const at = normalized.indexOf(term);
      if (at < 0) continue;
      const score = (normalized === term ? 100 : at === 0 ? 70 : 40)
        + Math.min(10, normalized.split(term, 11).length - 1);
      if (!best || score > best.score) best = { score, preview: matchPreview(text, at) };
    }
    if (best) hits.push({ type: category, id: String(id), date, ...fields, ...best });
  }

  if (!await read(Projects.findOne({ userId, _id: projectId }, "_id")))
    throw fail(404, "Project not found.");

  async function searchChats() {
    if (!wants("conversations") && !wants("messages") && !wants("bookmarks")) return;
    // Separate equality ranges preserve the existing lastMessageAt index order.
    const states = filter === "all" ? [false, true] : [filter === "archived"];
    const groups = await Promise.all(states.map(isArchived => window(Chats.find({
      ...owner, isArchived, ...(filter === "pinned" && { isPinned: true }),
    }, "title isArchived updatedAt").sort(filter === "pinned"
      ? { pinnedAt: -1, lastMessageAt: -1, updatedAt: -1, _id: -1 }
      : { lastMessageAt: -1, _id: -1 }), 90)));
    const chats = new Map();
    for (const chat of groups.flat()) {
      const conversationId = String(chat._id);
      const fields = { conversationId, title: chat.title, isArchived: chat.isArchived };
      chats.set(conversationId, fields);
      add("conversations", conversationId, chat.updatedAt, fields, chat.title);
    }
    if (!chats.size) return;
    const scope = { conversationId: { $in: [...chats.keys()] } };
    const projection = "conversationId content role createdAt";
    const [messages, marks] = await Promise.all([
      wants("messages") ? window(Messages.find({ ...scope, ...dates }, projection)
        .hint({ conversationId: 1, createdAt: 1, _id: 1 }).sort(recent), 1000) : [],
      wants("bookmarks") ? window(Bookmarks.find({ ...scope, userId }, "conversationId messageId note createdAt")
        .hint({ conversationId: 1, userId: 1 }), 400) : [],
    ]);
    for (const message of messages) {
      const chat = chats.get(String(message.conversationId));
      if (chat && ["assistant", "user"].includes(message.role))
        add("messages", message._id, message.createdAt, { ...chat,
          messageId: String(message._id), role: message.role }, message.content);
    }
    // Saved messages can be older than the recent message window.
    const selected = marks.filter(mark => inRange(mark.createdAt));
    if (!selected.length) return;
    const byId = new Map(messages.map(m => [String(m._id), m]));
    const missing = selected.map(m => m.messageId).filter(id => !byId.has(String(id)));
    if (missing.length) {
      const saved = await read(Messages.find({ ...scope, _id: { $in: missing } },
        projection).hint({ _id: 1 }).limit(missing.length));
      for (const message of saved) byId.set(String(message._id), message);
    }
    for (const mark of selected) {
      const chat = chats.get(String(mark.conversationId));
      const message = byId.get(String(mark.messageId));
      if (!chat || !message || String(message.conversationId) !== chat.conversationId ||
          !["assistant", "user"].includes(message.role)) continue;
      add("bookmarks", mark._id, mark.createdAt, { ...chat, messageId: String(message._id),
        role: message.role, note: mark.note }, mark.note, message.content);
    }
  }

  async function searchFiles() {
    if (!wants("files") && !wants("knowledge")) return;
    const files = await window(Files.find({ ...owner, ...dates },
      "originalName status createdAt").sort(recent), 20);
    const ready = new Map();
    for (const file of files) {
      const fileId = String(file._id);
      add("files", fileId, file.createdAt, { fileId, title: file.originalName }, file.originalName);
      if (file.status === "ready") ready.set(fileId, file);
    }
    if (!wants("knowledge") || !ready.size) return;
    // Each indexed file is limited to 800 chunks. Escape every regex operator.
    const literal = q.replace(/[.*+?^{}$()|[\]\\]/g, "\\$&");
    const chunks = await window(Chunks.find({ ...owner, fileId: { $in: [...ready.keys()] },
      content: { $regex: literal, $options: "i" } }, "fileId content pageNumber section line chunkIndex")
      .hint({ userId: 1, projectId: 1, fileId: 1, chunkIndex: 1 })
      .sort({ fileId: 1, chunkIndex: 1 }), 400);
    for (const chunk of chunks) {
      const fileId = String(chunk.fileId);
      const file = ready.get(fileId);
      if (file) add("knowledge", chunk._id, file.createdAt, { fileId, title: file.originalName,
        chunkIndex: chunk.chunkIndex, pageNumber: chunk.pageNumber, section: chunk.section,
        line: chunk.line }, chunk.content);
    }
  }

  await Promise.all([searchChats(), searchFiles()]);
  hits.sort((a, b) => (sort === "relevance" ? b.score - a.score : 0) ||
    b.date - a.date || a.id.localeCompare(b.id));
  const ranked = hits.slice(0, 200);
  const total = ranked.length;
  const counts = {};
  for (const hit of ranked) counts[hit.type] = (counts[hit.type] || 0) + 1;
  return { results: ranked.slice((page - 1) * limit, page * limit),
    counts, truncated: truncated || hits.length > total,
    pagination: { page, limit, total, hasNextPage: page * limit < total } };
}
