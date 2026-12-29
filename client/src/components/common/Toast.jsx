import { CheckCircle2, X } from "lucide-react";

const Toast = ({ title, message, tone = "success", onDismiss, action }) => (
  <div className={`toast toast--${tone}`} role="status">
    <span className="toast__icon" aria-hidden="true">
      <CheckCircle2 size={18} />
    </span>
    <div className="toast__copy">
      <strong>{title}</strong>
      <span>{message}</span>
    </div>
    {action && <button type="button" className="toast-undo" onClick={() => {
      onDismiss();
      action();
    }}>Undo</button>}
    <button
      aria-label="Dismiss notification"
      className="icon-button toast__close"
      onClick={onDismiss}
      type="button"
    >
      <X aria-hidden="true" size={16} />
    </button>
  </div>
);

export default Toast;
