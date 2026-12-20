import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { createApp } from "../src/app.js";
import { requireRole } from "../src/middleware/auth.middleware.js";
import env from "../src/config/env.js";

const user = {
  id: "test-user-id",
  fullName: "Nexora User",
  email: "user@example.com",
  role: "user",
  isActive: true,
};

const createFakeAuthService = () => ({
  register: async (data) => ({
    id: user.id,
    fullName: data.fullName,
    email: data.email,
    role: "user",
  }),
  login: async () => ({
    accessToken: "test-access-token",
    refreshToken: "test-refresh-token-secret",
    csrfToken: "test-csrf-token",
    refreshExpiresAt: new Date(Date.now() + 60_000),
    user,
  }),
  getRefreshSession: async (refreshToken, csrfCookie, csrfHeader) => {
    const csrfByRefreshToken = {
      "test-refresh-token-secret": "test-csrf-token",
      "rotated-refresh-token-secret": "rotated-csrf-token",
    };
    if (!refreshToken) {
      throw Object.assign(new Error("Invalid session."), { statusCode: 401 });
    }
    if (
      csrfCookie !== csrfByRefreshToken[refreshToken] ||
      csrfHeader !== csrfCookie
    ) {
      throw Object.assign(new Error("CSRF validation failed."), {
        statusCode: 403,
      });
    }
    return { id: "test-session" };
  },
  getCsrfToken: async (refreshToken, csrfCookie) => {
    const csrfByRefreshToken = {
      "test-refresh-token-secret": "test-csrf-token",
      "rotated-refresh-token-secret": "rotated-csrf-token",
    };
    if (csrfCookie !== csrfByRefreshToken[refreshToken]) {
      throw Object.assign(new Error("Invalid session."), { statusCode: 401 });
    }
    return csrfCookie;
  },
  rotateRefreshToken: async () => ({
    accessToken: "rotated-access-token",
    refreshToken: "rotated-refresh-token-secret",
    csrfToken: "rotated-csrf-token",
    refreshExpiresAt: new Date(Date.now() + 60_000),
    user,
  }),
  revokeSession: async () => {},
  authenticateAccessToken: async (token) => {
    if (token !== "test-access-token") {
      throw Object.assign(new Error("Authentication required."), {
        statusCode: 401,
      });
    }
    return user;
  },
});

const startTestServer = async (service) => {
  const server = createServer(createApp({ service }));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
  };
};

const cookiesFrom = (response) =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";", 1)[0])
    .join("; ");

test("auth routes validate registration, protect cookie sessions, and return a profile", async (t) => {
  const service = createFakeAuthService();
  const { server, baseUrl } = await startTestServer(service);
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const disallowedRole = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:5173",
    },
    body: JSON.stringify({
      fullName: "Nexora User",
      email: "user@example.com",
      password: "correct-horse-42",
      role: "admin",
    }),
  });
  assert.equal(disallowedRole.status, 400);

  const untrustedOrigin = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://untrusted.example",
    },
    body: JSON.stringify({
      fullName: "Nexora User",
      email: "user@example.com",
      password: "correct-horse-42",
    }),
  });
  assert.equal(untrustedOrigin.status, 403);

  const oversizedPassword = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:5173",
    },
    body: JSON.stringify({
      fullName: "Nexora User",
      email: "user@example.com",
      password: "é".repeat(37),
    }),
  });
  assert.equal(oversizedPassword.status, 400);

  const registration = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:5173",
    },
    body: JSON.stringify({
      fullName: "Nexora User",
      email: "USER@example.com",
      password: "correct-horse-42",
    }),
  });
  assert.equal(registration.status, 201);

  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:5173",
    },
    body: JSON.stringify({
      email: "user@example.com",
      password: "correct-horse-42",
    }),
  });
  assert.equal(login.status, 200);
  const loginBody = await login.json();
  const loginCookies = login.headers.getSetCookie();
  assert.ok(loginBody.data.accessToken);
  assert.equal(JSON.stringify(loginBody).includes("test-refresh-token-secret"), false);
  assert.equal(loginBody.data.csrfToken, "test-csrf-token");
  assert.ok(loginCookies.some((cookie) => /nexora_refresh=.*HttpOnly/i.test(cookie)));
  assert.ok(loginCookies.some((cookie) => /nexora_csrf=.*HttpOnly/i.test(cookie)));
  const expectedSameSite = env.nodeEnv === "production" ? /SameSite=None/i : /SameSite=Lax/i;
  assert.ok(loginCookies.every((cookie) => expectedSameSite.test(cookie)));
  if (env.nodeEnv === "production") {
    assert.ok(loginCookies.every((cookie) => /;\s*Secure/i.test(cookie)));
  }
  const cookieHeader = cookiesFrom(login);
  const csrfBootstrap = await fetch(`${baseUrl}/api/auth/csrf`, {
    headers: {
      Cookie: cookieHeader,
      Origin: "http://localhost:5173",
    },
  });
  assert.equal(csrfBootstrap.status, 200);
  assert.equal((await csrfBootstrap.json()).data.csrfToken, "test-csrf-token");
  assert.equal(csrfBootstrap.headers.get("cache-control"), "no-store");

  const rejectedRefresh = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: "POST",
    headers: { Cookie: cookieHeader, "X-CSRF-Token": "invalid" },
  });
  assert.equal(rejectedRefresh.status, 403);

  const refresh = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: "POST",
    headers: { Cookie: cookieHeader, "X-CSRF-Token": "test-csrf-token" },
  });
  assert.equal(refresh.status, 200);
  const refreshBody = await refresh.json();
  assert.equal(refreshBody.data.accessToken, "rotated-access-token");
  assert.equal(refreshBody.data.csrfToken, "rotated-csrf-token");

  const logout = await fetch(`${baseUrl}/api/auth/logout`, {
    method: "POST",
    headers: {
      Cookie: cookiesFrom(refresh),
      "X-CSRF-Token": "rotated-csrf-token",
    },
  });
  assert.equal(logout.status, 204);
  assert.ok(logout.headers.getSetCookie().every((cookie) => /Expires=/i.test(cookie)));

  const profile = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: "Bearer test-access-token" },
  });
  assert.equal(profile.status, 200);
  assert.equal((await profile.json()).data.user.email, "user@example.com");
});

test("role authorization denies users without the requested role", () => {
  let forbidden;
  requireRole("admin")(
    { authUser: user },
    {},
    (error) => {
      forbidden = error;
    },
  );
  assert.equal(forbidden.statusCode, 403);

  let passed = false;
  requireRole("user")({ authUser: user }, {}, () => {
    passed = true;
  });
  assert.equal(passed, true);
});
