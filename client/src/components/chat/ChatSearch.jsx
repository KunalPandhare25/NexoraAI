import { useEffect, useRef, useState } from "react";
import { Archive, ArrowLeft, ArrowRight, LoaderCircle, Pin, Search, SlidersHorizontal, X } from "lucide-react";
import { parseSearch } from "../../../../shared/chatSearch.mjs";
import { Highlight } from "./Highlight.jsx";
import { ProjectMatches, ProjectScope, ProjectType } from "./ProjectMatches.jsx";
import api from "../../services/api.js";
import { projectPath } from "../../services/projects.js";
import conversationApi from "../../services/conversationApi.js";
import { runSearch, searchGuests } from "../../services/chatSearch.js";
import useConversations from "../../hooks/useConversations.js";
import "./chatSearch.css";

export { Highlight };

const labels = { title: "Title", user: "You", assistant: "Nexora AI", attachment: "File" };
const formatDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export default function ChatSearch({ currentProject, onFile, authenticated, archived, onClose, onOpen }) {
  const dialog = useRef(null);
  const input = useRef(null);
  const list = useRef(null);
  const opening = useRef(null);
  const { conversations, openSearchResult } = useConversations();
  const [guests] = useState(() => authenticated ? [] : conversations.filter(c => c.source === "guest"));
  const [project, setProject] = useState(authenticated ? currentProject || "" : "");
  const [type, setType] = useState("all");
  const [params, setParams] = useState({
    q: "", filter: archived ? "archived" : "all", sort: "relevance", page: 1,
  });
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(-1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const options = parseSearch(params);
  const loading = options && !result && !error;

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    input.current.focus();
    return () => {
      opening.current?.abort();
      element.close();
    };
  }, []);

  useEffect(() => {
    const request = parseSearch(params);
    if (!request) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void runSearch(async signal => {
        if (!authenticated) return searchGuests(guests, request);
        if (!project) return conversationApi.search(request, signal);
        const response = await api.post(projectPath(project) + "/search",
          { ...request, type, limit: 20 }, { signal });
        return response.data.data;
      }, controller.signal, setResult, () => setError("Search failed. Please try again."));
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [params, authenticated, guests, project, type]);

  function change(next) {
    opening.current?.abort();
    setBusy(false);
    setParams(previous => ({ ...previous, page: 1, ...next }));
    setResult(null);
    setError("");
    setSelected(-1);
    if (list.current) list.current.scrollTop = 0;
  }

  async function choose(group, match = group) {
    if (group.fileId) {
      onFile({ project, fileId: group.fileId, chunkIndex: group.chunkIndex, term: options.q });
      return;
    }
    if (busy) return;
    const controller = new AbortController();
    opening.current = controller;
    setBusy(true);
    try {
      await openSearchResult(group.conversationId, match.messageId, controller.signal);
      if (!controller.signal.aborted) onOpen(group.isArchived);
    } catch {
      if (controller.signal.aborted) return;
      setError("Could not open this result. Refresh your search and try again.");
      setBusy(false);
    }
  }

  function onKey(event) {
    if (event.isComposing || event.nativeEvent.isComposing) return;
    if (event.target !== input.current && !event.target.closest(".search-match")) return;
    const buttons = list.current.querySelectorAll(".search-match");
    if (!buttons.length || busy) return;
    if (event.key === "Enter" && event.target === input.current) {
      event.preventDefault();
      buttons[Math.max(selected, 0)]?.click();
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = selected < 0 ? (step > 0 ? 0 : buttons.length - 1)
        : (selected + step + buttons.length) % buttons.length;
      setSelected(next);
      buttons[next].focus({ preventScroll: true });
      buttons[next].scrollIntoView({ block: "nearest" });
    }
  }

  const orderedMatches = project ? [] : result?.results.flatMap(group => group.matches) || [];
  const pagination = result?.pagination;
  const filterCount = [params.filter !== "all", params.sort !== "relevance", params.from, params.to].filter(Boolean).length;
  return (
    <dialog className="chat-search" ref={dialog} aria-labelledby="search-heading"
      onKeyDown={onKey} onCancel={onClose}
      onClick={event => { if (event.target === dialog.current) onClose(); }}>
      <div className="search-panel">
        <h2 className="visually-hidden" id="search-heading">{project ? "Search project" : "Search chats"}</h2>
        <div className="search-field">
          <Search size={18} aria-hidden="true" />
          <input type="search" ref={input} maxLength={100} value={params.q}
            aria-label={project ? "Search project" : "Search chats"}
            placeholder={project ? "Search chats, documents and notes" : "Titles, messages or file names"}
            onChange={event => change({ q: event.target.value })} />
          {params.q && <button type="button" aria-label="Clear search"
            onClick={() => { change({ q: "" }); input.current.focus(); }}><X size={15} /></button>}
          <button className="search-filter-toggle" type="button" aria-expanded={filtersOpen}
            title="Filters and sorting" aria-controls="search-options" onClick={() => setFiltersOpen(value => !value)}>
            <SlidersHorizontal size={15} aria-hidden="true" /> Filters{filterCount ? " (" + filterCount + ")" : ""}
          </button>
          <button type="button" aria-label="Close search" onClick={onClose}><X size={18} /></button>
        </div>
        {authenticated && <div className="search-filters search-scope">
          <ProjectScope project={project} onChange={id => {
            setProject(id);
            setType("all");
            change({});
          }} />
          {project && <ProjectType type={type} counts={result?.counts} onChange={value => {
            setType(value);
            change({});
          }} />}
        </div>}
        <div className="search-filters" id="search-options" hidden={!filtersOpen}>
          <label>Show
            <select value={params.filter} onChange={event => change({ filter: event.target.value })}>
              <option value="all">All chats</option>
              <option value="active">Active</option>
              <option value="pinned">Pinned</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <label>Sort by
            <select value={params.sort} onChange={event => change({ sort: event.target.value })}>
              <option value="relevance">Relevance</option>
              <option value="recent">Recent first</option>
            </select>
          </label>
          {["from", "to"].map(key => (
            <label key={key} title="Date range uses UTC">{key === "from" ? (project ? "From" : "Updated from") : "Through"}
              <input type="date" value={params[key] || ""}
                onChange={event => change({ [key]: event.target.value || undefined })} />
            </label>
          ))}
        </div>
        <div className="search-results" ref={list} aria-busy={Boolean(loading || busy)}>
          {!params.q.trim() ? <p>{project ? "Search this project, including chats excluded from memory." : authenticated ? "Search your saved conversations." :
            "Search temporary chats in this tab."}</p>
            : !options ? <p role="alert">Check the date range and search text.</p>
            : error ? <p role="alert">{error} <button onClick={() => change({ page: params.page })}>Retry</button></p>
            : loading ? <div role="status" aria-label="Searching"><i /><i /><i /></div>
            : !result.results.length ? <p role="status">No matches. Try another keyword or filter.</p> : null}
          {!error && result && project && <ProjectMatches result={result} term={options.q}
            selected={selected} onSelect={setSelected} busy={busy} choose={choose} />}
          {!error && !project && result?.results.map(group => (
            <section key={group.conversationId}>
              <h3>
                <span title={group.title}><Highlight text={group.title} term={options.q} /></span>
                {group.isPinned && <Pin size={14} aria-label="Pinned" />}
                {group.isArchived && <Archive size={14} aria-label="Archived" />}
                <time dateTime={new Date(group.updatedAt).toISOString()}>{formatDate.format(new Date(group.updatedAt))}</time>
              </h3>
              {group.matches.map((match, index) => {
                const number = orderedMatches.indexOf(match);
                return (
                  <button key={index} type="button" disabled={busy}
                    className={"search-match" + (number === selected ? " is-selected" : "")}
                    onFocus={() => setSelected(number)} onClick={() => void choose(group, match)}>
                    <small>{labels[match.matchType]}</small>
                    <span><Highlight text={match.preview} term={options.q} /></span>
                  </button>
                );
              })}
            </section>
          ))}
          {result?.truncated && <details className="search-coverage">
            <summary>Limited coverage</summary>
            {project ? "Search checks up to 90 active and 90 archived chats, 1,000 messages, 400 bookmarks, 20 files and 400 matching passages. Up to 200 results are shown."
              : "Search covers the latest 200 chats in the date range, 300 recent messages per saved chat and up to 10 matches per chat. Try a narrower date range or keyword."}
          </details>}
        </div>
        <footer>
          <span role="status">{busy ? <><LoaderCircle size={14} className="spin" /> Opening...</> :
            pagination ? pagination.total + (project ? (pagination.total === 1 ? " result" : " results") : pagination.total === 1 ? " chat" : " chats") : "Esc to close"}</span>
          {pagination && (pagination.page > 1 || pagination.hasNextPage) && <>
            <button disabled={busy || pagination.page === 1} aria-label="Previous page"
              onClick={() => change({ page: params.page - 1 })}><ArrowLeft size={16} /></button>
            Page {pagination.page}
            <button disabled={busy || !pagination.hasNextPage} aria-label="Next page"
              onClick={() => change({ page: params.page + 1 })}><ArrowRight size={16} /></button>
          </>}
        </footer>
      </div>
    </dialog>
  );
}
