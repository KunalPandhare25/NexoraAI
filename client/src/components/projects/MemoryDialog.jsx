import { useState } from "react";
import useConversations from "../../hooks/useConversations.js";
import api from "../../services/api.js";
import { projectPath } from "../../services/projects.js";
import Button from "../common/Button.jsx";
import Modal from "../common/Modal.jsx";
import ProjectList from "./ProjectList.jsx";

export default function MemoryDialog({ project, onClose, onSaved }) {
  const { mergeProjectChats, conversations } = useConversations();
  const [enabled, setEnabled] = useState(Boolean(project.memoryEnabled));
  const [changes, setChanges] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function toggle(chat) {
    const next = { ...changes };
    if (chat.id in next) delete next[chat.id];
    else next[chat.id] = !chat.excludedFromProjectMemory;
    setChanges(next);
  }

  async function save() {
    setSaving(true);
    try {
      await api.patch(projectPath(project.id) + "/memory", {
        ...(enabled !== Boolean(project.memoryEnabled) && { memoryEnabled: enabled }),
        changes: Object.entries(changes).map(([id, excluded]) => ({ id, excluded })),
      });
      mergeProjectChats(conversations.filter(chat => chat.id in changes)
        .map(chat => ({ id: chat.id, excludedFromProjectMemory: changes[chat.id] })));
      onSaved(enabled);
      onClose();
    } catch {
      setError("Could not save memory settings. Refresh the project and try again.");
      setSaving(false);
    }
  }

  const count = Object.keys(changes).length;
  return <Modal open title="Project memory" onClose={() => !saving && onClose()}>
    <div className="project-form instructions-form">
      <label className="instructions-toggle">
        <input type="checkbox" role="switch" checked={enabled} disabled={saving}
          onChange={event => setEnabled(event.target.checked)} />
        Enable project memory
      </label>
      <small>Use up to five relevant passages from other chats in {project.name} per reply. Turning memory off keeps your conversations and past replies.</small>
      <strong className="memory-heading">Included conversations</strong>
      <small>Uncheck a chat to exclude it. Archived chats, edits and chats with multiple answer versions are skipped.</small>
      <div className="memory-list">
        <ProjectList projectId={project.id} empty={<small>No active chats yet.</small>}
          render={chat => <label className="instructions-toggle" key={chat.id}>
            <input type="checkbox" checked={!(changes[chat.id] ?? chat.excludedFromProjectMemory)}
              disabled={saving || (count >= 100 && !(chat.id in changes))}
              onChange={() => toggle(chat)} />
            <span>{chat.title}</span>
          </label>} />
      </div>
      {count >= 100 && <small>Save these changes before editing more chats.</small>}
      {error && <div role="alert" className="project-error">{error}</div>}
      <div className="modal__actions">
        <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button loading={saving} disabled={!count && enabled === Boolean(project.memoryEnabled)} onClick={save}>Save</Button>
      </div>
    </div>
  </Modal>;
}
