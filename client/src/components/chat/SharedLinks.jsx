import { useEffect, useState } from "react";
import api from "../../services/api.js";
import Modal from "../common/Modal.jsx";
import Button from "../common/Button.jsx";
import ShareDialog from "./ShareDialog.jsx";
import useConversations from "../../hooks/useConversations.js";

const date = value => new Date(value).toLocaleDateString(undefined, { dateStyle: "medium" });

export default function SharedLinks() {
  const { exportSelections } = useConversations();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [replacement, setReplacement] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    api.get("/shares", { params: { page }, signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        if (page > 1 && !result.data.links.length) setPage(1);
        else {
          setError("");
          setData(result.data);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Could not load shared links.");
      });
    return () => controller.abort();
  }, [page, revision]);

  function changePage(next) {
    setData(null);
    setError("");
    setPage(next);
  }

  function refresh() {
    setData(null);
    setError("");
    setRevision(value => value + 1);
  }
  useEffect(() => {
    window.addEventListener("shares-changed", refresh);
    return () => window.removeEventListener("shares-changed", refresh);
  }, []);

  async function revoke() {
    setBusy(true);
    try {
      await api.delete("/shares/" + target.id);
      refresh();
    } catch {
      setError("Could not revoke the link. Refresh and try again.");
    } finally {
      setTarget(null);
      setBusy(false);
    }
  }

  return (
    <div className="shared-links">
      <p>A new link shares the current conversation snapshot. Revoke older links separately.</p>
      {error && <span role="alert">{error}</span>}
      {!data && !error && <p role="status">Loading links…</p>}
      {data && !data.links.length && <p>You haven’t shared any chats yet.</p>}
      {data?.links.map(link => (
        <article key={link.id}>
          <div className="link-details">
            <h3>{link.title}</h3>
            <p><span data-status={link.status}>{link.status}</span> · {link.viewCount} {link.viewCount === 1 ? "view" : "views"}</p>
            <small>Created {date(link.createdAt)} · {link.expiresAt
              ? (link.status === "Expired" ? "Expired " : "Expires ") + date(link.expiresAt)
              : "No expiration"}</small>
          </div>
          <div className="link-actions">
            <Button size="small" variant="secondary" onClick={() => setReplacement(link.conversationId)}>New link</Button>
            {link.status === "Active" && (
              <Button size="small" className="link-revoke" variant="secondary" onClick={() => setTarget(link)}>Revoke</Button>
            )}
          </div>
        </article>
      ))}
      <div className="link-pages">
        <span aria-live="polite">Page {page}</span>
        {page > 1 && <Button variant="secondary" size="small" onClick={() => changePage(page - 1)}>Previous</Button>}
        <Button variant="secondary" size="small" onClick={refresh}>Refresh</Button>
        {data?.hasNextPage && <Button variant="secondary" size="small" onClick={() => changePage(page + 1)}>Next</Button>}
      </div>
      {target && (
        <Modal open title="Revoke shared link?" description={`Anyone using this link to “${target.title}” will lose access.`}
          onClose={() => { if (!busy) setTarget(null); }}>
          <div className="modal__actions">
            <Button disabled={busy} variant="secondary" onClick={() => setTarget(null)}>Cancel</Button>
            <Button loading={busy} variant="danger" onClick={revoke}>Revoke link</Button>
          </div>
        </Modal>
      )}
      {replacement && <ShareDialog conversationId={replacement} selection={exportSelections.current.get(replacement)}
        onClose={() => setReplacement(null)} onCreated={() => setPage(1)} />}
    </div>
  );
}
