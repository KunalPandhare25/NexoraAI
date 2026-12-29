import { Highlight } from "../chat/Highlight.jsx";
import { FileText, Trash2, UploadCloud } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fileAccept, fileDefaults, projectExtension } from "../../../../shared/projectFiles.mjs";
import api, { getApiErrorMessage } from "../../services/api.js";
import { projectPath } from "../../services/projects.js";
import useToast from "../../hooks/useToast.js";
import Button from "../common/Button.jsx";
import Modal from "../common/Modal.jsx";
import "./projectFiles.css";

const formatSize = size => size >= 1048576 ? (size / 1048576).toFixed(1) + " MB"
  : Math.max(1, Math.round(size / 1024)) + " KB";

function ExtractedPreview({ file, term = "" }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.querySelector("mark")?.scrollIntoView({ block: "center" });
  }, [file, term]);
  return <>
    <small>{[file.pageNumber && "Page " + file.pageNumber, file.section,
      !file.pageNumber && file.line && "Line " + file.line].filter(Boolean).join(" / ")}</small>
    <pre ref={ref} tabIndex={0} aria-label="Extracted text preview">
      <Highlight text={file.preview} term={term} />
    </pre>
  </>;
}

export function SearchFile({ target, onClose }) {
  const [file, setFile] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.get(projectPath(target.project) + "/files/" + encodeURIComponent(target.fileId), {
      params: { chunkIndex: target.chunkIndex }, signal,
    }).then(({ data }) => {
      if (!signal.aborted) setFile(data.data.file);
    }).catch(() => { if (!signal.aborted) setError(true); });
    return () => controller.abort();
  }, [target]);
  return <Modal open title="Project file" onClose={onClose}>
    <div className="project-files">
      {error ? <p role="alert">This file or passage is unavailable.</p> : !file
        ? <p role="status">Loading file...</p>
        : <>
          <strong><Highlight text={file.originalName} term={target.term} /></strong>
          <small>{formatSize(file.size)} / {file.status} / {file.chunkCount} passages</small>
          {file.preview && <ExtractedPreview file={file} term={target.term} />}
          {file.errorMessage && <small>{file.errorMessage}</small>}
        </>}
      <div className="modal__actions"><Button size="small" onClick={onClose}>Done</Button></div>
    </div>
  </Modal>;
}

