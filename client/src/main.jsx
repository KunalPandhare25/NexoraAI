import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./styles/tokens.css";
import "./styles/global.css";
import "./styles/auth.css";
import "./styles/dashboard.css";
import "./styles/workspace.css";

// Scroll events do not bubble. Capture also covers textareas in portalled dialogs.
const scrollTimers = new WeakMap();
document.addEventListener("scroll", ({ target }) => {
  if (!target.matches?.("textarea, .conversation-history, .chat-conversation")) return;
  target.dataset.scrolling = "";
  clearTimeout(scrollTimers.get(target));
  scrollTimers.set(target, setTimeout(() => {
    delete target.dataset.scrolling;
    scrollTimers.delete(target);
  }, 600));
}, { capture: true, passive: true });

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
