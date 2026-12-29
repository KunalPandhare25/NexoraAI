import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  DndContext, DragOverlay, MouseSensor, TouchSensor, KeyboardSensor,
  useDraggable, useDroppable, useSensor, useSensors, useDndContext, pointerWithin,
} from "@dnd-kit/core";
import { MessageSquareText, Pin } from "lucide-react";
import Modal from "../common/Modal.jsx";
import ProjectList from "./ProjectList.jsx";
import ProjectIcon from "./ProjectIcon.jsx";
import "./conversationDrag.css";

const instructions = {
  draggable: "Press Space to pick up a chat. Use Up and Down to choose a folder or Recent Chats. Press Space or Enter to move, Escape to cancel.",
};
function valid(chat, target) {
  return Boolean(chat && target && (chat.projectId ?? null) !== target.projectId);
}
const announcements = {
  onDragStart: ({ active }) => "Picked up " + active.data.current.title,
  onDragOver: ({ active, over }) => valid(active.data.current, over?.data.current)
    ? "Move to " + over.data.current.name : "Choose a different destination.",
  onDragCancel: () => "Move cancelled.",
  onDragEnd: ({ active, over }) => valid(active.data.current, over?.data.current)
    ? "Moving to " + over.data.current.name : "Move cancelled.",
};
const autoScroll = {
  canScroll: element => element.classList.contains("conversation-history"),
  threshold: { x: 0, y: 0.16 }, acceleration: 8,
};

export function ChatActivator({ chat, children, ...props }) {
  const disabled = chat.source !== "persistent" || chat.moving || chat.pinning;
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: chat.menuKey || chat.id, data: chat, disabled: Boolean(disabled),
    attributes: { roleDescription: "movable conversation" },
  });
  return (
    <button ref={setNodeRef} type="button" {...props} {...(!disabled && attributes)} {...listeners}
      data-movable={!disabled || undefined} data-dragging={isDragging || undefined}>
      {children}
    </button>
  );
}

export function Destination({ project, expand, children }) {
  const projectId = project?.id ?? null;
  const { active, isOver, setNodeRef } = useDroppable({
    id: projectId || "general", data: { projectId, name: project?.name || "Recent Chats" },
  });
  const allowed = valid(active?.data.current, { projectId });
  const open = useEffectEvent(() => expand?.());
  const hovering = Boolean(expand && isOver && allowed);
  useEffect(() => {
    if (!hovering) return;
    const timer = setTimeout(open, 500);
    return () => clearTimeout(timer);
  }, [hovering]);
  return (
    <div ref={setNodeRef} className="chat-destination" data-target={projectId || "general"}
      data-drop={allowed ? isOver ? "over" : "valid" : isOver ? "invalid" : undefined}>
      {children}
    </div>
  );
}

function Preview() {
  const { active, over } = useDndContext();
  const chat = active?.data.current;
  const target = over?.data.current;
  return createPortal(
    <DragOverlay dropAnimation={null} zIndex={1200}>
      {chat && <div className="chat-floating" aria-hidden="true" data-invalid={!valid(chat, target)}>
        {chat.isPinned ? <Pin size={15} /> : <MessageSquareText size={15} />}
        <span>{chat.title}</span>
        <small>{valid(chat, target) ? "Move to " + target.name : target ? "Already here" : "Choose a destination"}</small>
      </div>}
    </DragOverlay>, document.body,
  );
}

export function ConversationDrag({ children, onMove, closeMenu }) {
  const [dragging, setDragging] = useState(false);
  const keyboardTarget = useRef(null);
  const scroller = useRef(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 350, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      keyboardCodes: { start: ["Space"], end: ["Space", "Enter"], cancel: ["Escape", "Tab"] },
      scrollBehavior: "auto",
      coordinateGetter(event, { context, currentCoordinates }) {
        if (!["ArrowUp", "ArrowDown"].includes(event.code)) return;
        event.preventDefault();
        const choices = context.droppableContainers.getEnabled()
          .filter(item => valid(context.active.data.current, item.data.current) && item.node.current)
          .sort((a, b) => a.node.current.getBoundingClientRect().top - b.node.current.getBoundingClientRect().top);
        if (!choices.length) return;
        const index = choices.findIndex(item => item.id === keyboardTarget.current);
        const down = event.code === "ArrowDown";
        const next = index < 0 ? (down ? 0 : choices.length - 1)
          : (index + (down ? 1 : -1) + choices.length) % choices.length;
        const item = choices[next];
        keyboardTarget.current = item.id;
        const rect = item.node.current.getBoundingClientRect();
        return { x: currentCoordinates.x, y: rect.top + 2 };
      },
    }),
  );

  function detect(args) {
    if (!args.pointerCoordinates) return keyboardTarget.current ? [{ id: keyboardTarget.current }] : [];
    const { x, y } = args.pointerCoordinates;
    const bounds = scroller.current.getBoundingClientRect();
    if (x < bounds.left || y < bounds.top || x > bounds.right || y > bounds.bottom) return [];
    return pointerWithin(args);
  }
  return (
    <DndContext sensors={sensors} autoScroll={autoScroll} collisionDetection={detect}
      accessibility={{ announcements, screenReaderInstructions: instructions }}
      onDragStart={({ activatorEvent }) => {
        keyboardTarget.current = null;
        closeMenu();
        setDragging(true);
        if (activatorEvent.type === "touchstart") navigator.vibrate?.(12);
      }}
      onDragCancel={() => setDragging(false)}
      onDragEnd={({ active, over }) => {
        setDragging(false);
        const chat = active.data.current;
        const target = over?.data.current;
        if (valid(chat, target)) onMove(chat, target);
      }}>
      <section ref={scroller} aria-label="Conversation history"
        className={dragging ? "conversation-history is-dragging" : "conversation-history"}>
        {children}
      </section>
      <Preview />
    </DndContext>
  );
}

export function MoveDialog({ chat, onClose, onMove }) {
  function option(project) {
    const target = { name: project?.name || "Recent Chats", projectId: project?.id ?? null };
    return <button type="button" key={target.projectId || "general"} disabled={!valid(chat, target)}
      onClick={() => { onClose(); onMove(chat, target); }}>
      {project ? <ProjectIcon {...project} /> : <MessageSquareText size={16} />}
      {target.name}{!valid(chat, target) && " (current)"}
    </button>;
  }
  return (
    <Modal open title="Move to Project" description={chat.title} onClose={onClose}>
      <div className="move-destinations">
        {option(null)}
        <ProjectList folders render={option} />
      </div>
    </Modal>
  );
}
