const LoadingSpinner = ({ size = "default", label = "Loading" }) => (
  <span
    aria-label={label}
    className={`loading-spinner loading-spinner--${size}`}
    role="status"
  />
);

export default LoadingSpinner;
