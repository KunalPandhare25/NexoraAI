import { searchGroups } from "../../../shared/chatSearch.mjs";
import conversationApi from "./conversationApi.js";

export function searchGuests(conversations, options) {
  const guests = conversations.filter(chat => chat.source === "guest")
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
    .map(chat => ({ ...chat, messages: [...chat.messages].reverse() }));
  return searchGroups(guests, options);
}

export async function runSearch(request, signal, onResult, onError) {
  try {
    const data = await request(signal);
    if (!signal.aborted) onResult(data);
  } catch {
    if (!signal.aborted) onError();
  }
}

export function mergeMessages(...pages) {
  const unique = new Map(pages.flat().map(message => [message.id, message]));
  return [...unique.values()].sort((a, b) =>
    new Date(a.createdAt) - new Date(b.createdAt) || a.id.localeCompare(b.id));
}

export async function resolveSearchHit({ id, messageId, current, guest, signal }, api = conversationApi) {
  if (guest && current?.source !== "guest") throw new Error("Guest chat expired.");
  const conversation = current || await api.get(id, signal);
  const page = !guest && !conversation.messagesLoaded
    ? await api.listMessages(id, { page: 1, limit: 50 }, signal) : null;
  const messages = page?.messages || conversation.messages || [];
  let target = messages.find(message => message.id === messageId);
  if (messageId && !target && !guest) target = await api.getMessage(id, messageId, signal);
  if (messageId && !target) throw new Error("Message unavailable.");
  return {
    conversation, page, target,
    focus: {
      id, messageId, branchId: target?.branchId || null,
      versions: target?.versionGroupId ? { [target.versionGroupId]: target.id } : {},
    },
  };
}
