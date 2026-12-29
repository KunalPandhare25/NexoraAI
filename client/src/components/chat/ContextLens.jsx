import { lazy, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Layers3, RotateCw } from "lucide-react";
import api from "../../services/api.js";
import useConversations from "../../hooks/useConversations.js";
import Modal from "../common/Modal.jsx";
import Button from "../common/Button.jsx";
import Deferred from "../common/Deferred.jsx";
import ProjectSources from "./ProjectSources.jsx";
import MemorySources from "./MemorySources.jsx";
import "./contextLens.css";

const SearchFile = lazy(() => import("../projects/ProjectFiles.jsx").then(m => ({ default: m.SearchFile })));
const labels = {
  useProjectInstructions: "Project instructions",
  useProjectKnowledge: "Project files",
  useProjectMemory: "Project memory",
};
const count = n => n == null ? "Unavailable" : n.toLocaleString();
const duration = ms => ms == null ? "Unavailable" : ms.toLocaleString() + " ms";

function Overview({ meta }) {
  if (!meta) return <p role="status">Generation details are unavailable for this earlier response.</p>;
  const tokens = [["in", meta.inputTokens], ["out", meta.outputTokens], ["total", meta.totalTokens]]
    .filter(([, value]) => value != null)
    .map(([label, value]) => count(value) + " " + label);
  return <>
    <section>
      <h3>Generation</h3>
      <dl>
        <dt>Model</dt><dd>{meta.model || "Unavailable"}</dd>
        {meta.generatedAt && <><dt>Generated</dt><dd>{new Date(meta.generatedAt).toLocaleString()}</dd></>}
        <dt>Duration</dt><dd>{duration(meta.durationMs)}</dd>
        {meta.timeToFirstTokenMs != null && <><dt>First token</dt><dd>{duration(meta.timeToFirstTokenMs)}</dd></>}
        {tokens.length > 0 && <><dt>Tokens</dt><dd>{tokens.join(" · ")}</dd></>}
      </dl>
      {!tokens.length && <small>Token usage was not reported.</small>}
    </section>
    <section>
      <h3>Context supplied</h3>
      <dl>
        <dt>Prior messages</dt><dd>{count(meta.conversationMessageCount)}</dd>
        <dt>Project instructions</dt><dd>{meta.projectInstructionsApplied == null ? "Unavailable" :
          meta.projectInstructionsApplied ? "Included" : "Not included"}</dd>
        <dt>File passages</dt><dd>{count(meta.documentPassageCount)}</dd>
        <dt>Memory passages</dt><dd>{count(meta.memoryPassageCount)}</dd>
        <dt>Attachments</dt><dd>{count(meta.attachmentCount)}</dd>
      </dl>
      {meta.contextTruncated && <p>Some context was omitted to fit generation limits.</p>}
    </section>
  </>;
}

function LensDialog({ chat, message, messages, versionCount, sending, regenerate, close }) {
  const { openSearchResult } = useConversations();
  const meta = message.generationMetadata;
  const project = chat.source === "persistent" && chat.projectId;
  const [availability, setAvailability] = useState(null);
  const [failed, setFailed] = useState(false);
  const [choices, setChoices] = useState({});
  const [file, setFile] = useState(null);
  const [error, setError] = useState("");
  const parent = message.parentMessageId
    ? messages.find(m => m.id === message.parentMessageId)
    : messages.slice(0, messages.findIndex(m => m.id === message.id)).findLast(m => m.role === "user");
  const expired = Boolean(meta?.attachmentCount || parent?.attachments?.length);
  const limited = versionCount >= 5;
  const pending = project && !availability;
  const enabled = Object.keys(labels).filter(key => availability?.options?.[key]);
  useEffect(() => {
    if (!project) return;
    const controller = new AbortController();
    const { signal } = controller;
    api.get("/conversations/" + encodeURIComponent(chat.id) + "/context-options", { signal })
      .then(({ data }) => {
        if (signal.aborted) return;
        if (data.data.projectId !== project) { setFailed(true); return; }
        setAvailability(data.data);
        setChoices(data.data.options);
      }).catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [project, chat.id]);

  const navigation = useRef(null);
  useEffect(() => () => navigation.current?.abort(), [chat.id, message.id]);

  async function viewResponse() {
    navigation.current?.abort();
    const controller = new AbortController();
    navigation.current = controller;
    try {
      await openSearchResult(chat.id, message.id, controller.signal);
      if (!controller.signal.aborted) close();
    } catch {
      if (!controller.signal.aborted) setError("This response is unavailable.");
    }
  }

  if (file) return <Deferred inline><SearchFile target={file} onClose={() => setFile(null)} /></Deferred>;
  return <Modal open title="Context Lens" onClose={close}>
    <div className="context-lens">
      <button type="button" className="lens-link" onClick={viewResponse}>
        View response{message.version ? " version " + message.version : ""}
      </button>
      {error && <p role="alert">{error}</p>}
      <Overview meta={meta} />
      <section>
        <h3>Source references</h3>
        <small>{message.sources?.length || message.memorySources?.length
          ? "Supplied passages may not all have been used."
          : "No passage references recorded."}</small>
        {message.sources?.length > 0 && !pending && <ProjectSources sources={message.sources}
          files={availability?.files || []} onOpen={(fileId, source) => setFile({
            project, fileId, chunkIndex: source.chunkIndex, term: source.excerpt,
          })} />}
        {message.memorySources?.length > 0 && <MemorySources sources={message.memorySources}
          projectId={project || null} onOpen={close} />}
      </section>
      {expired ? <p>Temporary attachments are unavailable. Reattach them in a new message.</p>
        : limited ? <p>This response has reached its five-version limit.</p>
        : !parent ? <p>Load the original prompt to regenerate this response.</p>
        : <section className="lens-regenerate">
          <h3>Context for a new version</h3>
          <small>Changes apply once. History and safety rules stay on.</small>
          {enabled.map(key => <label key={key}>
            <input type="checkbox" checked={Boolean(choices[key])}
              onChange={event => setChoices(current => ({ ...current, [key]: event.target.checked }))} />
            {labels[key]}
          </label>)}
          <Button size="small" disabled={Boolean(sending || pending)} onClick={() => {
            close();
            regenerate(message, project ? choices : undefined);
          }}><RotateCw size={14} /> Regenerate with selected context</Button>
        </section>}
      {pending && (failed ? <p role="alert">Could not verify project context. Reopen Context Lens to retry.</p>
        : <small role="status">Checking current project settings...</small>)}
    </div>
  </Modal>;
}

export default function ContextLens(props) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-label="Context Lens" aria-haspopup="dialog" title="Context Lens"
      aria-expanded={open} className="lens-trigger" onClick={() => setOpen(true)}>
      <Layers3 size={15} aria-hidden="true" /> Context Lens
    </button>
    {open && createPortal(<LensDialog key={props.chat.projectId || "general"} {...props} close={() => setOpen(false)} />, document.body)}
  </>;
}
