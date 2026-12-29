import { isIPv4, isIP } from "node:net";

const ipv4 = address => address?.replace(/^::ffff:/i, "");

export function configureIngress(app, { nodeEnv, clientUrl }, proxy) {
  if (nodeEnv !== "production") return;
  if (!isIPv4(proxy) || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(proxy)) {
    throw new Error("Production requires one private TRUSTED_PROXY_IPV4 address.");
  }

  const { host } = new URL(clientUrl);
  const trusted = (address, hop) => hop === 0 && ipv4(address) === proxy;
  app.set("trust proxy", trusted);
  app.use((req, res, next) => {
    const peer = req.socket.remoteAddress;
    // The local Docker health probe never needs access to an API route.
    if (req.method === "HEAD" && req.url === "/health" &&
        (ipv4(peer) === "127.0.0.1" || peer === "::1")) return next();

    const client = req.get("x-forwarded-for");
    if (!trusted(peer, 0) || !isIP(client) || client.includes("%") ||
        req.headers.forwarded !== undefined || req.get("x-forwarded-proto") !== "https" ||
        req.get("host") !== host || req.get("x-forwarded-host") !== host ||
        !req.secure || req.ip !== client) {
      return res.status(403).end();
    }
    next();
  });
}
