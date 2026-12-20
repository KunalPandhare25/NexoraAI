import { rateLimit } from "express-rate-limit";

const WINDOW_MS = 15 * 60 * 1000;
const rateLimitMessage = {
  status: "error",
  message: "Too many AI requests. Please try again later.",
};

export const guestAiRateLimit = rateLimit({
  windowMs: WINDOW_MS,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitMessage,
});

export const authenticatedAiRateLimit = rateLimit({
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
