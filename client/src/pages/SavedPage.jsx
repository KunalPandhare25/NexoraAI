import { ArrowLeft, Bookmark, Copy, ExternalLink, Pencil, BookmarkMinus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AppShell from "../components/layout/AppShell.jsx";
import MessageMarkdown from "../components/chat/MessageMarkdown.jsx";
import useAuth from "../hooks/useAuth.js";
import useConversations from "../hooks/useConversations.js";
import useToast from "../hooks/useToast.js";
import api from "../services/api.js";
import { temporaryBookmarks } from "../services/bookmarks.js";
import { runSearch } from "../services/chatSearch.js";
import "./saved.css";

const limit = 12;

function SavedList({ temporary, filters, page, setPage }) {
  const { conversations, setMessageBookmark, openSearchResult } = useConversations();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const navigation = useRef(null);
  useEffect(() => () => navigation.current?.abort(), []);
  useEffect(() => {
    if (temporary) return;
    const controller = new AbortController();
    const timer = setTimeout(() => runSearch(async signal => {
      const params = { ...filters, role: filters.role || undefined, page, limit };
      return (await api.get("/bookmarks", { params, signal })).data.data;
    }, controller.signal, setResult, () => setResult({ error: true })), 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [temporary, filters, page, revision]);

  const data = temporary ? temporaryBookmarks(conversations, { ...filters, page, limit }) : result;
  const pages = Math.ceil((data?.total || 0) / limit);
  const refresh = () => {
    setResult(null);
    setRevision(value => value + 1);
  };

  async function open(item) {
    setBusy(true);
    const controller = new AbortController();
    navigation.current = controller;
    try {
      const { signal } = controller;
      if (!temporary) await api.get("/bookmarks/" + item.id, { signal });
      await openSearchResult(item.conversationId, item.messageId, signal);
      if (!signal.aborted) navigate("/chat");
    } catch {
      if (!controller.signal.aborted) notify({ title: "Could not open the original message", tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function change(item, remove) {
    setBusy(true);
    try {
      const note = remove ? "" : editing.note.trim();
      if (!temporary) {
        const path = "/bookmarks/" + item.id;
        if (remove) await api.delete(path);
        else await api.patch(path, { note });
      }
      setMessageBookmark(item.conversationId, item.messageId,
        remove ? null : { id: item.id, createdAt: item.createdAt, note });
      setEditing(null);
      notify({ title: remove ? "Bookmark removed" : "Note saved" });
      if (remove && data.items.length === 1 && page > 1) setPage(page - 1);
      else if (!temporary) refresh();
    } catch {
      notify({ title: "Could not update bookmark", tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function copy(content) {
    try {
      await navigator.clipboard.writeText(content);
      notify({ title: "Message copied" });
    } catch {
      notify({ title: "Could not copy message", tone: "error" });
    }
  }

  if (!data) return <p role="status">Loading saved messages…</p>;
  if (data.error) return <p role="alert">Could not load saved messages. <button onClick={refresh}>Retry</button></p>;
  return (
    <>
      {!data.items.length && <p role="status">{filters.q || filters.role || page > 1
        ? "No matching messages." : "Use the bookmark icon beside a message to save it here."}</p>}
      {data.items.map(item => (
        <article key={item.id} className="saved-card">
          <header>
            <Bookmark size={15} aria-hidden="true" fill="currentColor" />
            {item.role === "user" ? "You" : "Nexora AI"}
            {item.isArchived && <span>Archived</span>}
            <time dateTime={item.createdAt}>Saved {new Date(item.createdAt).toLocaleDateString()}</time>
          </header>
          <h2><button disabled={busy} onClick={() => open(item)}>{item.title}</button></h2>
          <div className="saved-preview">
            {item.role === "assistant" ? <MessageMarkdown preview content={item.content} /> :
              <p>{item.content || "Attachment-only message · File unavailable"}</p>}
          </div>
          {editing?.id === item.id ? (
            <form onSubmit={event => { event.preventDefault(); void change(item, false); }}>
              <textarea aria-label="Personal note" maxLength={500} value={editing.note}
                disabled={busy} onChange={event => setEditing({ id: item.id, note: event.target.value })} />
              <button disabled={busy}>Save note</button>
              <button type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
            </form>
          ) : item.note && <p className="saved-note">{item.note}</p>}
          <footer>
            <button disabled={busy} onClick={() => open(item)}><ExternalLink size={14} />Open chat</button>
            <button disabled={!item.content} onClick={() => copy(item.content)}><Copy size={14} />Copy</button>
            <button disabled={busy || editing?.id === item.id}
              onClick={() => setEditing({ id: item.id, note: item.note })}>
              <Pencil size={14} />{item.note ? "Edit note" : "Add note"}
            </button>
            <button disabled={busy} onClick={() => change(item, true)}><BookmarkMinus size={14} />Remove</button>
          </footer>
        </article>
      ))}
      {(pages > 1 || page > 1) && <nav aria-label="Saved messages pages">
        <button disabled={page === 1 || busy} onClick={() => setPage(page - 1)}>Previous</button>
        Page {page} of {Math.max(page, pages)}
        <button disabled={page >= pages || busy} onClick={() => setPage(page + 1)}>Next</button>
      </nav>}
    </>
  );
}

export default function SavedPage({ temporary = false }) {
  const { isAuthenticated, user } = useAuth();
  const [filters, setFilters] = useState({ q: "", role: "", sort: "newest" });
  const [page, setPage] = useState(1);
  const filter = event => {
    setPage(1);
    setFilters({ ...filters, [event.target.name]: event.target.value });
  };
  return (
    <AppShell>
      <main className="app-content settings-content">
        <div className="settings-page saved-page">
          <Link className="settings-back-link" to="/chat"><ArrowLeft size={15} />Back to workspace</Link>
          <div className="settings-heading">
            <h1>Saved Messages</h1>
            {temporary && <p>Temporary bookmarks disappear when you reload or close this tab.</p>}
            {isAuthenticated && <Link to={temporary ? "/saved" : "/saved/temporary"}>
              {temporary ? "Account bookmarks" : "Temporary bookmarks"}
            </Link>}
          </div>
          <div className="saved-filters">
            <input type="search" name="q" value={filters.q} maxLength={100} onChange={filter}
              aria-label="Search saved messages" placeholder="Search messages, titles or notes" />
            <select name="role" aria-label="Message type" value={filters.role} onChange={filter}>
              <option value="">All messages</option>
              <option value="user">User messages</option>
              <option value="assistant">AI responses</option>
            </select>
            <select name="sort" aria-label="Sort by date saved" value={filters.sort} onChange={filter}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </div>
          <SavedList key={JSON.stringify([temporary, user?.id, filters, page])}
            temporary={temporary} filters={filters} page={page} setPage={setPage} />
        </div>
      </main>
    </AppShell>
  );
}
