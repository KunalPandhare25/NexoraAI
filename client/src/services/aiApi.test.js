import assert from "node:assert/strict";
import test from "node:test";
import { getAiErrorMessage } from "./aiApi.js";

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
