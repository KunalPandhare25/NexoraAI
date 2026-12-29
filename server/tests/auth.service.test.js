import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import env from "../src/config/env.js";
import { createAuthService } from "../src/services/auth.service.js";

class FakeUserModel {
  static records = [];
  static nextId = 1;

  static reset() {
    this.records = [];
    this.nextId = 1;
  }

  static async create(fields) {
    if (this.records.some((user) => user.email === fields.email)) {
      throw Object.assign(new Error("duplicate key"), { code: 11000 });
    }

    const user = {
      _id: String(this.nextId++),
      role: "user",
      isActive: true,
      lastLogin: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...fields,
      async save() {
        this.updatedAt = new Date();
      },
    };
    this.records.push(user);
    return user;
  }

  static findOne({ email }) {
    const user = this.records.find((record) => record.email === email) || null;
    return { select: async () => user };
  }

  static async findById(id) {
    return this.records.find((record) => record._id === String(id)) || null;
  }
}

class FakeRefreshSessionModel {
  static async exists(filter) {
    return this.records.some(row => row.userId === filter.userId && row.csrfTokenHash === filter.csrfTokenHash &&
      row.revokedAt === null && row.expiresAt > filter.expiresAt.$gt);
  }
  static records = [];
  static nextId = 1;

  static reset() {
    this.records = [];
    this.nextId = 1;
  }

  static async create(fields) {
    const session = {
      _id: String(this.nextId++),
      revokedAt: null,
      replacedBy: null,
      ...fields,
    };
    this.records.push(session);
    return session;
  }

  static findOne({ tokenHash }) {
    const session =
      this.records.find((record) => record.tokenHash === tokenHash) || null;
    return { select: async () => session };
  }

  static async findOneAndUpdate(filter, update) {
    const session = this.records.find(
      (record) =>
        record._id === String(filter._id) &&
        record.revokedAt === null &&
        record.expiresAt > filter.expiresAt.$gt,
    );

    if (!session) {
      return null;
    }

    Object.assign(session, update.$set);
    return session;
  }

  static async updateMany(filter, update) {
    for (const session of this.records) {
      if (
        session.userId === filter.userId &&
        session.familyId === filter.familyId &&
        session.revokedAt === filter.revokedAt
      ) {
        Object.assign(session, update.$set);
      }
    }
  }

  static async updateOne(filter, update) {
    const session = this.records.find(
      (record) =>
        record._id === String(filter._id) &&
        record.revokedAt === filter.revokedAt,
    );
    if (session) Object.assign(session, update.$set);
  }
}

const createService = () => {
  FakeUserModel.reset();
  FakeRefreshSessionModel.reset();
  return createAuthService({
    UserModel: FakeUserModel,
    RefreshSessionModel: FakeRefreshSessionModel,
  });
};

const createUser = (service, overrides = {}) =>
  service.register({
    fullName: "Nexora User",
    email: "  User@Example.com ",
    password: "correct-horse-42",
    ...overrides,
  });

test("registration normalizes email, hashes passwords, and does not expose hashes", async () => {
  const service = createService();
  const user = await createUser(service);

  assert.equal(user.email, "user@example.com");
  assert.equal(user.role, "user");
  assert.equal(Object.hasOwn(user, "passwordHash"), false);
  assert.equal(
    await bcrypt.compare("correct-horse-42", FakeUserModel.records[0].passwordHash),
    true,
  );
});

test("duplicate registration and incorrect or inactive login fail safely", async () => {
  const service = createService();
  await createUser(service);

  await assert.rejects(
    createUser(service, { email: "user@example.com" }),
    (error) => error.statusCode === 409,
  );
  await assert.rejects(
    service.login({ email: "user@example.com", password: "wrong-password" }),
    (error) =>
      error.statusCode === 401 &&
      error.message === "Invalid email or password.",
  );
  await assert.rejects(
    service.login({ email: "missing@example.com", password: "wrong-password" }, type => assert.equal(type, "login_failed")),
    (error) =>
      error.statusCode === 401 &&
      error.message === "Invalid email or password.",
  );

  FakeUserModel.records[0].isActive = false;
  await assert.rejects(
    service.login({ email: "user@example.com", password: "correct-horse-42" }),
    (error) => error.statusCode === 401,
  );
});

test("login issues short-lived access credentials and stores only refresh-token hashes", async () => {
  const service = createService();
  await createUser(service);
  const tokens = await service.login({
    email: "user@example.com",
    password: "correct-horse-42",
  });
  const session = FakeRefreshSessionModel.records[0];

  assert.ok(tokens.accessToken);
  assert.ok(tokens.refreshToken);
  assert.ok(tokens.csrfToken);
  assert.ok(tokens.user.lastLogin instanceof Date);
  assert.notEqual(
    session.tokenHash,
    tokens.refreshToken,
  );
  assert.equal(
    session.tokenHash,
    createHash("sha256").update(tokens.refreshToken).digest("hex"),
  );
  assert.equal(Object.hasOwn(tokens.user, "passwordHash"), false);
});

