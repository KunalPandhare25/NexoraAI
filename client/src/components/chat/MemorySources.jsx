import { MessageSquareText } from "lucide-react";
import { useState } from "react";
import useConversations from "../../hooks/useConversations.js";
import api from "../../services/api.js";
import { projectPath } from "../../services/projects.js";

export default function MemorySources({ sources, onOpen, projectId }) {
  const { openSearchResult } = useConversations();
  const [available, setAvailable] = useState(null);
  const [error, setError] = useState("");

  async function check(target) {
    if (projectId !== undefined && projectId !== sources[0].projectId) {
      setAvailable(new Set());
      return;
    }
    setAvailable(null);
    setError("");
    try {
      const references = sources.map(({ conversationId, messageId }) => ({ conversationId, messageId }));
      const { data } = await api.post(projectPath(sources[0].projectId) + "/memory/status", { references });
      const ids = new Set(data.data.available);
      setAvailable(ids);
      if (target && ids.has(target.messageId)) {
        await openSearchResult(target.conversationId, target.messageId, new AbortController().signal);
        onOpen?.();
      }
    } catch {
      setAvailable(new Set());
      setError("Could not verify or open the original messages.");
    }
  }

  return <details className="project-sources" onToggle={event => event.currentTarget.open && check()}>
    <summary>Conversation memory ({sources.length})</summary>
    <small>Previous messages supplied for this reply</small>
    {error && <small role="alert">{error}</small>}
    {sources.map(source => <article key={source.messageId}>
      <strong title={source.title}><MessageSquareText size={15} aria-hidden="true" /><span>{source.title}</span></strong>
      <small>{source.role === "user" ? "User message" : "AI response"}{source.date && " · " + new Date(source.date).toLocaleString()}</small>
      <blockquote>{source.excerpt}</blockquote>
      <button type="button" disabled={!available?.has(source.messageId)} onClick={() => check(source)}>
        {!available ? "Checking availability..." : available.has(source.messageId) ? "Open original message" : "Source unavailable"}
      </button>
    </article>)}
  </details>;
}
