import { useEffect, useState } from "react";
import { Search, Brain, Plus, MessageSquareText, Pin, SlidersHorizontal, Files, Folder, Pencil, Trash2, ListFilter } from "lucide-react";
import ActionMenu from "../components/chat/ActionMenu.jsx";
import ProjectDialog from "../components/projects/ProjectDialog.jsx";
import MemoryDialog from "../components/projects/MemoryDialog.jsx";
import ProjectFiles from "../components/projects/ProjectFiles.jsx";
import InstructionsDialog from "../components/projects/InstructionsDialog.jsx";
import { useNavigate, useParams } from "react-router-dom";
import AppShell from "../components/layout/AppShell.jsx";
import Button from "../components/common/Button.jsx";
import ProjectList from "../components/projects/ProjectList.jsx";
import useConversations from "../hooks/useConversations.js";
import useAuth from "../hooks/useAuth.js";
import api, { getApiErrorMessage } from "../services/api.js";
import { projectPath } from "../services/projects.js";

function Workspace({ id, openProjectSearch, renderArchived, startConversation, creatingConversation }) {
  const path = projectPath(id);
  const { selectConversation, projectRevision, placements, projectActivity } = useConversations();
  const [project, setProject] = useState(null);
  const [dialog, setDialog] = useState(null);
  const close = () => setDialog(null);
  const activeInstructions = project?.instructionsEnabled !== false && project?.customInstructions?.trim();
  const activity = projectActivity[id];
  const count = [...placements.values()].reduce((total, move) =>
    total + Number(move.to === id) - Number(move.from === id), project?.conversationCount ?? 0);
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [archived, setArchived] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.get(path, { signal }).then(({ data }) => {
      if (!signal.aborted) { setProject(data.data.project); setError(""); }
    }).catch(err => {
      if (!signal.aborted) setError(getApiErrorMessage(err, "Could not load project."));
    });
    return () => controller.abort();
  }, [path, projectRevision, retry, activity]);

  return (
    <main className="app-content">
      <div className="project-workspace">
        {error && <div role="alert" className="project-error">{error}
          <button type="button" onClick={() => setRetry(n => n + 1)}>Refresh</button>
        </div>}
        {!project && !error && <p role="status">Loading project…</p>}
        {project && <>
          <header>
            <div className="project-identity">
              <h1><Folder aria-hidden="true" size={22} />{project.name}</h1>
              {project.description && <p>{project.description}</p>}
            </div>
            <div className="project-tools">
              <button type="button" className="project-search-trigger" aria-label="Search project"
                title="Search project chats, files and bookmarks" aria-haspopup="dialog" onClick={openProjectSearch}>
                <Search size={16} aria-hidden="true" /> Search
              </button>
              <ActionMenu label="Manage project" closeOnSelect>
                <button type="button" onClick={() => setDialog("instructions")} aria-haspopup="dialog">
                  <SlidersHorizontal aria-hidden="true" size={16} /> Instructions
                  {activeInstructions && <span role="img" aria-label="Enabled" className="instructions-active" />}
                </button>
                <button type="button" onClick={() => setDialog("files")} aria-haspopup="dialog">
                  <Files aria-hidden="true" size={16} /> Project files
                </button>
                <button type="button" aria-haspopup="dialog" onClick={() => setDialog("memory")}>
                  <Brain size={16} aria-hidden="true" /> Project memory
                  {project.memoryEnabled && <span role="img" aria-label="Enabled" className="instructions-active" />}
                </button>
                <button type="button" aria-haspopup="dialog" onClick={() => setDialog("edit")}>
                  <Pencil size={16} aria-hidden="true" /> Edit project
                </button>
                <button type="button" className="project-remove" aria-haspopup="dialog" onClick={() => setDialog("delete")}>
                  <Trash2 size={16} aria-hidden="true" /> Delete project
                </button>
              </ActionMenu>
              <Button size="small" loading={creatingConversation} onClick={() => startConversation(id)}>
                <Plus size={16} aria-hidden="true" /> New chat
              </Button>
            </div>
          </header>
          {["edit", "delete"].includes(dialog) && <ProjectDialog project={project} deleting={dialog === "delete"}
            onClose={close} />}
          {dialog === "memory" && <MemoryDialog project={project} onClose={close}
            onSaved={memoryEnabled => setProject(current => ({ ...current, memoryEnabled }))} />}
          {dialog === "files" && <ProjectFiles project={project} onClose={close} />}
          {dialog === "instructions" && <InstructionsDialog project={project}
            onSaved={settings => setProject(current => ({ ...current, ...settings }))}
            onClose={close} />}
          <div className="project-summary">
            <div role="group" aria-label="Conversation status">
              <button type="button" aria-pressed={!archived} onClick={() => setArchived(false)}>Active</button>
              <button type="button" aria-pressed={archived} onClick={() => setArchived(true)}>Archived</button>
            </div>
            <span>{count} total {count === 1 ? "chat" : "chats"} including archived</span>
            <label className="project-filter">
              <ListFilter size={15} aria-hidden="true" />
              <input type="search" aria-label="Search project conversations" placeholder="Filter chat titles"
                maxLength={100} value={search} onChange={event => setSearch(event.target.value)} />
            </label>
          </div>
          <section aria-label={archived ? "Archived project conversations" : "Active project conversations"}>
            <ProjectList key={JSON.stringify([search, projectRevision, retry, archived])} archived={archived}
              projectId={id} search={search} delay={search ? 250 : 0}
              empty={<p>{search ? "No matching chats." : archived ? "No archived chats." : "Start a new chat to begin this project."}</p>}
              render={archived ? renderArchived : chat => (
                <button className="project-chat" key={chat.id} type="button"
                  onClick={() => { selectConversation(chat.id); navigate("/chat"); }}>
                  {chat.isPinned ? <Pin size={16} aria-label="Pinned" /> : <MessageSquareText size={16} />}
                  <span>{chat.title}</span>
                  <time dateTime={chat.updatedAt}>{new Date(chat.updatedAt || chat.createdAt).toLocaleDateString()}</time>
                </button>
              )} />
          </section>
        </>}
      </div>
    </main>
  );
}

export default function ProjectPage() {
  const { projectId } = useParams();
  const { user } = useAuth();
  return <AppShell>{actions => <Workspace key={user.id + projectId} id={projectId} {...actions} />}</AppShell>;
}
