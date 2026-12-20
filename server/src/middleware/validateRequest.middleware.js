import { validationResult } from "express-validator";

const validateRequest = (request, response, next) => {
  const errors = validationResult(request);

  if (!errors.isEmpty()) {
    return response.status(400).json({
      status: "error",
      message: "Request validation failed.",
      errors: errors
        .array()
        .map(({ path, msg }) => ({ field: path, message: msg })),
    });
  }

  next();
};

export default validateRequest;
