import { unified } from "unified";
import parse from "remark-parse";
import gfm from "remark-gfm";
import stringify from "remark-stringify";

const markdown = unified().use(parse).use(gfm).use(stringify, {
  fences: true,
  // Keep block HTML classified as a block so adjacent paragraphs stay separate.
  handlers: { html: node => node.value.replaceAll("<", "&lt;").replaceAll(">", "&gt;") },
});
const label = value => markdown.stringify({ type: "root", children: [
  { type: "paragraph", children: [{ type: "text", value }] },
] }).trim();

// Never interpret HTML or fetch external images, files or reference targets.
function sanitize(node) {
  if (node.type === "image" || node.type === "imageReference")
    return { type: "text", value: node.alt || "Image" };
  if (node.url && !/^(https?:\/\/|mailto:)/i.test(node.url)) node.url = "";
  if (node.children) node.children = node.children.map(sanitize);
  return node;
}

function plain(node) {
  if (node.type === "break") return "\n";
  if (node.type === "thematicBreak") return "---";
  if (node.value != null) return node.value;
  const parts = node.children?.map(plain) || [];
  if (node.type === "list") return parts.map((part, i) =>
    (node.ordered ? (node.start + i) + ". " : "- ") + part.replaceAll("\n", "\n  ")).join("\n");
  if (node.type === "link" && node.url && node.url !== parts.join(""))
    return parts.join("") + " (" + node.url + ")";
  if (node.type === "tableRow") return parts.join(" | ");
  return parts.join(["listItem", "blockquote", "table"].includes(node.type) ? "\n" : "");
}

export function blocks(snapshot) {
  const result = [];
  for (const message of snapshot.messages) {
    const heading = (message.role === "user" ? "You" : "Nexora AI") +
      (message.createdAt ? "  ·  " + message.createdAt : "");
    result.push({ type: message.role, text: heading, md: "## " + heading });
    const tree = sanitize(markdown.parse(message.content));
    result.push({ md: markdown.stringify(tree).trimEnd() });
    for (const node of tree.children) {
      if (node.type !== "definition") result.push({ type: node.type, text: plain(node) });
    }
    for (const file of message.attachments || []) {
      const text = ["Attachment: " + file.name, file.mimeType,
        file.size != null && file.size + " bytes"].filter(Boolean).join(" · ");
      result.push({ type: "attachment", text, md: label(text) });
    }
  }
  return result;
}

export async function generateFile(snapshot, format) {
  if (format === "json") return new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
  const date = "Exported " + snapshot.exportedAt;
  const entries = blocks(snapshot);
  if (format === "pdf") {
    const { renderPdf } = await import("./exportPdf.js");
    return renderPdf(snapshot.title, date, entries);
  }
  const md = format === "md";
  const lines = [md ? "# " + label(snapshot.title) : snapshot.title, date,
    ...entries.map(entry => md ? entry.md : entry.text).filter(Boolean)];
  return new Blob([lines.join("\n\n") + "\n"], {
    type: md ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8",
  });
}
