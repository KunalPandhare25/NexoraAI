import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import Message from "../src/models/Message.js";

test("keeps selected references and response feedback optional for existing messages", async () => {
  const message = new Message({
    conversationId: new mongoose.Types.ObjectId(),
    role: "user",
    content: "Question",
  });

  assert.equal(message.selectedReference, undefined);
  assert.equal(message.feedback, undefined);
  await message.validate();
});

test("validates bounded references and feedback values in the message schema", async () => {
  const message = new Message({
    conversationId: new mongoose.Types.ObjectId(),
    role: "user",
    content: "Question",
    selectedReference: {
      messageId: new mongoose.Types.ObjectId(),
      text: "x".repeat(2001),
    },
    feedback: "neutral",
  });

  await assert.rejects(message.validate(), (error) => {
    assert.ok(error.errors["selectedReference.text"]);
    assert.ok(error.errors.feedback);
    return true;
  });
});

test("only validated user attachments permit empty message content", async () => {
  const conversationId = new mongoose.Types.ObjectId();
  const attachments = [{ name: "scan.pdf", size: 300, mimeType: "application/pdf" }];
  const base = { conversationId, role: "user", content: "  " };
  const valid = new Message({ ...base, attachments });
  await valid.validate();
  assert.equal(valid.content, "");
  for (const values of [{}, { attachments: [] }, { attachments, role: "assistant" },
    { attachments: [{ ...attachments[0], size: 0 }] }]) {
    await assert.rejects(new Message({ ...base, ...values }).validate());
  }
});
