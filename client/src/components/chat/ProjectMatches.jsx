import { useEffect, useState } from "react";
import { Archive, Bookmark, FileText, Files, MessageSquare, MessagesSquare } from "lucide-react";
import api from "../../services/api.js";
import { mergePage } from "../../services/projects.js";
import { Highlight } from "./Highlight.jsx";

const categories = {
  conversations: { name: "Conversations", icon: MessagesSquare },
  messages: { name: "Messages", icon: MessageSquare },
  files: { name: "Files", icon: Files },
  knowledge: { name: "Document text", icon: FileText },
  bookmarks: { name: "Bookmarks", icon: Bookmark },
};

export function ProjectType({ type, counts, onChange }) {
  return <label>Result type
    <select value={type} onChange={event => onChange(event.target.value)}>
      <option value="all">All results</option>
      {Object.entries(categories).map(([key, category]) =>
        <option key={key} value={key}>
          {category.name}{type === "all" && counts ? " (" + (counts[key] || 0) + ")" : ""}
        </option>)}
    </select>
  </label>;
}

export function ProjectScope({ project, onChange }) {
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.get("/projects", { params: { page, limit: 50 }, signal }).then(({ data }) => {
      if (signal.aborted) return;
      setRows(previous => mergePage(previous, data.data.projects));
      setMore(data.data.pagination.hasNextPage);
      setError(false);
    }).catch(() => { if (!signal.aborted) setError(true); });
    return () => controller.abort();
  }, [page, retry]);
  return <label>Scope
    <select value={project} onChange={event => {
      const value = event.target.value;
      if (value === "more") { setMore(false); setPage(page + 1); }
      else if (value === "retry") setRetry(retry + 1);
      else onChange(value);
    }}>
      <option value="">All conversations</option>
      {project && !rows.some(row => row.id === project) && <option value={project}>Current project</option>}
      {rows.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      {more && <option value="more">Load more projects...</option>}
      {error && <option value="retry">Retry loading projects</option>}
    </select>
  </label>;
}

export function ProjectMatches({ result, term, selected, onSelect, busy, choose }) {
  return result.results.map((hit, index) => {
    const { icon: Icon, name } = categories[hit.type];
    const location = [hit.pageNumber && "Page " + hit.pageNumber, hit.section,
      !hit.pageNumber && hit.line && "Line " + hit.line].filter(Boolean).join(" / ");
    return <section key={hit.type + hit.id}>
      <h3>
        <Icon size={15} aria-label={name} />
        <span><Highlight text={hit.title} term={term} /></span>
        {hit.isArchived && <Archive size={14} aria-label="Archived" />}
        {hit.date && <time dateTime={hit.date}>{new Date(hit.date).toLocaleDateString()}</time>}
      </h3>
      <button type="button" disabled={busy} onClick={() => choose(hit)}
        className={"search-match project-match" + (selected === index ? " is-selected" : "")}
        onFocus={() => onSelect(index)}>
        <small>{name}{hit.role && (hit.role === "user" ? " / You" : " / AI")}</small>
        <span>
          {location && <small>{location}<br /></small>}
          {hit.preview !== hit.note && <Highlight text={hit.preview} term={term} />}
          {hit.note && <small className="search-note">Note · <Highlight text={hit.note} term={term} /></small>}
        </span>
      </button>
    </section>;
  });
}
