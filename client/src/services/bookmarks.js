export function temporaryBookmarks(chats, { q, role, sort, page, limit }) {
  const search = q.trim().toLowerCase();
  const rows = [];
  for (const chat of chats) {
    if (chat.source !== "guest") continue;
    for (const message of chat.messages) {
      const bookmark = message.temporaryBookmark;
      if (!bookmark || (role && role !== message.role)) continue;
      if (![chat.title, message.content, bookmark.note].some(value => value?.toLowerCase().includes(search))) continue;
      rows.push({
        ...bookmark, title: chat.title, isArchived: chat.isArchived,
        conversationId: chat.id, messageId: message.id, role: message.role, content: message.content,
      });
    }
  }
  rows.sort((a, b) => (sort === "oldest" ? 1 : -1) * (Date.parse(a.createdAt) - Date.parse(b.createdAt)));
  return { items: rows.slice((page - 1) * limit, page * limit), total: rows.length };
}

export async function toggleBookmark(chat, message, api, showPending, commit) {
  if (message.role !== "user" && message.status !== "complete") return;
  const guest = chat.source === "guest";
  showPending(!message.bookmarkId);
  try {
    let bookmark = null;
    if (message.bookmarkId) {
      if (!guest) await api.delete("/bookmarks/" + message.bookmarkId);
    } else {
      bookmark = guest
        ? { id: crypto.randomUUID(), createdAt: new Date().toISOString(), note: "" }
        : (await api.post("/bookmarks", { conversationId: chat.id, messageId: message.id })).data.data;
    }
    commit(chat.id, message.id, bookmark);
  } finally {
    // Clearing the overlay restores the prior state if the write failed.
    showPending(null);
  }
}
