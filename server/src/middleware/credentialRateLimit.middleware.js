import { rateLimit } from "express-rate-limit";

const credentialRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: "error",
    message: "Too many sign-in attempts. Please try again later.",
  },
});

export default credentialRateLimit;
