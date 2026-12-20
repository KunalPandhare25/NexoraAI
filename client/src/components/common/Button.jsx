import { forwardRef } from "react";
import LoadingSpinner from "./LoadingSpinner.jsx";

const Button = forwardRef(function Button(
  {
    as: Component = "button",
    children,
    variant = "primary",
    size = "default",
    loading = false,
    disabled = false,
    className = "",
    type = "button",
    ...props
  },
  ref,
) {
  const classes = ["button", `button--${variant}`, `button--${size}`, className]
    .filter(Boolean)
    .join(" ");
  const elementProps =
    Component === "button"
      ? { disabled: disabled || loading, type }
      : {};

  return (
    <Component
      {...props}
      className={classes}
      ref={ref}
      {...elementProps}
    >
      {loading ? <LoadingSpinner size="small" /> : null}
      <span>{children}</span>
    </Component>
  );
});

export default Button;
