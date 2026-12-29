import { createContext, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { defaults, readAppearance } from "../services/appearance.js";

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [appearance, setAppearance] = useState(readAppearance);
  const scheme = useMemo(() => window.matchMedia("(prefers-color-scheme: dark)"), []);
  const [dark, setDark] = useState(scheme.matches);
  const theme = appearance.theme === "system" ? (dark ? "dark" : "light") : appearance.theme;

  useEffect(() => {
    const sync = event => setDark(event.matches);
    scheme.addEventListener("change", sync);
    return () => scheme.removeEventListener("change", sync);
  }, [scheme]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.setProperty("--interface-scale", appearance.scale + "%");
    root.style.setProperty("--type-chat", appearance.text / 16 + "rem");
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      "content", getComputedStyle(root).getPropertyValue("--canvas").trim(),
    );
    try {
      for (const [key, value] of Object.entries(appearance)) {
        localStorage.setItem("nexora-" + key, String(value));
      }
    } catch {
      // Keep the session preference when storage is disabled.
    }
  }, [appearance, theme]);

  const value = useMemo(() => {
    const updateAppearance = patch => setAppearance(current => ({ ...current, ...patch }));
    return {
      theme, appearance, updateAppearance,
      resetAppearance: () => setAppearance(defaults),
      toggleTheme: () => updateAppearance({ theme: theme === "light" ? "dark" : "light" }),
    };
  }, [theme, appearance]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export default ThemeContext;
