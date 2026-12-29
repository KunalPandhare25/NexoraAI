import env from "../config/env.js";
import {
  AUTH_COOKIE_PATH,
  CSRF_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
} from "../utils/auth.constants.js";

const cookieOptions = () => ({
  path: AUTH_COOKIE_PATH,
  sameSite: env.nodeEnv === "production" ? "none" : "lax",
  secure: env.nodeEnv === "production",
});

const setSessionCookies = (response, tokens) => {
  const maxAge = Math.max(0, tokens.refreshExpiresAt.getTime() - Date.now());
  const commonOptions = { ...cookieOptions(), maxAge };

  response.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, {
    ...commonOptions,
    httpOnly: true,
  });
  response.cookie(CSRF_COOKIE_NAME, tokens.csrfToken, {
    ...commonOptions,
    httpOnly: true,
  });
};

const clearSessionCookies = (response) => {
  const options = cookieOptions();
  response.clearCookie(REFRESH_COOKIE_NAME, {
    ...options,
    httpOnly: true,
  });
  response.clearCookie(CSRF_COOKIE_NAME, {
    ...options,
    httpOnly: true,
  });
};

export const createAuthController = (authService) => ({
  register: async (request, response) => {
    const user = await authService.register({
      fullName: request.body.fullName,
      email: request.body.email,
      password: request.body.password,
    });

    request.security?.("registration", user.id);
    response.status(201).json({ status: "success", data: { user } });
  },

  login: async (request, response) => {
    const tokens = await authService.login({
      email: request.body.email,
      password: request.body.password,
    }, request.security);

    request.security?.("login", tokens.user.id);
    setSessionCookies(response, tokens);
    response.status(200).json({
      status: "success",
      data: {
        accessToken: tokens.accessToken,
        csrfToken: tokens.csrfToken,
        user: tokens.user,
      },
    });
  },

  refresh: async (request, response) => {
    const tokens = await authService.rotateRefreshToken(
      request.authSession,
      request.cookies[REFRESH_COOKIE_NAME],
      request.security,
    );

    setSessionCookies(response, tokens);
    response.status(200).json({
      status: "success",
      data: {
        accessToken: tokens.accessToken,
        csrfToken: tokens.csrfToken,
        user: tokens.user,
      },
    });
  },

  csrf: async (request, response) => {
    const csrfToken = await authService.getCsrfToken(
      request.cookies[REFRESH_COOKIE_NAME],
      request.cookies[CSRF_COOKIE_NAME],
    );

    response.set("Cache-Control", "no-store");
    response.status(200).json({ status: "success", data: { csrfToken } });
  },

  logout: async (request, response) => {
    await authService.revokeSession(request.authSession);
    request.security?.("logout", request.authSession?.userId);
    clearSessionCookies(response);
    response.status(204).end();
  },

  me: async (request, response) => {
    response.status(200).json({
      status: "success",
      data: { user: request.authUser },
    });
  },
});
