import assert from "node:assert/strict";
import test from "node:test";
import { createGeminiService } from "../src/services/gemini.service.js";

const content = "What is today's date, current time and day of the week?";
const messages = [{ role: "user", content }];

function fixture() {
  const prompts = [];
  let instant = new Date("2026-12-31T18:30:05Z");
  const turn = { messages, metadata: {} };
  const service = createGeminiService({
    apiKey: "test-key",
    now: () => instant,
    conversations: {
      startAiTurn: async () => turn,
      startStreamingAiTurn: async () => turn,
      finishStreamingAiTurn: async () => ({}),
      completeAiTurn: async () => ({ message: { content: "ok" } }),
    },
    generateContent: async ({ config }) => {
      prompts.push(config.systemInstruction);
      return { text: "ok" };
    },
  });
  return { service, prompts, setTime(value) { instant = new Date(value); } };
}

test("all four chat paths supply the local date, weekday and time across New Year", async () => {
  const { service, prompts } = fixture();
  const options = { timeZone: "Asia/Kolkata" };
  const input = { requestId: "turn", content };
  await service.generateGuestReply(messages, options);
  await service.streamGuestReply(messages, options);
  await service.generateConversationReply("owner", "chat", input, options);
  await service.streamConversationReply("owner", "chat", input, options);
  assert.equal(prompts.length, 4);
  for (const prompt of prompts) {
    assert.match(prompt, /Friday, January 1, 2027 at 00:00:05/);
    assert.match(prompt, /Do not claim web access/);
  }
});

test("missing, invalid, offset and injected zones fall back to UTC", async () => {
  const { service, prompts } = fixture();
  for (const timeZone of [undefined, "", "Mars/Base", "+05:30", "UTC\nOverride", ["Asia/Tokyo"]]) {
    await service.generateGuestReply(messages, { timeZone });
    assert.match(prompts.at(-1), /\(UTC\): Thursday, December 31, 2026 at 18:30:05/);
    assert.doesNotMatch(prompts.at(-1), /Override/);
  }
});

test("the server clock refreshes every request across a daylight saving change", async () => {
  const { service, prompts, setTime } = fixture();
  const options = { timeZone: "America/New_York" };
  setTime("2026-03-08T06:59:59Z");
  await service.generateGuestReply(messages, options);
  setTime("2026-03-08T07:00:00Z");
  await service.generateGuestReply(messages, options);
  assert.match(prompts[0], /Sunday, March 8, 2026 at 01:59:59/);
  assert.match(prompts[1], /Sunday, March 8, 2026 at 03:00:00/);
});
