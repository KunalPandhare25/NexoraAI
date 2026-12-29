import { trackWrite } from "./monitoring/drain.js";
import { operations } from "./monitoring/measurements.js";
import { createHash, randomUUID } from "node:crypto";
import AIUsageEvent, { modelPattern } from "../models/AIUsageEvent.js";
import { generationRecorder } from "./generationMetadata.js";

// Include queued writes in the caller's shutdown drain. Keep only scrubbed events.
let writing = 0;
const waiting = [];
export async function saveUsage(event, Events = AIUsageEvent) {
  if (Events === AIUsageEvent && Events.db.readyState !== 1) {
    operations.record("analytics", false);
    return;
  }
  if (writing < 8) writing++;
  else {
    if (waiting.length >= 128) {
      operations.record("analytics", false);
      return;
    }
    await new Promise(resolve => waiting.push(resolve));
  }
  try {
    await Events.updateOne({ requestKey: event.requestKey }, { $setOnInsert: event },
      { upsert: true, runValidators: true, maxTimeMS: 2000 });
    operations.record("analytics", true);
  } catch (error) {
    operations.record("analytics", false);
    throw error;
  } finally {
    if (waiting.length) waiting.shift()();
    else writing--;
  }
}

function category(error, signal, attempted) {
  if (signal?.aborted)
    return /timeout/i.test(signal.reason?.code || signal.reason?.name) ? "request_timeout" : "user_cancellation";
  if (!error) return null;
  if (error.code === "local_limit") return "local_rate_limit";
  if (!attempted) return "internal_failure";
  const status = Number(error.status ?? error.statusCode);
  if (error.code === "quota" || status === 429) return "provider_rate_limit";
  if (error.code === "timeout" || [408, 504].includes(status)) return "request_timeout";
  if (error.code === "invalid_response") return "invalid_response";
  if (["ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ETIMEDOUT"].includes(error.cause?.code || error.code)
    || /fetch failed|network error/i.test(error.message)) return "network_failure";
  if (status >= 500 || [401, 403, 404].includes(status)) return "provider_unavailable";
  return "unknown";
}

// The recorder never passes the provider response or conversation to the writer.
export function usageRecorder({ userId, requestId = randomUUID(), scope, purpose = "chat",
  model, signal, write = saveUsage }) {
  const startedAt = new Date();
  const requestKey = createHash("sha256").update(JSON.stringify([userId, scope, requestId]).toLowerCase()).digest("hex");
  let recorder, finished, failure;
  return {
    start(messages, context) {
      recorder = generationRecorder(model, messages, context);
      return recorder;
    },
    failed(error, code) {
      failure = code === "timeout" ? "request_timeout" : code === "quota" ? "provider_rate_limit" :
        ["unavailable_model", "invalid_key"].includes(code) ? "provider_unavailable" : category(error, signal, true);
    },
    finish(error) {
      if (finished) return;
      finished = true;
      try {
        const data = recorder?.finish();
        const errorCategory = signal?.aborted ? category(error, signal) : failure ?? category(error, signal, !!data);
        const status = !errorCategory ? "successful" : errorCategory === "user_cancellation" ? "cancelled" :
          errorCategory === "request_timeout" ? "timed_out" : errorCategory.endsWith("_rate_limit") ? "rate_limited" : "failed";
        const event = {
          requestKey, userId: userId ?? null, audience: userId ? "authenticated" : "guest",
          purpose, startedAt, completedAt: new Date(), status, errorCategory,
          provider: data ? "gemini" : null,
          model: data?.model && modelPattern.test(data.model) ? data.model : null,
          durationMs: data?.durationMs ?? null, firstTextMs: data?.timeToFirstTokenMs ?? null,
          inputTokens: data?.inputTokens ?? null, outputTokens: data?.outputTokens ?? null,
          totalTokens: data?.totalTokens ?? null, instructions: !!data?.projectInstructionsApplied,
          knowledge: !!data?.documentPassageCount, memory: !!data?.memoryPassageCount,
        };
        trackWrite(() => write(event)).catch(() => {});
      } catch { /* Best-effort telemetry must never alter generation. */ }
    },
  };
}

export function recordLocalLimit(req) {
  const insight = /\/insights\/?$/i.test((req.originalUrl ?? "").split("?")[0]);
  const userId = req.authUser?.id;
  const body = req.body ?? {};
  const identified = !insight && typeof body.requestId === "string" &&
    /^[a-f\d-]{36}$/i.test(body.requestId) && (!userId ||
      (typeof body.conversationId === "string" && /^[a-f\d]{24}$/i.test(body.conversationId)));
  usageRecorder({ userId, requestId: identified ? body.requestId.toLowerCase() : undefined,
    scope: identified && userId ? body.conversationId.toLowerCase() : undefined,
    purpose: insight ? "insights" : ["edit", "regenerate"].includes(body.action) ? body.action : "chat" })
    .finish({ code: "local_limit" });
}
