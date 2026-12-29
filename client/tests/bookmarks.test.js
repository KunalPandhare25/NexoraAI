import test from "node:test";
import assert from "node:assert/strict";
import { temporaryBookmarks, toggleBookmark } from "../src/services/bookmarks.js";
import { resolveSearchHit } from "../src/services/chatSearch.js";

test("temporary saves and removals stay in memory and isolate account messages", async () => {
  const message = { id: "prompt", role: "user", content: "" };
  const guest = { id: "chat", title: "File", source: "guest", messages: [message] };
  const commit = (chatId, messageId, bookmark) => {
    assert.equal(chatId, guest.id);
    assert.equal(messageId, message.id);
    message.temporaryBookmark = bookmark;
    message.bookmarkId = bookmark?.id;
  };
  const toggle = () => toggleBookmark(guest, message, null, () => {}, commit);
  await toggle();
  message.temporaryBookmark.note = "Review";
  const chats = [guest, { ...guest, source: "persistent", title: "private" }];
  const list = (q, role) => temporaryBookmarks(chats, { q, role, limit: 10, page: 1 });
  assert.equal(list("", "user").total, 1);
  assert.equal(list("review").items[0].messageId, "prompt");
  assert.equal(list("file", "assistant").total, 0);
  assert.equal(list("private").total, 0);
  await toggle();
  assert.equal(list("").total, 0);
});

test("failed save and removal clear optimistic state without mutating the message", async () => {
  for (const bookmarkId of [null, "saved"]) {
    const states = [];
    const fail = async () => { throw new Error("offline"); };
    const chat = { source: "persistent", id: "chat" };
    const message = { id: "answer", role: "assistant", status: "complete", bookmarkId };
    await assert.rejects(toggleBookmark(chat, message, { post: fail, delete: fail },
      state => states.push(state), assert.fail), /offline/);
    assert.deepEqual(states, [!bookmarkId, null]);
    assert.equal(message.bookmarkId, bookmarkId);
  }
});

test("streaming answers cannot be saved and completed versions reopen on the exact branch", async () => {
  const chat = { id: "chat", source: "persistent", messagesLoaded: true, messages: [], isArchived: true };
  const message = { id: "v2", role: "assistant", status: "pending", branchId: "nested", versionGroupId: "group" };
  await toggleBookmark(chat, message, null, assert.fail, assert.fail);
  message.status = "complete";
  let saved;
  const api = {
    post: async (_, body) => ({ data: { data: { ...body, id: "saved" } } }),
    getMessage: async (chatId, messageId) => {
      assert.equal(chatId, chat.id);
      assert.equal(messageId, message.id);
      return message;
    },
  };
  await toggleBookmark(chat, message, api, () => {}, (_, __, value) => { saved = value; });
  const { focus, conversation } = await resolveSearchHit({
    current: chat, id: saved.conversationId, messageId: saved.messageId,
  }, api);
  assert.deepEqual(focus, { id: "chat", messageId: "v2", branchId: "nested", versions: { group: "v2" } });
  assert.equal(conversation.isArchived, true);
});
