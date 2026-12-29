import dotenv from "dotenv";

dotenv.config();

const requiredVariables = [
  "PORT",
  "NODE_ENV",
  "CLIENT_URL",
  "MONGODB_URI",
  "JWT_ACCESS_SECRET",
  "JWT_ACCESS_EXPIRES_IN",
  "REFRESH_TOKEN_EXPIRES_IN",
];
const missingVariables = requiredVariables.filter((name) => !process.env[name]);

if (missingVariables.length > 0) {
  throw new Error(
    `Missing required environment variables: ${missingVariables.join(", ")}`,
  );
}

const port = Number(process.env.PORT);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

const allowedEnvironments = ["development", "test", "production"];

if (!allowedEnvironments.includes(process.env.NODE_ENV)) {
  throw new Error(
    `NODE_ENV must be one of: ${allowedEnvironments.join(", ")}.`,
  );
}

let clientUrl;

try {
  const parsedClientUrl = new URL(process.env.CLIENT_URL);
  if (!["http:", "https:"].includes(parsedClientUrl.protocol)) {
    throw new Error("CLIENT_URL must use HTTP or HTTPS.");
  }
  clientUrl = parsedClientUrl.origin;
} catch {
  throw new Error("CLIENT_URL must be a valid HTTP or HTTPS URL.");
}

if (process.env.NODE_ENV === "production" && !clientUrl.startsWith("https://")) {
  throw new Error("Production CLIENT_URL must use HTTPS.");
}

const mongoUri = process.env.MONGODB_URI.trim();

if (!/^mongodb(\+srv)?:\/\/\S+$/i.test(mongoUri)) {
  throw new Error("MONGODB_URI must be a valid MongoDB connection URI.");
}

const jwtAccessSecret = process.env.JWT_ACCESS_SECRET;

if (Buffer.byteLength(jwtAccessSecret, "utf8") < 32) {
  throw new Error("JWT_ACCESS_SECRET must be at least 32 bytes.");
}

if (/^(?:replace|change|your|placeholder)[_-]/i.test(jwtAccessSecret)) {
  throw new Error("JWT_ACCESS_SECRET must be replaced with a unique random secret.");
}

const durationToSeconds = (name, value, maximumSeconds) => {
  const match = /^([1-9]\d*)(s|m|h|d)$/.exec(value);
  if (!match) {
    throw new Error(`${name} must use a positive duration such as 15m or 7d.`);
  }

  const multipliers = { s: 1, m: 60, h: 3600, d: 86400 };
  const seconds = Number(match[1]) * multipliers[match[2]];

  if (!Number.isSafeInteger(seconds) || seconds > maximumSeconds) {
    throw new Error(`${name} exceeds its maximum allowed duration.`);
  }

  return seconds;
};

const jwtAccessExpiresIn = process.env.JWT_ACCESS_EXPIRES_IN;
const jwtAccessExpiresSeconds = durationToSeconds(
  "JWT_ACCESS_EXPIRES_IN",
  jwtAccessExpiresIn,
  15 * 60,
);
const refreshTokenExpiresIn = process.env.REFRESH_TOKEN_EXPIRES_IN;
const refreshTokenExpiresSeconds = durationToSeconds(
  "REFRESH_TOKEN_EXPIRES_IN",
  refreshTokenExpiresIn,
  90 * 24 * 60 * 60,
);
const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || "";
const geminiModel = process.env.GEMINI_MODEL?.trim() || "gemini-3.6-flash";
const geminiRequestTimeoutValue =
  process.env.GEMINI_REQUEST_TIMEOUT_MS?.trim() || "60000";
const geminiRequestTimeoutMs = Number(geminiRequestTimeoutValue);

if (geminiModel.length > 150 || /[\r\n]/.test(geminiModel)) {
  throw new Error("GEMINI_MODEL must be a valid model identifier.");
}

if (
  !/^\d+$/.test(geminiRequestTimeoutValue) ||
  !Number.isSafeInteger(geminiRequestTimeoutMs) ||
  geminiRequestTimeoutMs < 1_000 ||
  geminiRequestTimeoutMs > 60_000
) {
  throw new Error(
    "GEMINI_REQUEST_TIMEOUT_MS must be an integer between 1000 and 60000.",
  );
}

const env = Object.freeze({
  port,
  nodeEnv: process.env.NODE_ENV,
  clientUrl,
  mongoUri,
  jwtAccessSecret,
  jwtAccessExpiresIn,
  jwtAccessExpiresSeconds,
  refreshTokenExpiresIn,
  refreshTokenExpiresSeconds,
  geminiApiKey,
  geminiModel,
  geminiRequestTimeoutMs,
});

export default env;
