import { rateLimit } from "express-rate-limit";

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: "error",
    message: "Too many authentication requests. Please try again later.",
  },
});

export default authRateLimit;
