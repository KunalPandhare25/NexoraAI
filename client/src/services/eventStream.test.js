import assert from "node:assert/strict";
import test from "node:test";
import { readServerSentEvents } from "./eventStream.js";

const streamFrom = (chunks) =>
  new ReadableStream({
    start(controller) {
      chunks.forEach((chunk) =>
        controller.enqueue(new TextEncoder().encode(chunk)),
      );
      controller.close();
    },
  });

test("parses SSE events split across chunks and joins multiline data", async () => {
  const chunks = [
    "event: generation-started\r\ndata: {\"requestId\":",
    "\"request-1\"}\r\n\r\nevent: text-delta\ndata: {\"text\":\"hello\"}\n",
    "data: {\"text\":\" world\"}\n\nevent: generation-completed\ndata: {\"ok\":true}",
  ];
  const events = [];
  for await (const event of readServerSentEvents(streamFrom(chunks))) {
    events.push(event);
  }

  assert.deepEqual(events, [
    {
      event: "generation-started",
      data: '{"requestId":"request-1"}',
    },
    {
      event: "text-delta",
      data: '{"text":"hello"}\n{"text":" world"}',
    },
    {
      event: "generation-completed",
      data: '{"ok":true}',
    },
  ]);
});

test("ignores comments and frames without data", async () => {
  const events = [];
  for await (const event of readServerSentEvents(
    streamFrom([": keepalive\n\n event: ignored\n\n"]),
  )) {
    events.push(event);
  }

  assert.deepEqual(events, []);
});
