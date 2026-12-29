import { useEffect, useState } from "react";
import api, { getApiErrorMessage } from "../../services/api.js";
import { mergePage, projectPath } from "../../services/projects.js";
import useConversations from "../../hooks/useConversations.js";

// Mount per folder/search. Fetch only on expansion and explicit page requests.
export default function ProjectList({ projectId, search = "", archived = false, folders = false,
  empty, render, delay = 0 }) {
  const { mergeProjectChats, conversations, projectActivity } = useConversations();
  const path = folders ? "/projects" : projectPath(projectId) + "/conversations";
  const activity = projectActivity[projectId];
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ items: [], page: 0 });
  const [failure, setFailure] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const params = folders ? { page, limit: 20 } : { page, limit: 15, search, isArchived: archived };
        const { data: { data } } = await api.get(path, { params, signal });
        if (signal.aborted) return;
        const rows = folders ? data.projects : data.conversations;
        if (!folders) mergeProjectChats(rows);
        setResult(previous => ({
          items: mergePage(previous.items, rows), page, more: data.pagination.hasNextPage,
        }));
      } catch (err) {
        if (!signal.aborted) setFailure(getApiErrorMessage(err, "Could not load this list."));
      }
    }, delay);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [path, folders, page, retry, search, archived, mergeProjectChats, delay, activity]);

  const byId = folders ? null : new Map(conversations.map(chat => [chat.id, chat]));
  const rows = folders ? result.items : mergePage(
    conversations.filter(chat => chat.moving && chat.title.toLowerCase().includes(search.trim().toLowerCase())),
    result.items.map(row => byId.get(row.id)).filter(Boolean),
  ).filter(chat => chat.projectId === projectId &&
    Boolean(chat.isArchived) === archived);
  return (
    <>
      {rows.map(render)}
      {failure ? <div role="alert" className="project-error">{failure}
        <button type="button" onClick={() => { setFailure(""); setRetry(value => value + 1); }}>Retry</button>
      </div> : result.page !== page ? <small role="status">Loading…</small>
        : result.more ? <button className="project-more" type="button" onClick={() => setPage(page + 1)}>
          Load more {folders ? "projects" : "chats"}
        </button> : !rows.length ? empty : null}
    </>
  );
}
