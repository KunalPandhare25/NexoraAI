// Pending pins are a view overlay. Removing one on failure restores the
// server state without replacing messages received during the request.
export function groupChats(chats, pending) {
  const pinned = [];
  const recent = [];
  for (const chat of chats) {
    const change = pending.get(chat.id);
    const row = change ? { ...chat, ...change, pinning: true } : chat;
    if (row.isPinned) pinned.push(row);
    else if (!row.projectId) recent.push(row);
  }
  const time = value => new Date(value || 0).getTime();
  const byActivity = (a, b) => time(b.lastMessageAt) - time(a.lastMessageAt) ||
    time(b.updatedAt) - time(a.updatedAt);
  pinned.sort((a, b) => time(b.pinnedAt) - time(a.pinnedAt) || byActivity(a, b));
  recent.sort(byActivity);
  return { pinned, recent };
}

// Hide a pending move only in the sidebar. The conversation and messages
// remain untouched until the API confirms the change.
export function visibleChats(chats, archived, pendingMoves, search) {
  const query = search.trim().toLowerCase();
  const visible = chats.filter(chat =>
    Boolean(chat.isArchived) === archived && !pendingMoves.has(chat.id) &&
    (!query || chat.title.toLowerCase().includes(query))
  );
  if (archived) visible.sort((a, b) =>
    new Date(b.archivedAt || 0) - new Date(a.archivedAt || 0));
  return visible;
}
