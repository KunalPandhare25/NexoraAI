import { monitorSecurity } from "./services/security.js";
import { requests } from "./services/monitoring/measurements.js";
import { adminRouter } from "./routes/admin.routes.js";
import { insightRouter } from "./routes/insight.routes.js";
import cors from "cors";
import cookieParser from "cookie-parser";
import express from "express";
import { configureIngress } from "./middleware/ingress.js";
import { createShareRouter } from "./routes/share.routes.js";
import { createProjectRouter } from "./routes/project.routes.js";
import { createBookmarkRouter } from "./routes/bookmark.routes.js";
import helmet from "helmet";
import morgan from "morgan";
import env from "./config/env.js";
import authService from "./services/auth.service.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createConversationRouter } from "./routes/conversation.routes.js";
import { createAiRouter } from "./routes/ai.routes.js";
import errorMiddleware from "./middleware/error.middleware.js";
import notFoundMiddleware from "./middleware/notFound.middleware.js";
import rateLimitMiddleware from "./middleware/rateLimit.middleware.js";
import healthRoutes from "./routes/health.routes.js";
import conversationService from "./services/conversation.service.js";
import geminiService from "./services/gemini.service.js";

export const createApp = ({
  service = authService,
  adminModels,
  insightService,
  bookmarkService,
  shareService,
  projectService,
  projectFiles,
  conversationService: conversations = conversationService,
  geminiService: gemini = geminiService,
  aiLimits,
  securityWrite,
  streamTimeouts,
} = {}) => {
  const app = express();

  app.disable("x-powered-by");
  configureIngress(app, env, process.env.TRUSTED_PROXY_IPV4);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || origin === env.clientUrl) {
          return callback(null, true);
        }

        return callback(null, false);
      },
      credentials: true,
    }),
  );
  app.use(morgan(":method :status :response-time ms"));
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  app.use("/api/shares", (_req, res, next) => {
    res.set({ "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Referrer-Policy": "no-referrer" });
    next();
  });
  app.use("/api", requests.middleware, monitorSecurity(securityWrite), rateLimitMiddleware);
  app.use("/api/shares", createShareRouter(service, shareService));
  // Allow 4,000 JSON-escaped Unicode code units on this route only.
  app.patch("/api/projects/:id/instructions", express.json({ limit: "26kb" }));
  app.use(express.json({ limit: "10kb" }));
  app.use(express.urlencoded({ extended: false, limit: "10kb" }));
  app.use(cookieParser());
  app.use("/api/admin", adminRouter(service, adminModels));

  app.use("/api/health", healthRoutes);
  app.use("/health", healthRoutes);
  app.use("/api/auth", createAuthRouter(service));
  app.use("/api/projects", createProjectRouter(service, projectService, projectFiles));
  app.use("/api/conversations/:id/insights", insightRouter(service, insightService, aiLimits));
  app.use("/api/bookmarks", createBookmarkRouter(service, bookmarkService));
  app.use(
    "/api/conversations",
    createConversationRouter({
      service: conversations,
      authenticationService: service,
    }),
  );
  app.use(
    "/api/ai",
    createAiRouter({
      service: gemini,
      authenticationService: service,
      ...(aiLimits ? { limits: aiLimits } : {}),
      ...(streamTimeouts ? { streamTimeouts } : {}),
    }),
  );

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
};

export default createApp();
