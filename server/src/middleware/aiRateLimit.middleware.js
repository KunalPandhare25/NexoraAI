import { recordLocalLimit } from "../services/aiUsage.js";
import { rateLimit } from "express-rate-limit";

const WINDOW_MS = 15 * 60 * 1000;
const rateLimitMessage = {
  status: "error",
  message: "Too many AI requests. Please try again later.",
};

function reject(req, res) {
  recordLocalLimit(req);
  res.status(429).json(rateLimitMessage);
}

export const guestAiRateLimit = rateLimit({
  handler: reject,
  windowMs: WINDOW_MS,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitMessage,
});

export const authenticatedAiRateLimit = rateLimit({
  handler: reject,
  windowMs: WINDOW_MS,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitMessage,
});

export const createGlobalAiUsageLimit = ({
  limit = 100,
  windowMs = WINDOW_MS,
  now = Date.now,
} = {}) => {
  let windowStartedAt = now();
  let requestCount = 0;

  return (_request, response, next) => {
    const currentTime = now();
    if (currentTime - windowStartedAt >= windowMs) {
      windowStartedAt = currentTime;
      requestCount = 0;
    }

    if (requestCount >= limit) {
      _request.security?.("rate_limit");
      recordLocalLimit(_request);
      return response.status(429).json({
        status: "error",
        message: "AI usage capacity is temporarily exhausted.",
      });
    }

    requestCount += 1;
    next();
  };
};

export const globalAiUsageLimit = createGlobalAiUsageLimit();
