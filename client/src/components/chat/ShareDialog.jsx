import { useEffect, useState } from "react";
import Modal from "../common/Modal.jsx";
import Button from "../common/Button.jsx";
import api, { getApiErrorMessage } from "../../services/api.js";

export function Review({ preview, confirmed, setConfirmed, busy, publish, close, days, setDays }) {
  return (
    <>
      <strong>{preview.title}</strong>
      <div className="share-preview" tabIndex={0} aria-label="Snapshot preview">
        {preview.messages.map((message, index) => (
          <article key={index}>
            <strong>{message.role === "user" ? "You" : "Nexora AI"}</strong>
            <div>{message.content}</div>
            {message.attachments?.map((file, i) => (
              <small key={i}>{file.name} · {file.mimeType} · {file.size} bytes</small>
            ))}
          </article>
        ))}
      </div>
      <label>Link expiration
        <select value={days} disabled={busy} onChange={event => setDays(event.target.value)}>
          <option value="1">24 hours</option>
          <option value="7">7 days</option>
          <option value="30">30 days</option>
          <option value="">No expiration</option>
        </select>
      </label>
      <div>Anyone with this link can read the snapshot until it expires or you revoke it.
        Answers may disclose information from private project files. Review personal information,
        filenames and secrets before sharing.</div>
      <label><input type="checkbox" checked={confirmed} disabled={busy}
        onChange={event => setConfirmed(event.target.checked)} /> I reviewed this snapshot and want to share it.</label>
      <div className="modal__actions">
        <Button variant="secondary" disabled={busy} onClick={close}>Cancel</Button>
        <Button disabled={!confirmed} loading={busy} onClick={publish}>Create link</Button>
      </div>
    </>
  );
}

export default function ShareDialog({ conversationId, selection, onClose, onCreated }) {
  const [request] = useState(() => ({ conversationId, ...selection }));
  const [preview, setPreview] = useState(null);
  const [revision, setRevision] = useState(0);
  const [days, setDays] = useState("7");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api.post("/shares/preview", request, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setPreview(data); })
      .catch(err => {
        if (!controller.signal.aborted) setError(getApiErrorMessage(err, "Could not load preview."));
      });
    return () => controller.abort();
  }, [request, revision]);

  async function copy(link) {
    try {
      await navigator.clipboard.writeText(link);
      setNotice("Link copied.");
    } catch {
      setNotice("Select and copy the link manually.");
    }
  }

  async function publish() {
    if (busy || !confirmed || !preview) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/shares", {
        ...request, digest: preview.digest, confirmed, days: days ? Number(days) : null,
      });
      const link = window.location.origin + "/share/" + data.token;
      setUrl(link);
      onCreated?.();
      window.dispatchEvent(new Event("shares-changed"));
      await copy(link);
    } catch (err) {
      if (err.response?.status === 409) {
        setConfirmed(false);
        setPreview(null);
        setRevision(value => value + 1);
      }
      setError(getApiErrorMessage(err, "Could not confirm creation. Check Shared Links before retrying."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open title="Share Chat" onClose={() => { if (!busy) onClose(); }}>
      <div className="share-dialog">
        {error && <span role="alert">{error}</span>}
        {url ? (
          <>
            <strong>Link created</strong>
            <div>Save this URL now. It cannot be retrieved later. Manage access in Settings → Shared Links.</div>
            <input aria-label="Share URL" readOnly value={url} onFocus={event => event.target.select()} />
            <span role="status">{notice}</span>
            <div className="modal__actions">
              <Button variant="secondary" onClick={onClose}>Done</Button>
              <Button onClick={() => copy(url)}>Copy link</Button>
            </div>
          </>
        ) : preview ? (
          <Review {...{ preview, confirmed, setConfirmed, busy, publish, days, setDays }} close={onClose} />
        ) : (
          <>
            {!error && <span role="status">Preparing preview…</span>}
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
          </>
        )}
      </div>
    </Modal>
  );
}
