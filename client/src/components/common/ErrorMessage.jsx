import { AlertCircle } from "lucide-react";

const ErrorMessage = ({ children, className = "" }) => {
  if (!children) return null;

  return (
    <div className={`error-message ${className}`} role="alert">
      <AlertCircle aria-hidden="true" size={17} />
      <span>{children}</span>
    </div>
  );
};

export default ErrorMessage;
