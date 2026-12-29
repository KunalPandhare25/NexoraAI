import env from "../config/env.js";

const errorMiddleware = (error, _request, response, next) => {
  if (response.headersSent) {
    return next(error);
  }

  // Parser diagnostics can contain fragments of the submitted JSON.
  if (error.type === "entity.parse.failed") {
    return response.status(400).json({ status: "error", message: "Invalid request body." });
  }

  const requestedStatus = Number(error.statusCode || error.status);
  const statusCode =
    Number.isInteger(requestedStatus) && requestedStatus >= 400 && requestedStatus <= 599
      ? requestedStatus
      : 500;
  const message =
    statusCode >= 500 && env.nodeEnv === "production"
      ? "Internal server error."
      : error.message || "Internal server error.";

  response.status(statusCode).json({
    status: "error",
    message,
    ...(env.nodeEnv !== "production" && error.stack
      ? { stack: error.stack }
      : {}),
  });
};

export default errorMiddleware;
