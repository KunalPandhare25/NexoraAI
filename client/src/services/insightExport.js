import { clean } from "../../../shared/snapshotText.mjs";
import { fileStem } from "./exportChat.js";

const safe = text => clean(text)
  .replace(/\b(password|authorization|cookie|client[_-]?secret|csrf[_-]?token)["']?\s*[:=]\s*[^\r\n]+/gi, "[redacted]")
  .replace(/\b(?:https?|mongodb(?:\+srv)?|postgres(?:ql)?):\/\/[^\s/]+@[^\s)]+/gi, "[removed]")
  .replace(/\b(?:[a-f0-9]{24}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\b/gi, "[removed]");

export function exportInsights(data, format) {
  const snapshot = {
    summary: safe(data.summary), keyTopics: data.keyTopics.map(safe),
    keyDecisions: data.keyDecisions.map(item => safe(item.text)),
    actionItems: data.actionItems.map(item => ({
      title: safe(item.title), description: safe(item.description), status: item.status,
      priority: item.priority, completedAt: item.completedAt || null, retained: Boolean(item.retained),
    })),
    unresolvedQuestions: data.unresolvedQuestions.map(safe),
    importantInformation: data.importantInformation.map(item => safe(item.text)),
  };
  if (format === "json") return JSON.stringify(snapshot, null, 2);
  const md = format === "md";
  const text = value => md ? value.replace(/([\\`*_{}[\]()<>#!|])/g, "\\$1") : value;
  const lines = [(md ? "# " : "") + "Nexora Insights", "", text(snapshot.summary)];
  for (const [heading, items] of [
    ["Key topics", snapshot.keyTopics], ["Decisions", snapshot.keyDecisions],
    ["Action items", snapshot.actionItems.map(item => item.title + " (" + item.status + ", " +
      item.priority + (item.retained ? ", retained" : "") + ")" + (item.description ? " ? " + item.description : ""))],
    ["Unresolved questions", snapshot.unresolvedQuestions], ["Important information", snapshot.importantInformation],
  ]) {
    if (items.length) lines.push("", (md ? "## " : "") + heading, ...items.map(item => "- " + text(item)));
  }
  return lines.join("\n");
}

export function downloadInsights(data, format, title) {
  const mime = { md: "text/markdown", txt: "text/plain", json: "application/json" };
  const link = document.createElement("a");
  link.download = fileStem(safe(title)) + "-insights." + format;
  link.href = URL.createObjectURL(new Blob([exportInsights(data, format)], { type: mime[format] + ";charset=utf-8" }));
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  link.click();
}
