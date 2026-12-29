import { Children, memo, Suspense, isValidElement, lazy } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const CodeBlock = lazy(() => import("./CodeBlock.jsx"));

function MessageMarkdown({ content, preview = false }) {
  return (
    <div className="chat-message__markdown">
      <ReactMarkdown
        components={{
          a: ({ href, children, title }) => href
            ? <a href={href} title={title} rel="noopener noreferrer">{children}</a>
            : <span>{children}</span>,
          ...(preview && {
            img: ({ alt }) => <span>{alt || "Image"}</span>,
            a: ({ href, children }) => /^https?:\/\//i.test(href || "")
              ? <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>
              : <span>{children}</span>,
          }),
          pre: ({ children }) => {
            const codeNode = Children.toArray(
              children,
            ).find(
              (child) =>
                isValidElement(child) &&
                child.type === "code",
            );
            if (!codeNode) return <pre>{children}</pre>;
            const code = String(
              codeNode.props.children ?? "",
            ).replace(/\n$/, "");
            const language =
              /language-([\w+#.-]+)/i.exec(
                codeNode.props.className || "",
              )?.[1] || "";
            return (
              <Suspense
                fallback={
                  <pre className="chat-code-block__fallback">
                    <code>{code}</code>
                  </pre>
                }
              >
                <CodeBlock
                  code={code}
                  language={language}
                />
              </Suspense>
            );
          },
        }}
        remarkPlugins={[remarkGfm]}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export default memo(MessageMarkdown);
