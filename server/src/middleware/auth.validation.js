import { body } from "express-validator";

const allowedFields = {
  register: new Set(["fullName", "email", "password"]),
  login: new Set(["email", "password"]),
};

export const allowOnlyBodyFields = (fieldSet) => (request, response, next) => {
  const bodyValue = request.body;

  if (
    !bodyValue ||
    typeof bodyValue !== "object" ||
    Array.isArray(bodyValue) ||
    Object.keys(bodyValue).some((field) => !allowedFields[fieldSet].has(field))
  ) {
    if (bodyValue && ["role", "isActive", "sessionVersion", "passwordHash"].some(key => Object.hasOwn(bodyValue, key)))
      request.security?.("protected_fields");
    return response.status(400).json({
      status: "error",
      message: "Request contains unsupported fields.",
    });
  }

  next();
};

const emailValidator = body("email")
  .isString()
  .withMessage("Enter a valid email address.")
  .bail()
  .trim()
  .isEmail()
  .withMessage("Enter a valid email address.")
  .bail()
  .isLength({ max: 254 })
  .withMessage("Email address is too long.")
  .bail()
  .customSanitizer((email) => email.toLowerCase());

const passwordValidator = body("password")
  .isString()
  .withMessage("Password must be a string.")
  .bail()
  .isLength({ min: 8 })
  .withMessage("Password must be at least 8 characters.")
  .bail()
  .custom((password) => Buffer.byteLength(password, "utf8") <= 72)
  .withMessage("Password must not exceed 72 UTF-8 bytes.");

export const registrationValidators = [
  body("fullName")
    .isString()
    .withMessage("Full name must be a string.")
    .bail()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage("Full name must be between 2 and 100 characters."),
  emailValidator,
  passwordValidator,
];

export const loginValidators = [emailValidator, passwordValidator];
