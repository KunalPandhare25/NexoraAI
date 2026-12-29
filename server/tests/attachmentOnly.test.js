import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { createApp } from "../src/app.js";
import { createGeminiService } from "../src/services/gemini.service.js";

const pdf = new File(["%PDF-1.4\n%%EOF"], "sample.pdf", { type: "application/pdf" });
const image = new File([Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"
)], "picture.png", { type: "image/png" });

test("guest and authenticated streams accept file-only turns without leaking provider instructions", async t => {
  const calls = [];
  const saved = [];
  const geminiService = createGeminiService({
    apiKey: "mock",
    generateContentStream: async input => {
      calls.push(input.contents.at(-1).parts);
      return [{ text: "Received. What would you like to do?" }];
    },
    conversations: {
      async startStreamingAiTurn(owner, id, input) {
        saved.push(input);
        const userMessage = { role: "user", content: input.content, attachments: input.attachments };
        return { messages: [userMessage], userMessage, metadata: {} };
      },
      async finishStreamingAiTurn() { return {}; },
    },
  });
  const pass = (req, res, next) => next();
  const server = createServer(createApp({
    aiLimits: { guest: pass, authenticated: pass, global: pass },
    service: { authenticateAccessToken: async () => ({ id: "owner" }) },
    geminiService,
  }));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  for (const guest of [true, false]) {
    for (const [content, files] of [
      ["Hello", []], ["", [pdf]], ["", [image]], ["", [pdf, image]], ["Compare", [pdf, image]],
      ["  ", []],
    ]) {
      const payload = guest ? { messages: [{ role: "user", content }] }
        : { conversationId: "64a000000000000000000011", requestId: crypto.randomUUID(), content };
      const headers = { Authorization: "Bearer mock" };
      let body = JSON.stringify(payload);
      if (files.length) {
        const form = new FormData();
        form.append("payload", body);
        files.forEach(file => form.append("files", file));
        body = form;
      } else headers["Content-Type"] = "application/json";
      const url = "http://127.0.0.1:" + server.address().port + "/api/ai/" +
        (guest ? "guest/" : "") + "chat/stream";
      const result = await fetch(url, { method: "POST", headers, body });
      const frames = await result.text();
      if (!files.length && !content.trim()) {
        assert.equal(result.status, 400);
        continue;
      }
      assert.equal(result.status, 200, frames);
      assert.match(frames, /generation-completed/);
      assert.match(frames, /Received/);
      assert.doesNotMatch(frames, /Briefly acknowledge/);
      const parts = calls.at(-1);
      assert.equal(parts.filter(part => part.inlineData).length, files.length);
      if (content) assert.equal(parts.at(-1).text, content);
      else assert.match(parts.at(-1).text, /acknowledge.*ask what/i);
      if (!guest) {
        assert.equal(saved.at(-1).content, content);
        assert.deepEqual(saved.at(-1).attachments?.map(a => a.name) || [], files.map(f => f.name));
      }
    }
  }
  assert.equal(saved.length, 5);
  assert.equal(calls.length, 10);
});
