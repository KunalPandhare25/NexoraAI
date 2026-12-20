import app from "./app.js";
import {
  connectDB,
  disconnectDB,
  describeMongoError,
} from "./config/db.js";
import env from "./config/env.js";

const startServer = async () => {
  try {
    await connectDB();
  } catch (error) {
    if (env.nodeEnv === "development") {
      console.error(`MongoDB connection failed: ${describeMongoError(error)}`);
    } else {
      console.error("MongoDB connection failed.");
    }
    process.exitCode = 1;
    return;
  }

  const server = app.listen(env.port, () => {
    console.log(`Nexora AI API listening on port ${env.port}`);
  });

  let isShuttingDown = false;

  const shutdown = async (signal) => {
    if (isShuttingDown) {
      return;
    }

    isShuttingDown = true;
    console.log(`${signal} received. Shutting down gracefully.`);

    try {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
    } catch {
      console.error("HTTP server shutdown failed.");
      process.exitCode = 1;
    }

    try {
      await disconnectDB();
    } catch {
      console.error("MongoDB shutdown failed.");
      process.exitCode = 1;
    }
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
};

startServer().catch(() => {
  console.error("Server startup failed.");
  process.exitCode = 1;
});
