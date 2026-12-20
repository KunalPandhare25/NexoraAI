import assert from "node:assert/strict";
import test from "node:test";
import { aiApi, getAiErrorMessage } from "./aiApi.js";

test("provides clear feedback for AI limits and provider timeouts", () => {
  assert.match(
    getAiErrorMessage({ response: { status: 429, data: {} } }),
    /request limit/i,
  );
  assert.match(
    getAiErrorMessage({ response: { status: 503, data: {} } }),
    /temporarily unavailable/i,
  );
  assert.match(
    getAiErrorMessage({ response: { status: 504, data: {} } }),
    /too long/i,
  );
  assert.equal(
    getAiErrorMessage(
      Object.assign(new Error("Your response was stopped safely."), {
        streamError: true,
        response: { status: 502, data: {} },
      }),
    ),
    "Your response was stopped safely.",
  );
});

test("provides a friendly message for disconnected and timed-out streams", () => {
  assert.match(getAiErrorMessage(new TypeError("fetch failed")), /connection/i);
  assert.match(
    getAiErrorMessage(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })),
    /timed out/i,
  );
});

test("interruption, caller cancellation and retry release timers and isolate guest payloads", async t => {
  const timers = new Set();
  globalThis.window = {
    setTimeout(fn) { timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  };
  t.after(() => { delete globalThis.window; });
  const payload = [{ role: "user", content: "guest only" }];
  let attempt = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.match(url, /guest\/chat\/stream$/);
    assert.deepEqual(JSON.parse(options.body), { messages: payload });
    attempt++;
    const body = attempt === 2
      ? new ReadableStream({ start(controller) {
          options.signal.addEventListener("abort", () => controller.error(options.signal.reason));
        } })
      : attempt === 1 ? 'event: text-delta\ndata: {"text":"part"}\n\n'
        : "event: generation-completed\ndata: {}\n\n";
    return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
  });
  await assert.rejects(aiApi.streamGuestChat(payload), /interrupted/);
  const controller = new AbortController();
  const pending = aiApi.streamGuestChat(payload, { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, /abort|cancel/i);
  await aiApi.streamGuestChat(payload);
  assert.equal(timers.size, 0);
});
