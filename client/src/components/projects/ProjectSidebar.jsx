import { useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Folder, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";
import useConversations from "../../hooks/useConversations.js";
import useAuth from "../../hooks/useAuth.js";
import { projectPath } from "../../services/projects.js";
import Modal from "../common/Modal.jsx";
import Button from "../common/Button.jsx";
import ProjectDialog from "./ProjectDialog.jsx";
import ProjectList from "./ProjectList.jsx";
import { Destination } from "./ConversationDrag.jsx";
import "./projects.css";

export default function ProjectSidebar({ closeSidebar, startConversation, creating, renderConversation,
  menu, setMenu, pinned }) {
  const { projectRevision, activeConversation } = useConversations();
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(() => new Set(activeConversation?.projectId ? [activeConversation.projectId] : []));
  const [dialog, setDialog] = useState(null);
  const show = options => { setMenu(null); setDialog(options); };
  const close = () => setDialog(null);

  function folder(project) {
    const { id, name } = project;
    const key = "project-" + id;
    const open = expanded.has(id);
    const path = projectPath(id);
    return (
      <Destination key={id} project={project}
        expand={open ? null : () => setExpanded(current => new Set(current).add(id))}>
        <div className="project-row">
          <button type="button" aria-label={`${open ? "Collapse" : "Expand"} ${name}`}
            title={open ? "Collapse" : "Expand"} aria-expanded={open}
            onClick={() => {
              setMenu(null);
              const next = new Set(expanded);
              if (open) next.delete(id);
              else next.add(id);
              setExpanded(next);
            }}>
            <ChevronRight size={12} aria-hidden="true" />
          </button>
          <NavLink draggable={false} to={path} title={name} onClick={() => { setMenu(null); closeSidebar(); }}>
            <Folder size={16} aria-hidden="true" /><span>{name}</span>
          </NavLink>
          <button type="button" aria-label={`Project actions for ${name}`} title="Project actions" className="project-actions"
            aria-expanded={menu === key} onClick={() => setMenu(menu === key ? null : key)}>
            <MoreHorizontal size={16} aria-hidden="true" />
          </button>
          {menu === key && (
            <div className="conversation-action-menu">
              <button type="button" disabled={creating} onClick={() => { setMenu(null); startConversation(id); }}>
                <Plus size={14} /> New conversation
              </button>
              <button type="button" onClick={() => show({ project })}><Pencil size={14} /> Edit project</button>
              <button type="button" className="conversation-action-menu__danger" onClick={() => show({ project, deleting: true })}>
                <Trash2 size={14} /> Delete project
              </button>
            </div>
          )}
        </div>
        {open && (
          <div className="project-nested">
            <ProjectList projectId={id} empty={<small>No active chats</small>}
              render={chat => pinned.some(pin => pin.id === chat.id) ? null
                : renderConversation({ ...chat, menuKey: "nested-" + chat.id })} />
          </div>
        )}
      </Destination>
    );
  }

  return (
    <section aria-label="Projects" className="project-sidebar">
      <div className="project-heading">
        <span className="sidebar-section-label">Projects</span>
        <button type="button" aria-label="Create project" title="Create project" onClick={() => show({})}>
          <Plus size={15} aria-hidden="true" />
        </button>
      </div>
      {isAuthenticated && <ProjectList key={projectRevision} folders render={folder} />}
      {dialog && createPortal(isAuthenticated
        ? <ProjectDialog {...dialog} onClose={close} closeSidebar={closeSidebar} />
        : <Modal open title="Sign in to create projects" description="Projects are saved to your Nexora AI account." onClose={close}>
            <div className="modal__actions">
              <Button variant="secondary" onClick={close}>Cancel</Button>
              <Button onClick={() => navigate("/login")}>Sign in</Button>
            </div>
          </Modal>, document.body)}
    </section>
  );
}
