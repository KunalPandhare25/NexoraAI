import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import BrandLogo from "../components/common/BrandLogo.jsx";
import MessageMarkdown from "../components/chat/MessageMarkdown.jsx";
import api from "../services/api.js";

export function SharedTranscript({ snapshot }) {
  return (
    <>
      <h1>{snapshot.title}</h1>
      <p>Shared {new Date(snapshot.createdAt).toLocaleString()} · Read only</p>
      {snapshot.messages.map((message, i) => (
        <article key={i}>
          <strong>{message.role === "user" ? "User" : "Nexora AI"}</strong>
          <MessageMarkdown content={message.content} preview />
          {message.attachments?.map((file, index) => (
            <small key={index}>{file.name} · {file.mimeType} · {file.size} bytes</small>
          ))}
        </article>
      ))}
    </>
  );
}

export default function SharedPage() {
  const { token } = useParams();
  const [result, setResult] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      let error = "This link is invalid, expired or revoked.";
      try {
        if (!/^[\w-]{43}$/.test(token || "")) throw Error();
        const response = await fetch(api.defaults.baseURL.replace(/\/$/, "") + "/shares/public/" + token,
          { credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", redirect: "error", signal });
        if (response.status !== 404) error = "Unable to load this chat. Try again shortly.";
        if (!response.ok) throw Error();
        const snapshot = await response.json();
        if (!signal.aborted) setResult({ token, snapshot });
      } catch {
        if (!signal.aborted) setResult({ token, error });
      }
    }
    // Delay until mount is committed so Strict Mode doesn't count a second view.
    const timer = setTimeout(load, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [token]);
  return (
    <main className="shared-page">
      <BrandLogo />
      {!result || result.token !== token ? <p role="status">Loading shared chat…</p>
        : result.error ? <section><h1>Shared chat unavailable</h1><p>{result.error}</p></section>
          : <SharedTranscript snapshot={result.snapshot} />}
    </main>
  );
}
