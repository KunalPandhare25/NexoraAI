import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { projectIcons, projectColors, projectError } from "../../../../shared/projects.mjs";
import { deleteProject, saveProject, projectPath } from "../../services/projects.js";
import { getApiErrorMessage } from "../../services/api.js";
import useConversations from "../../hooks/useConversations.js";
import useToast from "../../hooks/useToast.js";
import Button from "../common/Button.jsx";
import Modal from "../common/Modal.jsx";
import ProjectIcon from "./ProjectIcon.jsx";

export default function ProjectDialog({ project, deleting, onClose, closeSidebar }) {
  const [fields, setFields] = useState({
    name: project?.name || "", description: project?.description || "",
    icon: project?.icon || "folder", color: project?.color || "violet",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { refreshProjects, detachProject } = useConversations();
  const { projectId } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const title = deleting ? "Delete project" : project ? "Edit project" : "Create project";
  const change = (key, value) => setFields(current => ({ ...current, [key]: value }));

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (!deleting && projectError(fields)) return setError(projectError(fields));
    setBusy(true);
    setError("");
    try {
      if (deleting) {
        await deleteProject(project.id, detachProject);
        if (projectId === project.id) {
          closeSidebar?.();
          navigate("/chat", { replace: true });
        }
      } else {
        const saved = await saveProject(project?.id, fields);
        refreshProjects();
        if (!project) {
          closeSidebar();
          navigate(projectPath(saved.id));
        }
      }
      notify({ title: deleting ? "Project deleted" : project ? "Project updated" : "Project created", tone: "success" });
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, "Could not complete this action. Please try again."));
      setBusy(false);
    }
  }

  return (
    <Modal open title={title} onClose={() => { if (!busy) onClose(); }}>
      <form className="project-form" onSubmit={submit}>
        {deleting ? <>
          <strong>{project.name}</strong>
          <div>Deleting this project will remove the folder. Its conversations will remain in your chat history.</div>
          <div>Project files and indexed text will be deleted. Existing replies and source excerpts will remain.</div>
        </> : <>
          <label>Project name
            <input required maxLength={80} value={fields.name} onChange={e => change("name", e.target.value)} />
          </label>
          <label>Description (optional)
            <textarea rows={3} maxLength={500} value={fields.description} onChange={e => change("description", e.target.value)} />
          </label>
          {["icon", "color"].map(key => (
            <div role="group" aria-label={key} key={key} className="project-choices">
              <span>{key === "icon" ? "Icon" : "Color"}</span>
              {(key === "icon" ? projectIcons : projectColors).map(option => (
                <button type="button" key={option} aria-label={option} title={option}
                  aria-pressed={fields[key] === option} onClick={() => change(key, option)}>
                  {key === "icon" ? <ProjectIcon icon={option} color={fields.color} size={18} />
                    : <span className="project-swatch" data-color={option} />}
                </button>
              ))}
            </div>
          ))}
        </>}
        {error && <div className="project-error" role="alert">{error}</div>}
        <div className="modal__actions">
          <Button disabled={busy} variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={busy} type="submit" variant={deleting ? "danger" : "primary"}>
            {deleting ? "Delete project" : project ? "Save" : "Create"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
