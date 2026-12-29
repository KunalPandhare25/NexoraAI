import { FileText } from "lucide-react";
import { useState } from "react";
import api from "../../services/api.js";
import "../projects/projectFiles.css";

export default function ProjectSources({ sources, files, onOpen }) {
  const [available, setAvailable] = useState(null);

  async function check(event) {
    if (!event.currentTarget.open || files) return;
    setAvailable(null);
    try {
      const keys = [...new Set(sources.map(source => source.sourceKey))];
      const { data } = await api.post("/projects/sources/status", { keys });
      setAvailable(new Set(data.data.available));
    } catch { setAvailable(false); }
  }

  const ready = files ? new Set(files.map(file => file.sourceKey)) : available;
  return (
    <details className="project-sources" onToggle={check}>
      <summary>Project sources ({sources.length})</summary>
      <small>Passages provided to Nexora AI for this reply</small>
      {ready === null && <small role="status">Checking availability…</small>}
      {ready === false && <small role="status">Could not verify file availability.</small>}
      {sources.map((source, index) => (
        <article key={index}>
          <strong title={source.name}><FileText size={15} aria-hidden="true" /><span>{source.name}</span></strong>
          <small>{[source.pageNumber && "Page " + source.pageNumber, source.section,
            !source.pageNumber && source.line && "Line " + source.line].filter(Boolean).join(" · ")}</small>
          {ready && !ready.has(source.sourceKey) && <small>Source no longer available</small>}
          <blockquote>{source.excerpt}</blockquote>
          {onOpen && <button type="button" disabled={!ready || !ready.has(source.sourceKey)}
            onClick={() => onOpen(files.find(file => file.sourceKey === source.sourceKey).fileId, source)}>
            Open document
          </button>}
        </article>
      ))}
    </details>
  );
}
