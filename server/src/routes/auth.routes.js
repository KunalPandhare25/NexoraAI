import { Router } from "express";
import { createAuthController } from "../controllers/auth.controller.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import authRateLimit from "../middleware/authRateLimit.middleware.js";
import credentialRateLimit from "../middleware/credentialRateLimit.middleware.js";
import { createCsrfProtection } from "../middleware/csrf.middleware.js";
import {
  allowOnlyBodyFields,
  loginValidators,
  registrationValidators,
} from "../middleware/auth.validation.js";
import validateRequest from "../middleware/validateRequest.middleware.js";
import trustedOrigin from "../middleware/trustedOrigin.middleware.js";
import authService from "../services/auth.service.js";

export const createAuthRouter = (service = authService) => {
  const router = Router();
  const controller = createAuthController(service);
  const authenticate = createAuthMiddleware(service);
  const requireCsrf = createCsrfProtection(service);
  const requireCsrfForLogout = createCsrfProtection(service, {
    allowMissingRefreshToken: true,
  });

  router.use(authRateLimit);

  router.post(
    "/register",
    credentialRateLimit,
    trustedOrigin,
    allowOnlyBodyFields("register"),
    registrationValidators,
    validateRequest,
    controller.register,
  );
  router.post(
    "/login",
    credentialRateLimit,
    trustedOrigin,
    allowOnlyBodyFields("login"),
    loginValidators,
    validateRequest,
    controller.login,
  );
  router.get("/csrf", trustedOrigin, controller.csrf);
  router.post("/refresh", trustedOrigin, requireCsrf, controller.refresh);
  router.post(
    "/logout",
    trustedOrigin,
    requireCsrfForLogout,
    controller.logout,
  );
  router.get("/me", authenticate, controller.me);

  return router;
};
