import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

test("renders common Markdown and GFM structures without raw HTML", () => {
  const markdown = [
    "# Heading",
    "",
    "A **bold** and *italic* paragraph with `inline code`.",
    "",
    "1. First item",
    "2. Second item",
    "",
    "- Bullet",
    "",
    "> A blockquote",
    "",
    "```js",
    "const answer = 42;",
    "```",
    "",
    "| Topic | Status |",
    "| --- | --- |",
    "| UI | Ready |",
    "",
    "<img src=x onerror=alert(1)>",
  ].join("\n");
  const html = renderToStaticMarkup(
    createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, markdown),
  );

  for (const tag of [
    "<h1>",
    "<strong>",
    "<em>",
    "<ol>",
    "<ul>",
    "<blockquote>",
    "<pre>",
    "<code>",
    "<table>",
  ]) {
    assert.ok(html.includes(tag), `expected rendered output to contain ${tag}`);
  }
  assert.doesNotMatch(html, /<img\b|<script\b/i);
  assert.ok(html.includes("&lt;img"));
});
