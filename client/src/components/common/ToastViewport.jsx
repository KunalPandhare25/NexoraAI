import useToast from "../../hooks/useToast.js";
import Toast from "./Toast.jsx";

const ToastViewport = () => {
  const { toasts, dismiss } = useToast();

  return (
    <div
      aria-label="Notifications"
      aria-live="polite"
      className="toast-viewport"
      aria-relevant="additions"
    >
      {toasts.map((toast) => (
        <Toast {...toast} key={toast.id} onDismiss={() => dismiss(toast.id)} />
      ))}
    </div>
  );
};

export default ToastViewport;
