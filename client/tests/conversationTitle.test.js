import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_CONVERSATION_TITLE,
  getAutomaticConversationTitleFields,
  MAX_AUTOMATIC_TITLE_LENGTH,
  proposeConversationTitle,
} from "../../shared/conversationTitle.mjs";

test("generates concise titles from common message topics", () => {
  assert.deepEqual(proposeConversationTitle(["Hello"]), {
    title: "General Conversation",
    titleSource: "provisional",
  });
  assert.equal(
    proposeConversationTitle(["Let's talk about DSA"]).title,
    "DSA Discussion",
  );
  assert.equal(
    proposeConversationTitle(["Explain React hooks"]).title,
    "React Hooks Explained",
  );
  assert.equal(
    proposeConversationTitle(["Help me prepare for an interview"]).title,
    "Interview Preparation",
  );

  const excerpt = proposeConversationTitle([
    "Can you help me think through a complicated scheduling problem",
  ]);
  assert.ok(excerpt.title.length <= MAX_AUTOMATIC_TITLE_LENGTH);
  assert.equal(excerpt.titleSource, "automatic");
});

test("promotes a greeting title when the first substantive message arrives", () => {
  const defaultConversation = {
    title: DEFAULT_CONVERSATION_TITLE,
    titleSource: "default",
  };
  const provisional = getAutomaticConversationTitleFields(
    defaultConversation,
    ["Hello"],
  );
  const promoted = getAutomaticConversationTitleFields(
    { ...defaultConversation, ...provisional },
    ["Hello", "Explain React hooks"],
  );

  assert.equal(provisional.title, "General Conversation");
  assert.equal(promoted.title, "React Hooks Explained");
  assert.equal(promoted.titleSource, "automatic");
});

test("does not replace manually renamed or legacy custom titles", () => {
  const manual = { title: "Project Notes", titleSource: "manual" };
  const legacyCustom = { title: "Project Notes" };

  assert.deepEqual(
    getAutomaticConversationTitleFields(manual, ["Let's talk about DSA"]),
    {},
  );
  assert.deepEqual(
    getAutomaticConversationTitleFields(legacyCustom, ["Let's talk about DSA"]),
    {},
  );
});

test("guest title changes remain local conversation state", () => {
  const guestConversation = {
    id: "guest-only",
    source: "guest",
    title: DEFAULT_CONVERSATION_TITLE,
    titleSource: "default",
    messages: [],
  };
  const titleFields = getAutomaticConversationTitleFields(
    guestConversation,
    ["Let's talk about DSA"],
  );
  const updatedGuestConversation = { ...guestConversation, ...titleFields };

  assert.equal(updatedGuestConversation.title, "DSA Discussion");
  assert.equal(updatedGuestConversation.source, "guest");
  assert.equal(updatedGuestConversation.messages, guestConversation.messages);
  assert.equal(guestConversation.title, DEFAULT_CONVERSATION_TITLE);
  assert.equal(Object.hasOwn(updatedGuestConversation, "userId"), false);
});
