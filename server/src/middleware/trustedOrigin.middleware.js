import env from "../config/env.js";

const trustedOrigin = (request, _response, next) => {
  const origin = request.get("origin");

  if (origin && origin !== env.clientUrl) {
    const error = new Error("Request origin is not allowed.");
    error.statusCode = 403;
    return next(error);
  }

  next();
};

export default trustedOrigin;
