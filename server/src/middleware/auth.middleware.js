import authService from "../services/auth.service.js";

export const createAuthMiddleware = (service = authService) => {
  return async (request, _response, next) => {
    const authorization = request.get("authorization") || "";
    const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(authorization);

    if (!match) {
      const error = new Error("Authentication required.");
      error.statusCode = 401;
      return next(error);
    }

    try {
      request.authUser = await service.authenticateAccessToken(match[1]);
      next();
    } catch (error) {
      next(error);
    }
  };
};

export const requireRole = (...roles) => (request, _response, next) => {
  if (!request.authUser) {
    const error = new Error("Authentication required.");
    error.statusCode = 401;
    return next(error);
  }

  if (!roles.includes(request.authUser.role)) {
    if (roles.includes("admin")) request.security?.("admin_denied");
    const error = new Error("You do not have permission to access this resource.");
    error.statusCode = 403;
    return next(error);
  }

  next();
};
