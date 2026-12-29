import assert from "node:assert/strict";
import test from "node:test";
import { groupChats, visibleChats } from "./sidebarChats.js";

test("guest and saved chats appear once, ordered by pin time or recent activity", () => {
  const chats = [
    { id: "a", source: "guest", isPinned: true, pinnedAt: 5, lastMessageAt: 50 },
    { id: "b", isPinned: true, pinnedAt: 10, lastMessageAt: 20 },
    { id: "c", lastMessageAt: 30 },
  ];
  const original = groupChats(chats, new Map());
  assert.deepEqual(original.pinned.map(c => c.id), ["b", "a"]);
  assert.deepEqual(original.recent, [chats[2]]);
  const pending = new Map([["a", { isPinned: false, pinnedAt: null }]]);
  const view = groupChats(chats, pending);
  assert.deepEqual(view.recent.map(c => c.id), ["a", "c"]);
  assert.equal(view.recent[0].pinning, true);
  assert.deepEqual(view.pinned, [chats[1]]);
  pending.clear();
  assert.deepEqual(groupChats(chats, pending), original);
});

test("pending archive and restore roll back without replacing messages, pins or guest data", () => {
  const active = { id: "a", title: "Notes", isPinned: true, messages: [] };
  const archived = { id: "b", title: "Notes old", isArchived: true, archivedAt: 10 };
  const guest = { id: "c", title: "Guest", source: "guest", isArchived: true, archivedAt: 20 };
  const chats = [active, archived, guest];
  const pending = new Set(["a", "b"]);
  const view = (showArchived, search = "") => visibleChats(chats, showArchived, pending, search);
  assert.deepEqual(view(false), []);
  assert.deepEqual(view(true), [guest]);
  active.messages.push("streamed while pending");
  pending.clear();
  assert.deepEqual(view(false), [active]);
  assert.equal(view(false)[0].isPinned, true);
  assert.deepEqual(view(false)[0].messages, ["streamed while pending"]);
  assert.deepEqual(view(true), [guest, archived]);
  assert.deepEqual(view(true, "NOTES"), [archived]);
});

test("archiving removes a pinned row and unarchiving returns it to recent chats only", () => {
  const chat = { id: "1", title: "Proposal", isPinned: true, pinnedAt: 10 };
  const pending = new Map();
  const view = () => groupChats(visibleChats([chat], false, new Set(), ""), pending);
  assert.equal(view().pinned.length, 1);
  Object.assign(chat, { isArchived: true, archivedAt: 20, isPinned: false, pinnedAt: null });
  assert.deepEqual(view(), { pinned: [], recent: [] });
  assert.deepEqual(visibleChats([chat], true, new Set(), "proposal"), [chat]);
  Object.assign(chat, { isArchived: false, archivedAt: null });
  assert.deepEqual(view(), { pinned: [], recent: [chat] });
  pending.set(chat.id, { isPinned: true, pinnedAt: 30 });
  assert.equal(view().pinned.length, 1);
  assert.equal(view().recent.length, 0);
  pending.set(chat.id, { isPinned: false, pinnedAt: null });
  assert.equal(view().pinned.length, 0);
  assert.equal(view().recent.length, 1);
});
