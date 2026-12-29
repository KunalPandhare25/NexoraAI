import { useEffect, useRef, useState } from "react";
import { Copy, Download, RefreshCw, Sparkles, Trash2, X } from "lucide-react";
import api, { getApiErrorMessage } from "../../services/api.js";
import { downloadInsights } from "../../services/insightExport.js";
import conversationApi from "../../services/conversationApi.js";
import useConversations from "../../hooks/useConversations.js";
import useToast from "../../hooks/useToast.js";
import Modal from "../common/Modal.jsx";
import Button from "../common/Button.jsx";
import "./insights.css";

function temporaryRequest(messages) {
  const rows = messages.filter(m => m.content?.trim() && (!m.status || m.status === "complete")).slice(-9);
  const payload = rows.map(({ role, content }) => ({ role, content }));
  payload.push({ role: "user", content: "Generate insights." });
  return { rows, payload };
}

function temporaryResult(data, rows, previous) {
  const resolve = item => ({ ...item, sourceMessageIds: item.sourceMessageIds.map(i => rows[i].id) });
  const old = new Map((previous?.actionItems || []).map(item => [item.id, item]));
  const tasks = data.actionItems.map(resolve).map(item => {
    const id = JSON.stringify([item.title.toLowerCase(), [...item.sourceMessageIds].sort()]);
    const match = old.get(id);
    old.delete(id);
    return { ...item, id, status: match?.status || "pending", completedAt: match?.completedAt,
      modified: match?.modified };
  });
  for (const item of old.values()) if (item.modified) tasks.push({ ...item, retained: true });
  return { ...data, actionItems: tasks, keyDecisions: data.keyDecisions.map(resolve),
    importantInformation: data.importantInformation.map(resolve) };
}

