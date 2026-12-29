import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Light as SyntaxHighlighter } from "react-syntax-highlighter";
import bash from "react-syntax-highlighter/dist/esm/languages/hljs/bash";
import c from "react-syntax-highlighter/dist/esm/languages/hljs/c";
import cpp from "react-syntax-highlighter/dist/esm/languages/hljs/cpp";
import css from "react-syntax-highlighter/dist/esm/languages/hljs/css";
import go from "react-syntax-highlighter/dist/esm/languages/hljs/go";
import java from "react-syntax-highlighter/dist/esm/languages/hljs/java";
import javascript from "react-syntax-highlighter/dist/esm/languages/hljs/javascript";
import json from "react-syntax-highlighter/dist/esm/languages/hljs/json";
import markdown from "react-syntax-highlighter/dist/esm/languages/hljs/markdown";
import python from "react-syntax-highlighter/dist/esm/languages/hljs/python";
import rust from "react-syntax-highlighter/dist/esm/languages/hljs/rust";
import sql from "react-syntax-highlighter/dist/esm/languages/hljs/sql";
import typescript from "react-syntax-highlighter/dist/esm/languages/hljs/typescript";
import xml from "react-syntax-highlighter/dist/esm/languages/hljs/xml";
import yaml from "react-syntax-highlighter/dist/esm/languages/hljs/yaml";
import atomOneDark from "react-syntax-highlighter/dist/esm/styles/hljs/atom-one-dark";
import atomOneLight from "react-syntax-highlighter/dist/esm/styles/hljs/atom-one-light";
import useTheme from "../../hooks/useTheme.js";

const languageGrammars = {
  bash,
  c,
  cpp,
  css,
  go,
  java,
  javascript,
  json,
  markdown,
  python,
  rust,
  sql,
  typescript,
  xml,
  yaml,
};

const languageAliases = {
  html: "xml",
  js: "javascript",
  jsx: "javascript",
  sh: "bash",
  shell: "bash",
  ts: "typescript",
  tsx: "typescript",
  yml: "yaml",
};

Object.entries(languageGrammars).forEach(([name, grammar]) => {
  SyntaxHighlighter.registerLanguage(name, grammar);
});

const CodeBlock = ({ code, language = "" }) => {
  const { theme } = useTheme();
  const [copyStatus, setCopyStatus] = useState("");
  const timeoutRef = useRef(null);
  const normalizedLanguage = languageAliases[language.toLowerCase()] || language.toLowerCase();
  const grammar = Object.hasOwn(languageGrammars, normalizedLanguage)
    ? normalizedLanguage
    : null;

  useEffect(
    () => () => {
      window.clearTimeout(timeoutRef.current);
    },
    [],
  );

  const copyCode = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(code);
      setCopyStatus("Code copied");
    } catch {
      setCopyStatus("Copy failed");
    }

    window.clearTimeout(timeoutRef.current);
    timeoutRef.current = window.setTimeout(() => setCopyStatus(""), 1600);
  };

  return (
    <div className="chat-code-block">
      <div className="chat-code-block__toolbar">
        <span>{language || "Code"}</span>
        <button
          aria-label="Copy code"
          onClick={copyCode}
          type="button"
        >
          {copyStatus === "Code copied" ? (
            <Check aria-hidden="true" size={13} />
          ) : (
            <Copy aria-hidden="true" size={13} />
          )}
          <span aria-live="polite">{copyStatus || "Copy code"}</span>
        </button>
      </div>
      {grammar ? (
        <SyntaxHighlighter
          className="chat-code-block__source"
          customStyle={{
            margin: 0,
            padding: "14px 16px",
            background: "transparent",
            fontSize: "var(--type-code)",
            fontFamily: "var(--font-mono)",
            lineHeight: 1.65,
          }}
          language={grammar}
          style={theme === "dark" ? atomOneDark : atomOneLight}
          wrapLongLines={false}
        >
          {code}
        </SyntaxHighlighter>
      ) : (
        <pre className="chat-code-block__plain">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
};

export default CodeBlock;
