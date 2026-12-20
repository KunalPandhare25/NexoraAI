import assert from "node:assert/strict";
import test from "node:test";
import {
  getConversationBranchIds,
  getMessagesForBranch,
  getMessagesWithSelectedVersions,
  getResponseVersions,
} from "./chatState.js";

const userPrompt = {
  id: "prompt-1",
  role: "user",
  content: "Original question",
};
const originalReply = {
  id: "reply-1",
  role: "assistant",
  content: "First answer",
  versionGroupId: "group-1",
  version: 1,
};

test("response versions stay grouped and only the selected answer is displayed", () => {
  const alternative = {
    ...originalReply,
    id: "reply-2",
    content: "Second answer",
    version: 2,
  };
  const messages = [userPrompt, originalReply, alternative];

  assert.deepEqual(getResponseVersions(alternative, messages), [
    originalReply,
    alternative,
  ]);
  assert.deepEqual(
    getMessagesWithSelectedVersions(messages, { "group-1": "reply-1" }).map(
      ({ id }) => id,
    ),
    ["prompt-1", "reply-1"],
  );
});

test("edited branches inherit the earlier path without replacing the original", () => {
  const followup = {
    id: "prompt-2",
    role: "user",
    content: "Follow-up",
  };
  const branchPrompt = {
    id: "branch-prompt",
    role: "user",
    content: "Edited question",
    branchId: "branch-1",
    parentMessageId: "prompt-1",
  };
  const branchReply = {
    id: "branch-reply",
    role: "assistant",
    content: "Branch answer",
    branchId: "branch-1",
  };
  const messages = [
    userPrompt,
    originalReply,
    followup,
    branchPrompt,
    branchReply,
  ];

  assert.deepEqual(getConversationBranchIds(messages), ["branch-1"]);
  assert.deepEqual(
    getMessagesForBranch(messages, "branch-1").map(({ id }) => id),
    ["branch-prompt", "branch-reply"],
  );
  assert.deepEqual(
    getMessagesForBranch(messages, null).map(({ id }) => id),
    ["prompt-1", "reply-1", "prompt-2"],
  );
});

test("an older regenerated response stays beside its prompt without changing stored history", () => {
  const later = { id: "later", role: "user" };
  const first = { ...originalReply, versionGroupId: userPrompt.id };
  const alternative = { ...first, id: "v2", version: 2 };
  const history = [userPrompt, first, later, alternative];
  assert.deepEqual(getMessagesWithSelectedVersions(history), [userPrompt, alternative, later]);
  assert.equal(history.at(-1), alternative);
  assert.deepEqual(getMessagesForBranch(history, "another-guest"), []);
});
