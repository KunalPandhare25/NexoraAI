import { ArrowRight } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useState } from "react";
import Button from "../components/common/Button.jsx";
import ErrorMessage from "../components/common/ErrorMessage.jsx";
import Input from "../components/common/Input.jsx";
import PasswordInput from "../components/common/PasswordInput.jsx";
import useAuth from "../hooks/useAuth.js";
import { isValidEmail } from "../utils/validation.js";

const LoginPage = () => {
  const { login, getErrorMessage } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [values, setValues] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [requestError, setRequestError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const updateValue = (event) => {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
    setErrors((current) => ({ ...current, [event.target.name]: "" }));
    setRequestError("");
  };

  const submit = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    if (!isValidEmail(values.email)) nextErrors.email = "Enter a valid email address.";
    if (values.password.length < 8) nextErrors.password = "Enter your password.";

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSubmitting(true);
    setRequestError("");
    try {
      await login({ email: values.email.trim(), password: values.password });
      navigate(location.state?.from?.pathname || "/chat", { replace: true });
    } catch (error) {
      setRequestError(getErrorMessage(error, "Unable to sign in. Please try again."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="auth-heading">
        <h1>Welcome back</h1>
        <p>Sign in to your Nexora account.</p>
      </div>

      <form className="auth-form" onSubmit={submit} noValidate>
        <ErrorMessage>{requestError}</ErrorMessage>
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
        <PasswordInput
          autoComplete="current-password"
          error={errors.password}
          label="Password"
          name="password"
          onChange={updateValue}
          placeholder="Enter your password"
          value={values.password}
          required
        />

        <Button className="auth-submit" loading={submitting} type="submit">
          Sign in
          {!submitting ? <ArrowRight aria-hidden="true" size={17} /> : null}
        </Button>
      </form>

      <p className="auth-switch">
        New to Nexora? <Link to="/register">Create an account</Link>
      </p>
    </>
  );
};

export default LoginPage;
