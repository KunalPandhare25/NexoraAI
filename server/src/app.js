import cors from "cors";
import cookieParser from "cookie-parser";
import express from "express";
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
  conversationService: conversations = conversationService,
  geminiService: gemini = geminiService,
  aiLimits,
  streamTimeouts,
} = {}) => {
  const app = express();

  app.disable("x-powered-by");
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
  app.use("/api", rateLimitMiddleware);
  app.use(express.json({ limit: "10kb" }));
  app.use(express.urlencoded({ extended: false, limit: "10kb" }));
  app.use(cookieParser());

  app.use("/api/health", healthRoutes);
  app.use("/health", healthRoutes);
  app.use("/api/auth", createAuthRouter(service));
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
