import { useEffect, useState } from "react";
import { instructionLimit } from "../../../../shared/projects.mjs";
import useToast from "../../hooks/useToast.js";
import api from "../../services/api.js";
import { projectPath } from "../../services/projects.js";
import Modal from "../common/Modal.jsx";
import Button from "../common/Button.jsx";

const placeholder = "Describe the tone, format or conventions to use in this project.";

export default function InstructionsDialog({ project, onSaved, onClose }) {
  const { notify } = useToast();
  const [initial] = useState(() => ({
    text: project.customInstructions ?? "",
    enabled: project.instructionsEnabled ?? true,
  }));
  const [text, setText] = useState(initial.text);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = text !== initial.text || enabled !== initial.enabled;

  useEffect(() => {
    if (!dirty) return;
    const warn = event => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function close() {
    if (!saving && (!dirty || window.confirm("Discard unsaved changes to project instructions?"))) onClose();
  }

  async function save(event) {
    event.preventDefault();
    if (saving || !dirty || text.length > instructionLimit) return;
    setSaving(true);
    setError("");
    try {
      const { data } = await api.patch(projectPath(project.id) + "/instructions", {
        customInstructions: text, instructionsEnabled: enabled,
      });
      onSaved(data.data);
      notify({ title: "Project instructions saved" });
      onClose();
    } catch {
      setSaving(false);
      setError("Your changes haven’t been saved. Please try again.");
      notify({ title: "Could not save project instructions", tone: "error" });
    }
  }

  return (
    <Modal open title="Project instructions" onClose={close}>
      <form className="project-form instructions-form" onSubmit={save} aria-busy={saving}>
        <strong>{project.name}</strong>
        <label className="instructions-toggle">
          <input type="checkbox" role="switch" checked={enabled} disabled={saving}
            onChange={event => setEnabled(event.target.checked)} />
          Enable project instructions
        </label>
        <label>Custom instructions
          <textarea value={text} disabled={saving} rows={7} maxLength={instructionLimit}
            aria-describedby="instructions-count instructions-help" placeholder={placeholder}
            onChange={event => setText(event.target.value)} />
        </label>
        <div className="instructions-meta">
          <button type="button" disabled={!text || saving} onClick={() => setText("")}>Clear instructions</button>
          <span id="instructions-count">{text.length} / {instructionLimit}</span>
        </div>
        <small id="instructions-help">Applies to future replies. Turning instructions off keeps your text. Leave out secrets.</small>
        {error && <div role="alert" className="project-error">{error}</div>}
        <div className="modal__actions">
          <Button variant="secondary" disabled={saving} onClick={close}>Cancel</Button>
          <Button type="submit" loading={saving} disabled={!dirty}>{saving ? "Saving…" : "Save"}</Button>
        </div>
      </form>
    </Modal>
  );
}
