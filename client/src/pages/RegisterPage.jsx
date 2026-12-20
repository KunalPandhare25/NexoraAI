import { ArrowRight } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useMemo, useState } from "react";
import Button from "../components/common/Button.jsx";
import ErrorMessage from "../components/common/ErrorMessage.jsx";
import Input from "../components/common/Input.jsx";
import PasswordInput from "../components/common/PasswordInput.jsx";
import useAuth from "../hooks/useAuth.js";
import {
  getPasswordStrength,
  getPasswordUtf8Bytes,
  isValidEmail,
} from "../utils/validation.js";

const strengthNames = ["Just getting started", "A little stronger", "Taking shape", "Looking good", "Strong foundation"];

const RegisterPage = () => {
  const { register, getErrorMessage } = useAuth();
  const navigate = useNavigate();
  const [values, setValues] = useState({
    fullName: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [errors, setErrors] = useState({});
  const [requestError, setRequestError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const strength = useMemo(
    () => getPasswordStrength(values.password),
    [values.password],
  );

  const updateValue = (event) => {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
    setErrors((current) => ({ ...current, [event.target.name]: "" }));
    setRequestError("");
  };

  const submit = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    if (values.fullName.trim().length < 2 || values.fullName.trim().length > 100) {
      nextErrors.fullName = "Use a name between 2 and 100 characters.";
    }
    if (!isValidEmail(values.email)) nextErrors.email = "Enter a valid email address.";
    if (values.password.length < 8) {
      nextErrors.password = "Use at least 8 characters.";
    } else if (getPasswordUtf8Bytes(values.password) > 72) {
      nextErrors.password = "Password is too long. Use a shorter password.";
    }
    if (values.confirmPassword !== values.password) {
      nextErrors.confirmPassword = "Passwords do not match.";
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSubmitting(true);
    setRequestError("");
    try {
      await register({
        fullName: values.fullName.trim(),
        email: values.email.trim(),
        password: values.password,
      });
      navigate("/chat", { replace: true });
    } catch (error) {
      setRequestError(getErrorMessage(error, "Unable to create your account."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="auth-heading">
        <h1>Create your account</h1>
        <p>Start your Nexora workspace.</p>
      </div>

      <form className="auth-form auth-form--register" onSubmit={submit} noValidate>
        <ErrorMessage>{requestError}</ErrorMessage>
        <Input
          autoComplete="name"
          error={errors.fullName}
          label="Full name"
          name="fullName"
          onChange={updateValue}
          placeholder="How should we address you?"
          value={values.fullName}
          required
        />
        <Input
          autoComplete="email"
          error={errors.email}
          label="Email address"
          name="email"
          onChange={updateValue}
          placeholder="you@example.com"
          type="email"
          value={values.email}
          required
        />
        <div className="register-password">
          <PasswordInput
            autoComplete="new-password"
            error={errors.password}
            hint="Use at least 8 characters."
            label="Create password"
            name="password"
            onChange={updateValue}
            placeholder="Create a secure password"
            value={values.password}
            required
          />
          <div
            aria-label={`Password strength: ${strengthNames[strength]}`}
            className="password-strength"
          >
            <div className="password-strength__bars">
              {[1, 2, 3, 4].map((segment) => (
                <span
                  className={segment <= strength ? `is-active strength-${strength}` : ""}
                  key={segment}
                />
              ))}
            </div>
            <span>{values.password ? strengthNames[strength] : "Strength"}</span>
          </div>
        </div>
        <PasswordInput
          autoComplete="new-password"
          error={errors.confirmPassword}
          label="Confirm password"
          name="confirmPassword"
          onChange={updateValue}
          placeholder="Enter your password again"
          value={values.confirmPassword}
          required
        />

        <Button className="auth-submit" loading={submitting} type="submit">
          Create account
          {!submitting ? <ArrowRight aria-hidden="true" size={17} /> : null}
        </Button>

      </form>

      <p className="auth-switch">
        Already have an account? <Link to="/login">Sign in</Link>
      </p>
    </>
  );
};

export default RegisterPage;
