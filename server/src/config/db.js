import mongoose from "mongoose";
import env from "./env.js";

const connection = mongoose.connection;
const dnsErrorCodes = new Set(["ENOTFOUND", "EAI_AGAIN", "ENODATA", "ESERVFAIL"]);
const networkErrorCodes = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ETIMEDOUT",
]);
const tlsErrorCodes = new Set([
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "ERR_TLS_CERT_SIGNATURE_ALGORITHM_UNSUPPORTED",
  "ERR_SSL_WRONG_VERSION_NUMBER",
]);

const hasUnescapedCredentialCharacters = (uri) => {
  const scheme = uri.match(/^mongodb(?:\+srv)?:\/\//i)?.[0];
  if (!scheme) {
    return false;
  }

  const remainder = uri.slice(scheme.length);
  const firstAt = remainder.indexOf("@");
  if (firstAt < 0) {
    return false;
  }

  const firstDelimiter = remainder.search(/[/?#]/);
  if (
    (firstDelimiter >= 0 && firstDelimiter < firstAt) ||
    remainder.indexOf("@", firstAt + 1) >= 0
  ) {
    return true;
  }

  const userInfo = remainder.slice(0, firstAt);
  const separator = userInfo.indexOf(":");
  const username = separator < 0 ? userInfo : userInfo.slice(0, separator);
  const password = separator < 0 ? "" : userInfo.slice(separator + 1);
  const reservedCharacters = /[:/?#\[\]@]/;

  return reservedCharacters.test(username) || reservedCharacters.test(password);
};

const collectErrors = (initialError) => {
  const pending = [initialError];
  const errors = [];
  const seen = new Set();

  while (pending.length > 0 && errors.length < 50) {
    const current = pending.shift();
    if (!current || typeof current !== "object" || seen.has(current)) {
      continue;
    }

    seen.add(current);
    errors.push(current);

    for (const related of [
      current.cause,
      current.originalError,
      current.error,
      current.reason,
    ]) {
      if (related && typeof related === "object") {
        pending.push(related);
      }
    }

    const servers = current.reason?.servers ?? current.servers;
    if (servers instanceof Map) {
      for (const server of servers.values()) {
        if (server?.error) {
          pending.push(server.error);
        }
      }
    }
  }

  return errors;
};

const describeMongoError = (error) => {
  const errors = collectErrors(error);
  const names = errors.map((item) => item.name);
  const codes = errors.map((item) => item.code);
  const codeNames = errors.map((item) => item.codeName);
  const messages = errors.map((item) => item.message).filter(Boolean);

  if (
    codes.some((code) => code === 18) ||
    codeNames.includes("AuthenticationFailed") ||
    messages.some((message) => /authentication failed|bad auth/i.test(message))
  ) {
    return "authentication failure. Check the Atlas database username and password.";
  }

  const dnsCode = codes.find((code) => dnsErrorCodes.has(code));
  if (dnsCode) {
    return `DNS resolution failure (${dnsCode}). Check the Atlas cluster hostname and DNS resolver.`;
  }

  const tlsCode = codes.find(
    (code) =>
      tlsErrorCodes.has(code) ||
      (typeof code === "string" && /^(ERR_TLS|ERR_SSL|CERT)_/.test(code)),
  );
  if (tlsCode || names.some((name) => /TLS|SSL/i.test(name))) {
    const safeCode =
      typeof tlsCode === "string" && /^(ERR_TLS|ERR_SSL|CERT)_[A-Z0-9_]+$/.test(tlsCode)
        ? ` (${tlsCode})`
        : "";
    return `TLS error${safeCode}. Check system time, certificate trust, and TLS-capable network access.`;
  }

  if (names.some((name) => name === "MongoParseError" || name === "MongoInvalidArgumentError")) {
    if (hasUnescapedCredentialCharacters(env.mongoUri)) {
      return "invalid connection string: MongoDB credentials contain unescaped reserved characters. Percent-encode the username and password before adding them to the URI.";
    }

    return "invalid connection string. Check the MongoDB URI format and percent-encode reserved credential characters.";
  }

  const networkCode = codes.find((code) => networkErrorCodes.has(code));
  if (networkCode) {
    return `network connection failure (${networkCode}). Check outbound access and the Atlas IP access list.`;
  }

  if (
    names.some(
      (name) =>
        name === "MongoServerSelectionError" ||
        name === "MongoNetworkTimeoutError",
    )
  ) {
    return "server selection timeout. Check outbound access, Atlas availability, and the Atlas IP access list.";
  }

  return "connection failure. Check the MongoDB URI, Atlas availability, and network access.";
};

connection.on("connected", () => {
  console.log("MongoDB connected.");
});

connection.on("disconnected", () => {
  console.warn("MongoDB disconnected.");
});

connection.on("error", (error) => {
  console.error(`MongoDB connection error: ${describeMongoError(error)}`);
});

const connectDB = async () => {
  await mongoose.connect(env.mongoUri, {
    serverSelectionTimeoutMS: 10000,
  });

  return connection;
};

const disconnectDB = async () => {
  await mongoose.disconnect();
};

export { connectDB, disconnectDB, connection, describeMongoError };
