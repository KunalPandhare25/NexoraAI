import bcrypt from "bcryptjs";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import jwt from "jsonwebtoken";
import env from "../config/env.js";
import RefreshSession from "../models/RefreshSession.js";
import User from "../models/User.js";

const BCRYPT_ROUNDS = 12;
const JWT_ISSUER = "nexora-ai";
const JWT_AUDIENCE = "nexora-ai-api";
const DUMMY_PASSWORD_HASH = bcrypt.hash(
  randomBytes(32).toString("base64url"),
  BCRYPT_ROUNDS,
);

const httpError = (statusCode, message) =>
  Object.assign(new Error(message), { statusCode });

const publicUser = (user) => ({
  id: String(user._id),
  fullName: user.fullName,
  email: user.email,
  role: user.role,
  isActive: user.isActive,
  lastLogin: user.lastLogin,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

const hashToken = (token) =>
  createHash("sha256").update(token, "utf8").digest("hex");

const tokensMatch = (provided, expected) => {
  if (typeof provided !== "string" || typeof expected !== "string") {
    return false;
  }

  const providedBuffer = Buffer.from(provided, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");

  return (
    providedBuffer.length === expectedBuffer.length &&
    timingSafeEqual(providedBuffer, expectedBuffer)
  );
};

const withSafeErrors = async (operation, duplicateMessage) => {
  try {
    return await operation();
  } catch (error) {
    if (error.statusCode) {
      throw error;
    }

    if (error.code === 11000 && duplicateMessage) {
      throw httpError(409, duplicateMessage);
    }

    throw httpError(503, "Authentication service is temporarily unavailable.");
  }
};

export const createAuthService = ({
  UserModel = User,
  RefreshSessionModel = RefreshSession,
} = {}) => {
  const createTokenSet = async (user, familyId = randomUUID()) => {
    const refreshToken = randomBytes(48).toString("base64url");
    const csrfToken = randomBytes(32).toString("base64url");
    const expiresAt = new Date(
      Date.now() + env.refreshTokenExpiresSeconds * 1000,
    );
    const accessToken = jwt.sign(
      { sub: String(user._id), sv: user.sessionVersion ?? 0 },
      env.jwtAccessSecret,
      {
        algorithm: "HS256",
        audience: JWT_AUDIENCE,
        expiresIn: env.jwtAccessExpiresIn,
        issuer: JWT_ISSUER,
      },
    );

    const session = await RefreshSessionModel.create({
      sessionVersion: user.sessionVersion ?? 0,
      userId: user._id,
      familyId,
      tokenHash: hashToken(refreshToken),
      csrfTokenHash: hashToken(csrfToken),
      expiresAt,
    });

    return {
      accessToken,
      csrfToken,
      refreshToken,
      refreshExpiresAt: expiresAt,
      session,
      user: publicUser(user),
    };
  };

  const revokeFamily = async (session) =>
    RefreshSessionModel.updateMany(
      {
        userId: session.userId,
        familyId: session.familyId,
        revokedAt: null,
      },
      { $set: { revokedAt: new Date() } },
    );

  return {
    async register({ fullName, email, password }) {
      return withSafeErrors(
        async () => {
          const user = await UserModel.create({
            role: "user",
            fullName: fullName.trim(),
            email: email.trim().toLowerCase(),
            passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
          });

          return publicUser(user);
        },
        "An account with this email already exists.",
      );
    },

    async login({ email, password }, record) {
      return withSafeErrors(async () => {
        const user = await UserModel.findOne({
          email: email.trim().toLowerCase(),
        }).select("+passwordHash");
        const passwordHash = user?.passwordHash || (await DUMMY_PASSWORD_HASH);
        const passwordMatches = await bcrypt.compare(password, passwordHash);

        if (!user || !passwordMatches || !user.isActive) {
          if (user && passwordMatches && !user.isActive) record?.("suspended_login", user._id);
          else record?.("login_failed");
          throw httpError(401, "Invalid email or password.");
        }

        user.lastLogin = new Date();
        await user.save();

        return createTokenSet(user);
      });
    },

    async verifyAdminCsrf(userId, token) {
      if (typeof token !== "string" || token.length < 32 || token.length > 256) return false;
      return Boolean(await RefreshSessionModel.exists({
        userId, csrfTokenHash: hashToken(token), revokedAt: null, expiresAt: { $gt: new Date() },
      }));
    },

    async getRefreshSession(refreshToken, csrfCookie, csrfHeader) {
      if (
        typeof refreshToken !== "string" ||
        refreshToken.length < 32 ||
        refreshToken.length > 256
      ) {
        throw httpError(401, "Invalid or expired session.");
      }

      return withSafeErrors(async () => {
        const session = await RefreshSessionModel.findOne({
          tokenHash: hashToken(refreshToken),
        }).select("+tokenHash +csrfTokenHash");

        if (!session) {
          throw httpError(401, "Invalid or expired session.");
        }

        const csrfMatches =
          tokensMatch(csrfCookie, csrfHeader) &&
          tokensMatch(hashToken(csrfCookie || ""), session.csrfTokenHash);

        if (!csrfMatches) {
          throw httpError(403, "CSRF validation failed.");
        }

        return session;
      });
    },

    async getCsrfToken(refreshToken, csrfCookie) {
      if (
        typeof refreshToken !== "string" ||
        refreshToken.length < 32 ||
        refreshToken.length > 256
      ) {
        throw httpError(401, "Invalid or expired session.");
      }

      return withSafeErrors(async () => {
        const session = await RefreshSessionModel.findOne({
          tokenHash: hashToken(refreshToken),
          revokedAt: null,
          expiresAt: { $gt: new Date() },
        }).select("+csrfTokenHash");

        if (
          !session ||
          !tokensMatch(
            hashToken(csrfCookie || ""),
            session.csrfTokenHash,
          )
        ) {
          throw httpError(401, "Invalid or expired session.");
        }

        return csrfCookie;
      });
    },

    async rotateRefreshToken(session, refreshToken, record) {
      return withSafeErrors(async () => {
        if (!session || session.tokenHash !== hashToken(refreshToken)) {
          throw httpError(401, "Invalid or expired session.");
        }

        if (session.revokedAt) {
          record?.("replay", session.userId);
          await revokeFamily(session);
          throw httpError(401, "Invalid or expired session.");
        }

        const now = new Date();
        if (session.expiresAt <= now) {
          await RefreshSessionModel.updateOne(
            { _id: session._id, revokedAt: null },
            { $set: { revokedAt: now } },
          );
          throw httpError(401, "Invalid or expired session.");
        }

        const user = await UserModel.findById(session.userId);
        if (!user || !user.isActive || (session.sessionVersion ?? 0) !== (user.sessionVersion ?? 0)) {
          await revokeFamily(session);
          throw httpError(401, "Invalid or expired session.");
        }

        const nextTokenSet = await createTokenSet(user, session.familyId);
        const revokedSession = await RefreshSessionModel.findOneAndUpdate(
          {
            _id: session._id,
            revokedAt: null,
            expiresAt: { $gt: now },
          },
          {
            $set: {
              revokedAt: now,
              replacedBy: nextTokenSet.session._id,
            },
          },
          { returnDocument: "after" },
        );

        if (!revokedSession) {
          record?.("replay", session.userId);
          await revokeFamily(session);
          throw httpError(401, "Invalid or expired session.");
        }

        return nextTokenSet;
      });
    },

    async revokeSession(session) {
      if (!session) {
        return;
      }

      return withSafeErrors(() =>
        RefreshSessionModel.updateOne(
          { _id: session._id, revokedAt: null },
          { $set: { revokedAt: new Date() } },
        ),
      );
    },

    async authenticateAccessToken(accessToken) {
      let payload;
      try {
        payload = jwt.verify(accessToken, env.jwtAccessSecret, {
          algorithms: ["HS256"],
          audience: JWT_AUDIENCE,
          issuer: JWT_ISSUER,
        });
      } catch {
        throw httpError(401, "Authentication required.");
      }

      if (!payload || typeof payload.sub !== "string" || !Number.isSafeInteger(payload.exp)) {
        throw httpError(401, "Authentication required.");
      }

      return withSafeErrors(async () => {
        const lookup = UserModel.findById(payload.sub,
          "fullName email role isActive sessionVersion lastLogin createdAt updatedAt");
        const user = await (lookup.lean ? lookup.lean() : lookup);
        // Match schema defaults on legacy rows. Explicit null stays inactive.
        if (user) UserModel.applyDefaults?.(user);
        if (!user || user.isActive !== true || (payload.sv ?? 0) !== (user.sessionVersion ?? 0)) {
          throw httpError(401, "Authentication required.");
        }
        return publicUser(user);
      });
    },
  };
};

const authService = createAuthService();

export default authService;
