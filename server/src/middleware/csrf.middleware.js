import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  REFRESH_COOKIE_NAME,
} from "../utils/auth.constants.js";
import authService from "../services/auth.service.js";

export const createCsrfProtection = (
  service = authService,
  { allowMissingRefreshToken = false } = {},
) => {
  return async (request, _response, next) => {
    const refreshToken = request.cookies?.[REFRESH_COOKIE_NAME];

    if (!refreshToken && allowMissingRefreshToken) {
      return next();
    }

    try {
      request.authSession = await service.getRefreshSession(
        refreshToken,
        request.cookies?.[CSRF_COOKIE_NAME],
        request.get(CSRF_HEADER_NAME),
      );
      next();
    } catch (error) {
      if (error.statusCode === 403) request.security?.("csrf");
      next(error);
    }
  };
};