export default function ProjectFiles({ project, onClose }) {
  const path = projectPath(project.id) + "/files";
  const picker = useRef(null);
  const { notify } = useToast();
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [revision, setRevision] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState(0);
  const [preview, setPreview] = useState(null);
  const [removing, setRemoving] = useState(null);
  const limits = data?.limits || fileDefaults;

  function refresh(next = page) {
    setPage(next);
    setRevision(n => n + 1);
    setPreview(null);
    setRemoving(null);
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    async function load() {
      try {
        const response = await api.get(path, { params: { page }, signal });
        if (signal.aborted) return;
        const result = response.data.data;
        setData(result);
        if (result.files.some(file => ["pending", "processing"].includes(file.status)))
          timer = setTimeout(load, 4000);
      } catch (err) {
        if (!signal.aborted) setError(getApiErrorMessage(err, "Could not load files."));
      }
    }
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [path, page, revision]);

  async function upload(files) {
    if (busy || !files.length) return;
    if (files.length !== 1) return setError("Upload one file at a time.");
    const [file] = files;
    if (!projectExtension(file.name)) return setError("Unsupported format or unsafe filename.");
    if (!file.size || file.size > limits.bytes) return setError("Choose a nonempty file up to " + formatSize(limits.bytes) + ".");
    setBusy("upload");
    setProgress(0);
    setError("");
    setPreview(null);
    setRemoving(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const { data: result } = await api.post(path, form, {
        onUploadProgress: ({ loaded, total }) => setProgress(Math.min(100, Math.floor(100 * loaded / (total || file.size)))),
      });
      const indexed = result.data.file;
      if (indexed.status === "failed") setError(indexed.errorMessage);
      else notify({ title: "Project file indexed" });
      refresh(1);
    } catch (err) {
      setError(getApiErrorMessage(err, "Upload failed. Please try again."));
    } finally { setBusy(""); }
  }

  async function inspect(file) {
    if (preview?.id === file.id) return setPreview(null);
    setBusy("preview");
    setError("");
    setRemoving(null);
    try {
      const response = await api.get(path + "/" + file.id);
      setPreview(response.data.data.file);
    } catch { setError("Could not load this preview."); }
    finally { setBusy(""); }
  }

  async function remove() {
    setBusy("delete");
    setError("");
    try {
      await api.delete(path + "/" + removing.id);
      refresh(data.files.length === 1 && page > 1 ? page - 1 : page);
      notify({ title: "Project file removed" });
    } catch { setError("Could not delete this file. Please try again."); }
    finally { setBusy(""); }
  }

  return (
    <Modal open title="Project files" onClose={() => { if (!busy) onClose(); }}>
      <div className="project-files" aria-busy={Boolean(busy)}>
        <input ref={picker} hidden type="file" accept={fileAccept} aria-label="Choose project file"
          onChange={event => { void upload(event.target.files); event.target.value = ""; }} />
        <div className="project-drop" data-over={dragging}
          onDragOver={event => { event.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => { event.preventDefault(); setDragging(false); void upload(event.dataTransfer.files); }}>
          <UploadCloud size={18} aria-hidden="true" />
          <div>Drop a file here<small>PDF, TXT, Markdown, DOCX, CSV, JSON, SQL</small></div>
          <Button size="small" disabled={Boolean(busy)} onClick={() => picker.current.click()}>Upload</Button>
        </div>
        <small>Matching passages from project files are sent to Gemini.</small>
        <div className="file-details">
          <small>{data?.total ?? "…"} of {limits.files} files · {formatSize(limits.bytes)} per file</small>
          <details>
            <summary>Storage and privacy</summary>
            {limits.characters && <small>Up to {limits.characters.toLocaleString()} extracted characters per file.</small>}
            <small>We store extracted text and metadata for {project.name} and discard original uploads.
              Shared replies may reveal file information.
              Deletion keeps past replies and source excerpts.</small>
          </details>
        </div>
        {busy === "upload" && <div role="status">
          {progress === 100 ? "Processing and indexing…" : "Uploading " + progress + "%"}
          <progress aria-label="Upload progress" value={progress === 100 ? undefined : progress} max="100" />
        </div>}
        {busy === "preview" && <span role="status">Loading preview…</span>}
        {error && <div className="project-error" role="alert">{error}
          <button type="button" onClick={() => { setError(""); refresh(); }}>Refresh</button>
        </div>}
        {!data && !error && <span role="status">Loading files…</span>}
        {data?.total === 0 && <span>No project files yet.</span>}
        {data?.files.map(file => (
          <article key={file.id} aria-label={file.originalName}>
            <div className="project-file-row">
              <FileText size={18} aria-hidden="true" />
              <div><strong title={file.originalName}>{file.originalName}</strong>
                <small>{file.originalName.split(".").at(-1).toUpperCase()} · {formatSize(file.size)} · <span data-status={file.status}>{file.status}</span></small>
              </div>
              {file.status === "ready" && <button type="button" disabled={Boolean(busy)}
                aria-expanded={preview?.id === file.id} onClick={() => inspect(file)}>
                {preview?.id === file.id ? "Hide" : "Preview"}
              </button>}
              <button type="button" disabled={Boolean(busy)} title="Delete file" aria-label={"Delete " + file.originalName}
                onClick={() => { setPreview(null); setRemoving(file); }}><Trash2 size={16} /></button>
            </div>
            {file.status === "failed" && <small className="project-error">{file.errorMessage} Upload the original again to retry.</small>}
            {preview?.id === file.id && <ExtractedPreview file={preview} />}
            {removing?.id === file.id && <div className="file-confirm">
              Remove this file and its indexed text?
              <Button variant="secondary" size="small" disabled={Boolean(busy)} onClick={() => setRemoving(null)}>Cancel</Button>
              <Button variant="danger" size="small" loading={busy === "delete"} onClick={remove}>Delete</Button>
            </div>}
          </article>
        ))}
        <div className="modal__actions">
          {page > 1 && <Button size="small" variant="secondary" disabled={Boolean(busy)} onClick={() => refresh(page - 1)}>Previous</Button>}
          {data?.hasNextPage && <Button size="small" variant="secondary" disabled={Boolean(busy)} onClick={() => refresh(page + 1)}>Next</Button>}
          <Button size="small" disabled={Boolean(busy)} onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
  );
}
