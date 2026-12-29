import { useEffect, useRef, useState } from "react";
import Modal from "../common/Modal.jsx";
import Button from "../common/Button.jsx";
import useToast from "../../hooks/useToast.js";
import conversationApi from "../../services/conversationApi.js";
import { exportSnapshot, ExportError, fileStem } from "../../services/exportChat.js";
import "./exportDialog.css";

const formats = [
  ["pdf", "PDF", "application/pdf"], ["md", "Markdown", "text/markdown"],
  ["txt", "Plain text", "text/plain"], ["json", "JSON", "application/json"],
];

async function chooseDestination(suggestedName, format) {
  if (!window.isSecureContext || window.self !== window.top ||
      typeof window.showSaveFilePicker !== "function") return null;
  const [, description, mime] = formats.find(([id]) => id === format);
  try {
    return await window.showSaveFilePicker({
      suggestedName, types: [{ description, accept: { [mime]: ["." + format] } }],
    });
  } catch (cause) {
    if (cause.name === "NotSupportedError") return null;
    throw cause;
  }
}

async function saveFile(handle, file, name, signal) {
  if (!handle) {
    const link = document.createElement("a");
    link.download = name;
    link.href = URL.createObjectURL(file);
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    }
    return;
  }
  const writer = await handle.createWritable();
  try {
    signal.throwIfAborted();
    await writer.write(file);
    signal.throwIfAborted();
    await writer.close();
  } catch (cause) {
    await writer.abort().catch(() => {});
    throw cause;
  }
}

function makeFile(snapshot, format, signal) {
  const worker = new Worker(new URL("../../services/export.worker.js", import.meta.url), { type: "module" });
  let timer;
  return new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new ExportError("Export timed out. Try JSON.")), 60000);
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    worker.onerror = reject;
    worker.onmessage = ({ data }) => data instanceof Blob ? resolve(data) : reject(new Error());
    worker.postMessage({ snapshot, format });
  }).finally(() => {
    clearTimeout(timer);
    worker.terminate();
  });
}

export default function ExportDialog({ chat, selection, onClose }) {
  const [name, setName] = useState(chat.title || "New conversation");
  const [format, setFormat] = useState("pdf");
  const [timestamps, setTimestamps] = useState(true);
  const [attachments, setAttachments] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(null);
  const { notify } = useToast();
  useEffect(() => () => pending.current?.abort(), []);

  async function download(event) {
    event.preventDefault();
    if (busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    setBusy(true);
    let handleChosen = false;
    setError("");
    try {
      const filename = fileStem(name) + "." + format;
      // Open synchronously from submit, before fetching history consumes user activation.
      const handle = await chooseDestination(filename, format);
      handleChosen = true;
      signal.throwIfAborted();
      const snapshot = await exportSnapshot(chat, { ...selection, timestamps, attachments },
        conversationApi.listMessages, signal);
      signal.throwIfAborted();
      const file = await makeFile(snapshot, format, signal);
      signal.throwIfAborted();
      await saveFile(handle, file, filename, signal);
      if (signal.aborted) return;
      notify({ title: handle ? "Conversation saved" : "Chat download started", tone: "success" });
      onClose();
    } catch (cause) {
      if (signal.aborted) return;
      setBusy(false);
      if (cause.name === "AbortError" && !handleChosen) return;
      setError(cause instanceof ExportError ? cause.message : "Could not export this chat. Please try again.");
    }
  }

  return (
    <Modal open title="Export conversation" onClose={onClose}>
      <form className="chat-export" onSubmit={download}>
        <label>File name
          <input type="text" value={name} disabled={busy} maxLength={200}
            onChange={event => setName(event.target.value)} />
        </label>
        <label>File format
          <select value={format} disabled={busy} onChange={event => setFormat(event.target.value)}>
            {formats.map(([id, label]) => <option key={id} value={id}>{label} (.{id})</option>)}
          </select>
        </label>
        <label><input type="checkbox" disabled={busy} checked={timestamps}
          onChange={event => setTimestamps(event.target.checked)} /> Include timestamps</label>
        <label><input type="checkbox" disabled={busy} checked={attachments}
          onChange={event => setAttachments(event.target.checked)} /> Include attachment metadata</label>
        {error && <span role="alert">{error}</span>}
        <div className="modal__actions">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!name.trim()} loading={busy}>{busy ? "Saving…" : "Save"}</Button>
        </div>
      </form>
    </Modal>
  );
}
