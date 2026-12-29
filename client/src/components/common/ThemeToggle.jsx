import { Moon, Sun } from "lucide-react";
import useTheme from "../../hooks/useTheme.js";

const ThemeToggle = ({ className = "", showLabel = false }) => {
  const { theme, toggleTheme } = useTheme();
  const nextTheme = theme === "light" ? "dark" : "light";

  return (
    <button
      aria-label={`Switch to ${nextTheme} theme`}
      className={`theme-toggle ${className}`}
      onClick={toggleTheme}
      title={`Switch to ${nextTheme} theme`}
      type="button"
    >
      {theme === "light" ? (
        <Moon aria-hidden="true" size={18} />
      ) : (
        <Sun aria-hidden="true" size={18} />
      )}
      {showLabel && "Switch to " + nextTheme + " theme"}
    </button>
  );
};

export default ThemeToggle;
