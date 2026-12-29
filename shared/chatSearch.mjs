import { attachmentType } from "./attachments.mjs";

export const SEARCH_LIMITS = { chats: 200, messages: 300, matches: 10 };

export function parseSearch(input) {
  const fields = ["q", "filter", "sort", "from", "to", "page", "limit"];
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => !fields.includes(key))) return null;
  const { q, filter = "all", sort = "relevance", from, to, page = 1, limit = 10 } = input;
  const date = value => value === undefined || (
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value)
  );
  if (typeof q !== "string" || !q.trim() || q.length > 100 || /[\x00-\x1f]/.test(q) ||
      !["all", "active", "pinned", "archived"].includes(filter) ||
      !["relevance", "recent"].includes(sort) || !date(from) || !date(to) ||
      (from && to && from > to) || !Number.isInteger(page) || page < 1 || page > SEARCH_LIMITS.chats ||
      !Number.isInteger(limit) || limit < 1 || limit > 20) return null;
  return { q: q.trim(), filter, sort, from, to, page, limit };
}

export function matchPreview(text, at) {
  const start = Math.max(0, at - 40);
  return (start ? "..." : "") + text.slice(start, start + 160) +
    (text.length > start + 160 ? "..." : "");
}

export function searchGroups(chats, { q, filter, sort, from, to, page, limit }) {
  const term = q.toLowerCase();
  const groups = [];
  let truncated = false;
  let scanned = 0;
  for (const chat of chats) {
    const { title, updatedAt, isPinned = false, isArchived = false } = chat;
    const time = new Date(updatedAt).getTime();
    if ((filter === "active" && isArchived) || (filter === "archived" && !isArchived) ||
        (filter === "pinned" && (!isPinned || isArchived)) ||
        (from && time < Date.parse(from)) || (to && time >= Date.parse(to) + 86400000)) continue;
    if (++scanned > SEARCH_LIMITS.chats) {
      truncated = true;
      break;
    }
    const matches = [];
    const add = (text, matchType, messageId = null) => {
      const at = text.toLowerCase().indexOf(term);
      if (at < 0) return;
      const preview = matchPreview(text, at);
      matches.push({ messageId, matchType, preview });
    };
    add(title, "title");
    for (const message of chat.messages) {
      const id = String(message.id || message._id);
      add(message.content || "", message.role, id);
      for (const file of message.attachments || []) {
        if (typeof file.name === "string" && attachmentType(file.name)) add(file.name, "attachment", id);
      }
      if (matches.length > SEARCH_LIMITS.matches) break;
    }
    if (chat.moreMessages || matches.length > SEARCH_LIMITS.matches) truncated = true;
    if (!matches.length) continue;
    const normalized = title.toLowerCase();
    const score = (normalized === term ? 100 : normalized.startsWith(term) ? 70 :
      normalized.includes(term) ? 50 : 0) + matches.length;
    groups.push({ conversationId: String(chat.id || chat._id), title, isPinned, isArchived,
      updatedAt, score, matches: matches.slice(0, SEARCH_LIMITS.matches) });
  }
  groups.sort((a, b) => (sort === "relevance" ? b.score - a.score : 0) ||
    new Date(b.updatedAt) - new Date(a.updatedAt) || b.conversationId.localeCompare(a.conversationId));
  return {
    results: groups.slice((page - 1) * limit, page * limit),
    pagination: { page, limit, total: groups.length, hasNextPage: page * limit < groups.length },
    truncated,
  };
}