test("suspension and session version changes invalidate existing credentials after reactivation", async () => {
  const service = createService();
  await createUser(service);
  const credentials = { email: "user@example.com", password: "correct-horse-42" };
  const first = await service.login(credentials);
  const second = await service.login(credentials);
  const user = FakeUserModel.records[0];
  assert.equal(await service.verifyAdminCsrf(user._id, first.csrfToken), true);
  assert.equal(await service.verifyAdminCsrf("other", first.csrfToken), false);
  assert.equal(await service.verifyAdminCsrf(user._id, "bad"), false);
  user.isActive = false;
  await assert.rejects(service.authenticateAccessToken(first.accessToken), { statusCode: 401 });
  await assert.rejects(service.rotateRefreshToken(first.session, first.refreshToken), { statusCode: 401 });
  assert.equal(await service.verifyAdminCsrf(user._id, first.csrfToken), false);
  user.sessionVersion = 1;
  user.isActive = true;
  await assert.rejects(service.authenticateAccessToken(second.accessToken), { statusCode: 401 });
  await assert.rejects(service.rotateRefreshToken(second.session, second.refreshToken), { statusCode: 401 });
  const next = await service.login(credentials);
  assert.equal((await service.authenticateAccessToken(next.accessToken)).id, user._id);
  const rotated = await service.rotateRefreshToken(next.session, next.refreshToken);
  user.sessionVersion++;
  await assert.rejects(service.authenticateAccessToken(rotated.accessToken), { statusCode: 401 });
  await assert.rejects(service.rotateRefreshToken(rotated.session, rotated.refreshToken), { statusCode: 401 });
});

test("refresh rotation revokes the old token and replay revokes its token family", async () => {
  const service = createService();
  await createUser(service);
  const initial = await service.login({
    email: "user@example.com",
    password: "correct-horse-42",
  });
  const oldSession = await service.getRefreshSession(
    initial.refreshToken,
    initial.csrfToken,
    initial.csrfToken,
  );
  const rotated = await service.rotateRefreshToken(
    oldSession,
    initial.refreshToken,
  );

  assert.ok(oldSession.revokedAt instanceof Date);
  assert.notEqual(rotated.refreshToken, initial.refreshToken);
  assert.notEqual(
    FakeRefreshSessionModel.records[1].tokenHash,
    rotated.refreshToken,
  );

  const recorded = [];
  const replayedSession = await service.getRefreshSession(
    initial.refreshToken,
    initial.csrfToken,
    initial.csrfToken,
  );
  await assert.rejects(
    service.rotateRefreshToken(replayedSession, initial.refreshToken, type => recorded.push(type)),
    (error) => error.statusCode === 401,
  );
  assert.deepEqual(recorded, ["replay"]);
  assert.ok(FakeRefreshSessionModel.records.every((record) => record.revokedAt));
});

test("refresh requires a matching CSRF token and invalid access tokens are rejected", async () => {
  const service = createService();
  await createUser(service);
  const tokens = await service.login({
    email: "user@example.com",
    password: "correct-horse-42",
  });

  assert.equal(
    await service.getCsrfToken(tokens.refreshToken, tokens.csrfToken),
    tokens.csrfToken,
  );
  await assert.rejects(
    service.getCsrfToken(tokens.refreshToken, "incorrect-csrf-token"),
    (error) => error.statusCode === 401,
  );
  await assert.rejects(
    service.getRefreshSession(tokens.refreshToken, tokens.csrfToken, "wrong"),
    (error) => error.statusCode === 403,
  );
  await assert.rejects(
    service.authenticateAccessToken("invalid.jwt.token"),
    (error) => error.statusCode === 401,
  );
  const expiredAccessToken = jwt.sign(
    { sub: "1" },
    env.jwtAccessSecret,
    {
      algorithm: "HS256",
      audience: "nexora-ai-api",
      expiresIn: -1,
      issuer: "nexora-ai",
    },
  );
  await assert.rejects(
    service.authenticateAccessToken(expiredAccessToken),
    (error) => error.statusCode === 401,
  );
});

test("expired refresh sessions cannot be rotated", async () => {
  const service = createService();
  await createUser(service);
  const tokens = await service.login({
    email: "user@example.com",
    password: "correct-horse-42",
  });
  FakeRefreshSessionModel.records[0].expiresAt = new Date(Date.now() - 1000);
  const session = await service.getRefreshSession(
    tokens.refreshToken,
    tokens.csrfToken,
    tokens.csrfToken,
  );

  await assert.rejects(
    service.rotateRefreshToken(session, tokens.refreshToken),
    (error) => error.statusCode === 401,
  );
  assert.ok(session.revokedAt instanceof Date);
});

test("database errors do not leak driver messages", async () => {
  const service = createAuthService({
    UserModel: {
      create: async () => {
        throw new Error("private database diagnostic");
      },
    },
    RefreshSessionModel: FakeRefreshSessionModel,
  });

  await assert.rejects(
    service.register({
      fullName: "Nexora User",
      email: "user@example.com",
      password: "correct-horse-42",
    }),
    (error) =>
      error.statusCode === 503 &&
      error.message === "Authentication service is temporarily unavailable." &&
      !error.message.includes("private database diagnostic"),
  );
});