export default function InsightsPanel({ chat, selection, messages, sending, onClose }) {
  const guest = chat.source === "guest";
  const path = "/conversations/" + encodeURIComponent(chat.id) + "/insights";
  const { openSearchResult } = useConversations();
  const { notify } = useToast();
  const [mobile, setMobile] = useState(() => window.matchMedia("(max-width: 1050px)").matches);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(!guest);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [format, setFormat] = useState("md");
  const [retry, setRetry] = useState(0);
  const navigation = useRef(null);
  const loaded = useRef(null);
  const choice = JSON.stringify(selection);
  const revision = JSON.stringify([choice, chat.updatedAt, messages.length, messages.at(-1)?.id]);
  const [temporaryRevision, setTemporaryRevision] = useState("");
  const stale = data && (guest ? temporaryRevision !== revision : data.outdated);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 1050px)");
    const resize = () => setMobile(query.matches);
    query.addEventListener("change", resize);
    return () => { query.removeEventListener("change", resize); navigation.current?.abort(); };
  }, []);

  useEffect(() => {
    if (guest || sending || busy || loaded.current === revision) return;
    const controller = new AbortController();
    const { signal } = controller;
    api.get(path, { params: { selection: choice }, signal })
      .then(response => {
        if (signal.aborted) return;
        loaded.current = revision;
        setData(response.data.data.insight);
      })
      .catch(() => { if (!signal.aborted) setError("Could not refresh insights."); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [path, choice, guest, revision, retry, sending, busy]);

  async function perform(name, run) {
    if (busy) return;
    setBusy(name);
    setError("");
    try { await run(); }
    catch (err) { setError(getApiErrorMessage(err, "Could not update insights. Please try again.")); }
    finally { setBusy(""); }
  }

  function generate() {
    void perform("generate", async () => {
      const { rows, payload } = temporaryRequest(messages);
      if (guest && (!rows.length || payload.some(m => m.content.length > 4000) ||
        new TextEncoder().encode(JSON.stringify(payload)).length > 8000)) {
        setError("Guest insights need at least one text message and up to 8,000 bytes. Try a shorter chat.");
        return;
      }
      const response = guest ? await api.post("/ai/guest/insights", { messages: payload })
        : await api.post(path, selection);
      const insight = response.data.data.insight;
      setData(guest ? temporaryResult(insight, rows, data) : insight);
      setTemporaryRevision(revision);
      setFilter("all");
    });
  }

  function changeStatus(item, status) {
    void perform("item", async () => {
      const update = change => setData(current => ({ ...current,
        actionItems: current.actionItems.map(task => task.id === item.id ? { ...task, ...change } : task),
      }));
      update({ status, modified: true, completedAt: status === "completed" ? new Date().toISOString() : null });
      if (guest) return;
      try {
        const response = await api.patch(path + "/items/" + item.id, { status });
        update(response.data.data.item);
      } catch (error) {
        setData(data);
        throw error;
      }
    });
  }

  async function jump(id) {
    navigation.current?.abort();
    const controller = new AbortController();
    navigation.current = controller;
    try {
      if (!guest) await conversationApi.getMessage(chat.id, id, controller.signal);
      await openSearchResult(chat.id, id, controller.signal);
      if (mobile) onClose();
    } catch {
      if (!controller.signal.aborted) setError("This source is no longer available.");
    }
  }

  function sources(item) {
    return <div className="insight-sources">{item.sourceMessageIds.length
      ? item.sourceMessageIds.map((id, index) => <button key={id} type="button" onClick={() => jump(id)}>
          {item.sourceMessageIds.length === 1 ? "View source" : "Source " + (index + 1)}
        </button>)
      : <small>Source unavailable</small>}</div>;
  }

  const section = (title, rows) => rows?.length > 0 && <section>
    <h3>{title}</h3>
    <ul>{rows.map((row, i) => <li key={i}>{typeof row === "string" ? row : <>{row.text}{sources(row)}</>}</li>)}</ul>
  </section>;
  const tasks = data?.actionItems || [];
  const total = tasks.filter(item => item.status !== "dismissed").length;
  const completed = tasks.filter(item => item.status === "completed").length;
  const visible = tasks.filter(item => filter === "all" || item.status === filter);
  const content = <div className="insight-body" aria-busy={Boolean(busy || loading)}>
    {guest && <small>Uses up to nine recent messages. Closing this panel clears guest insights.</small>}
    {loading ? <p role="status">Loading insights...</p> : <>
      {!data && <div className="insight-empty">
        <Sparkles size={26} aria-hidden="true" />
        <h3>Find decisions and next steps</h3>
        <p>Analyze the selected branch and responses. Only completed message text goes to Gemini.</p>
      </div>}
      {stale && <p className="insight-stale" role="status">Conversation updated. Insights may be outdated.</p>}
      <div className="insight-actions">
        <Button size="small" variant={data ? "secondary" : "primary"} disabled={Boolean(busy || sending)} loading={busy === "generate"} onClick={generate}>
          {data ? <><RefreshCw size={13} /> Regenerate</> : "Generate Insights"}
        </Button>
        {data && <button type="button" disabled={Boolean(busy)} aria-label="Delete insights" title="Delete insights"
          onClick={() => {
            if (window.confirm("Delete these insights and task progress? Your conversation will stay.")) {
              void perform("delete", async () => {
                if (!guest) await api.delete(path);
                setData(null);
              });
            }
          }}><Trash2 size={16} /></button>}
      </div>
      {busy === "generate" && <p role="status">Analyzing conversation...</p>}
    </>}
    {error && <div role="alert">{error} {!guest && <button type="button" onClick={() => {
      loaded.current = null; setError(""); setRetry(n => n + 1);
    }}>Refresh</button>}</div>}
    {data && <>
      <small>Generated {new Date(data.generatedAt).toLocaleString()}</small>
      {data.summary && <section>
        <h3>Summary</h3>
        <p>{data.summary}</p>
        <button type="button" onClick={async () => {
          try { await navigator.clipboard.writeText(data.summary); notify({ title: "Summary copied" }); }
          catch { setError("Could not copy the summary."); }
        }}><Copy size={13} /> Copy summary</button>
      </section>}
      {data.keyTopics.length > 0 && <section>
        <h3>Key topics</h3>
        <p>{data.keyTopics.join(" · ")}</p>
      </section>}
      {section("Decisions", data.keyDecisions)}
      {tasks.length > 0 && <section>
        <h3>Action items</h3>
        {total > 0 && <small>{completed} of {total} completed</small>}
        {total > 0 && <progress value={completed} max={total} aria-label="Task progress" />}
        <div className="insight-filters">{["all","pending","completed"].map(value =>
          <button key={value} type="button" aria-pressed={value === filter}
            onClick={() => setFilter(value)}>{value}</button>)}</div>
        {!visible.length && <small>No {filter} tasks.</small>}
        {visible.map(item => <article key={item.id} data-status={item.status}>
          <label><input type="checkbox" disabled={Boolean(busy) || item.status === "dismissed"}
            checked={item.status === "completed"}
            onChange={event => changeStatus(item, event.target.checked ? "completed" : "pending")} />
            <strong>{item.title}</strong></label>
          <small>{item.status}{item.priority && item.priority !== "unspecified" && " · " + item.priority + " priority"}
            {item.retained && " · Kept from a previous analysis"}</small>
          {item.description && <p>{item.description}</p>}
          <div className="insight-actions">{sources(item)}
            <button type="button" disabled={Boolean(busy)} onClick={() =>
              changeStatus(item, item.status === "dismissed" ? "pending" : "dismissed")}>
              {item.status === "dismissed" ? "Restore" : "Dismiss"}
            </button>
          </div>
        </article>)}
      </section>}
      {section("Unresolved questions", data.unresolvedQuestions)}
      {section("Important information", data.importantInformation)}
      <section className="insight-actions">
        <select aria-label="Insight export format" value={format} onChange={event => setFormat(event.target.value)}>
          <option value="md">Markdown</option><option value="txt">Plain text</option><option value="json">JSON</option>
        </select>
        <button type="button" disabled={Boolean(busy)} onClick={() => downloadInsights(data, format, chat.title)}><Download size={15} /> Export</button>
      </section>
    </>}
  </div>;
  return mobile ? <Modal open title="Insights" onClose={onClose}>{content}</Modal> :
    <aside className="insight-panel" aria-label="Insights">
      <header><Sparkles size={17} aria-hidden="true" /><h2>Insights</h2>
        <button type="button" aria-label="Close insights" onClick={onClose}><X size={18} /></button>
      </header>
      {content}
    </aside>;
}
