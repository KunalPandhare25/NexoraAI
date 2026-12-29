import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";

export default function ActionMenu({ label, children, closeOnSelect = false, deferContent = false }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const options = useRef(null);
  const id = useId();

  useLayoutEffect(() => {
    if (!open) return;
    const menu = options.current;
    const viewport = root.current.closest(".chat-conversation");
    const position = () => {
      const button = trigger.current.getBoundingClientRect();
      const bounds = viewport?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight, left: 0, right: innerWidth };
      const below = bounds.bottom - button.bottom - 8;
      const above = button.top - bounds.top - 8;
      const flip = below < menu.scrollHeight + 2 && above > below;
      menu.dataset.above = String(flip);
      menu.style.maxHeight = Math.max(0, flip ? above : below) + "px";
      const left = Math.max(bounds.left + 8, Math.min(button.left, bounds.right - menu.offsetWidth - 8));
      menu.style.left = left - root.current.getBoundingClientRect().left + "px";
    };
    position();
    window.addEventListener("resize", position);
    viewport?.addEventListener("scroll", position, { passive: true });
    return () => {
      window.removeEventListener("resize", position);
      viewport?.removeEventListener("scroll", position);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const dismiss = event => {
      if (!root.current.contains(event.target) && !event.target.closest('[role="dialog"], dialog')) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current.focus();
  }

  return (
    <div className="action-disclosure" ref={root} onKeyDown={event => {
      if (!open || !root.current.contains(event.target)) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const items = Array.from(options.current.querySelectorAll("button:enabled"));
        const index = items.indexOf(event.target);
        const next = event.key === "ArrowDown" ? index + 1 : (index <= 0 ? items.length : index) - 1;
        items[next % items.length]?.focus();
      }
    }}>
      <button type="button" aria-label={label} title={label} ref={trigger}
        aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <MoreHorizontal size={18} aria-hidden="true" />
      </button>
      <div className="action-options" id={id} hidden={!open} ref={options}
        onClick={event => {
          if (closeOnSelect && event.target.closest("button")) close();
        }}>
        {(!deferContent || open) && children}
      </div>
    </div>
  );
}
