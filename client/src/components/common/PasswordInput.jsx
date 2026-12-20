import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import Input from "./Input.jsx";

const PasswordInput = ({ label = "Password", ...props }) => {
  const [visible, setVisible] = useState(false);

  return (
    <div className="password-field">
      <Input
        {...props}
        autoComplete={props.autoComplete || "current-password"}
        label={label}
        type={visible ? "text" : "password"}
      />
      <button
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        className="password-field__toggle"
        onClick={() => setVisible((current) => !current)}
        type="button"
      >
        {visible ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
      </button>
    </div>
  );
};

export default PasswordInput;
