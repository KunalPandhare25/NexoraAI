import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { ipKeyGenerator } from "express-rate-limit";
import { configureIngress } from "../src/middleware/ingress.js";

const config = { nodeEnv: "production", clientUrl: "https://edge.test" };
const peer = "172.29.44.2";

test("production rejects missing, public, wildcard and subnet proxy settings", () => {
  for (const value of [undefined, "true", "0.0.0.0", "::1", "192.0.2.5", "172.29.44.0/28", "10.0.0.1,10.0.0.2"]) {
    assert.throws(() => configureIngress(express(), config, value), /TRUSTED_PROXY_IPV4/);
  }
});

test("only the immediate dedicated peer is trusted including mapped IPv4", () => {
  const app = express();
  configureIngress(app, config, peer);
  const trust = app.get("trust proxy fn");
  assert.equal(trust(peer, 0), true);
  assert.equal(trust("::ffff:" + peer, 0), true);
  assert.equal(trust(peer, 1), false);
  assert.equal(trust("172.29.44.3", 0), false);
  assert.equal(trust("127.0.0.1", 0), false);
});

test("SSH tunnel development never trusts supplied forwarding headers", () => {
  const app = express();
  configureIngress(app, { ...config, nodeEnv: "development" }, peer);
  assert.equal(app.get("trust proxy"), false);
});

test("production requires a single client IP, exact host and HTTPS from the peer", () => {
  let guard;
  configureIngress({ set() {}, use(fn) { guard = fn; } }, config, peer);
  function allowed(changes = {}, remoteAddress = peer) {
    const headers = { host: "edge.test", "x-forwarded-host": "edge.test", "x-forwarded-proto": "https",
      "x-forwarded-for": "192.0.2.1", ...changes };
    return guard({ socket: { remoteAddress }, headers, get: k => headers[k],
      secure: true, ip: headers["x-forwarded-for"] }, {
      status(code) { assert.equal(code, 403); return { end: () => false }; },
    }, () => true) ?? true;
  }
  assert.equal(allowed(), true);
  assert.equal(allowed({ "x-forwarded-for": "2001:db8::1" }), true);
  assert.equal(allowed({}, "172.29.44.3"), false);
  for (const changes of [{ host: "evil.test" }, { "x-forwarded-host": "evil.test" },
    { "x-forwarded-proto": "http" }, { forwarded: "for=192.0.2.4" },
    ...[undefined, "192.0.2.1, 192.0.2.2", "192.0.2.1:443", "fe80::1%eth0"].map(ip => ({ "x-forwarded-for": ip }))]) {
    assert.equal(allowed(changes), false);
  }
});

test("IPv4 addresses get separate keys and IPv6 keeps the limiter's default /56 grouping", () => {
  assert.notEqual(ipKeyGenerator("192.0.2.1"), ipKeyGenerator("192.0.2.2"));
  assert.equal(ipKeyGenerator("2001:db8:1234:5601::1"), ipKeyGenerator("2001:db8:1234:56ff::2"));
  assert.notEqual(ipKeyGenerator("2001:db8:1234:5601::1"), ipKeyGenerator("2001:db8:1234:5701::1"));
});
