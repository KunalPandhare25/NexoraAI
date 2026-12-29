import { clean } from "../../../shared/snapshotText.mjs";
import { getMessagesForBranch, getMessagesWithSelectedVersions, orderTurns } from "../../../shared/chatHistory.mjs";

const tooLarge = "This chat exceeds the export limit. Try a smaller chat.";
const changed = "The chat changed during export. Please try again.";

export class ExportError extends Error {}

export function fileStem(title) {
  const stem = Array.from(clean(title).normalize("NFKC")
    .replace(/(?:\.(?:pdf|txt|md|json)\s*)+$/i, "")
    .replace(/[^\p{L}\p{M}\p{N} _-]+/gu, " ").trim().replace(/\s+/g, "-"))
    .slice(0, 60).join("");
  return !stem || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem) ? "Nexora-chat" : stem;
}

// Only the saved-chat API may supply persisted messages, even for cached chats.
export async function exportSnapshot(chat, options, listMessages, signal) {
  const history = [];
  let size = 0;
  function append(messages) {
    for (const message of messages) {
      size += message.content?.length || 0;
      if (history.length >= 5000 || size > 4000000) throw new ExportError(tooLarge);
      if (message.role === "user" || message.role === "assistant") history.push(message);
    }
  }
  if (chat.source === "guest") append(chat.messages);
  else {
    let total;
    const ids = new Set();
    for (let page = 1; ; page++) {
      signal?.throwIfAborted();
      const { messages, pagination } = await listMessages(chat.id, { page, limit: 100 }, signal);
      total ??= pagination.total;
      if (total > 5000) throw new ExportError(tooLarge);
      if (pagination.total !== total || pagination.page !== page || page > 50 ||
          messages.some(m => m.conversationId !== chat.id)) throw new ExportError(changed);
      messages.forEach(m => ids.add(m.id));
      append(messages);
      if (!pagination.hasNextPage) {
        if (ids.size !== total) throw new ExportError(changed);
        break;
      }
    }
  }
  const branch = getMessagesForBranch(orderTurns(history), options.branchId);
  if (options.branchId && !branch.length) throw new ExportError(changed);
  const selected = getMessagesWithSelectedVersions(branch, options.selectedVersions);
  return {
    schemaVersion: 1,
    title: clean(chat.title).replace(/\s+/g, " ").trim() || "New conversation",
    exportedAt: new Date().toISOString(),
    messages: selected.map(m => ({
      role: m.role,
      content: clean(m.content),
      ...(options.timestamps && m.createdAt && Number.isFinite(Date.parse(m.createdAt))
        ? { createdAt: new Date(m.createdAt).toISOString() } : {}),
      ...(options.attachments && m.attachments?.length ? {
        attachments: m.attachments.map(({ name, size, mimeType }) => ({
          name: clean(name).split(/[\\/]/).pop().replace(/[\r\n]/g, " "),
          ...(Number.isSafeInteger(size) && size >= 0 ? { size } : {}),
          ...(/^[\w.+-]+\/[\w.+-]+$/.test(mimeType) ? { mimeType } : {}),
        })),
      } : {}),
    })),
  };
}
