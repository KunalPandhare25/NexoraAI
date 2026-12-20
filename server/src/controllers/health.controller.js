import env from "../config/env.js";
import { connection } from "../config/db.js";

const healthController = (_request, response) => {
  const databaseStates = [
    "disconnected",
    "connected",
    "connecting",
    "disconnecting",
  ];
  const database = databaseStates[connection.readyState] || "unknown";
  const available = connection.readyState === 1;

  response.status(available ? 200 : 503).json({
    application: "Nexora AI",
    status: available ? "ok" : "unavailable",
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    database,
  });
};

export default healthController;
