import test from "node:test";
import assert from "node:assert/strict";
import { createGeminiService } from "../src/services/gemini.service.js";
import { generationRecorder } from "../src/services/generationMetadata.js";
import Message from "../src/models/Message.js";

test("timing begins at provider call and usage is never estimated or summed", () => {
  let clock = 100;
  const recorder = generationRecorder("test", [{}, {}], { attachments: [{}, {}] }, () => clock);
  recorder.observe({ modelVersion: "gemini-demo-001", usageMetadata: { promptTokenCount: 6 } });
  clock = 135;
  recorder.observe({ usageMetadata: { candidatesTokenCount: 1 } }, "A");
  clock = 180;
  recorder.observe({ usageMetadata: { candidatesTokenCount: 4 } }, "B");
  clock = 201;
  const meta = recorder.finish();
  assert.equal(meta.model, "gemini-demo-001");
  assert.equal(meta.timeToFirstTokenMs, 35);
  assert.equal(meta.durationMs, 101);
  assert.equal(meta.inputTokens, 6);
  assert.equal(meta.outputTokens, 4);
  assert.equal(meta.totalTokens, undefined);
  assert.equal(meta.attachmentCount, 2);
  assert.equal(meta.conversationMessageCount, 1);
  assert.ok(meta.generatedAt instanceof Date);
});

test("guest stream reports actual bounded context and attachment count, without private parts or persistence", async () => {
  let sent;
  const service = createGeminiService({ apiKey: "test-key", conversations: {},
    async *generateContentStream(params) { sent = params; yield { text: "OK" }; } });
  const messages = Array.from({ length: 11 }, () => ({ role: "user", content: "X".repeat(2000) }));
  const result = await service.streamGuestReply(messages, {
    attachments: [{ metadata: { name: "private.txt" }, part: { text: "secret" } }],
  });
  const meta = result.generationMetadata;
  assert.equal(meta.attachmentCount, 1);
  assert.equal(meta.conversationMessageCount, sent.contents.length - 1);
  assert.equal(meta.contextTruncated, true);
  assert.doesNotMatch(JSON.stringify(meta), /private|secret|Tokens|test-key/);
});

test("Message accepts legacy and typed metadata without unrecognized fields", async () => {
  const fields = { conversationId: "1".repeat(24), role: "assistant", content: "ok" };
  const old = new Message(fields);
  await old.validate();
  assert.equal(old.generationMetadata, undefined);
  const message = new Message({ ...fields, generationMetadata: { durationMs: 13,
    systemInstruction: "secret", contextOptions: { useProjectMemory: false, secret: true } } });
  await message.validate();
  assert.doesNotMatch(JSON.stringify(message), /secret/);
  assert.equal(message.generationMetadata.contextOptions.useProjectMemory, false);
});
