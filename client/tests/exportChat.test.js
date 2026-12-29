import test from "node:test";
import assert from "node:assert/strict";
import { exportSnapshot, fileStem } from "../src/services/exportChat.js";
import { generateFile } from "../src/services/exportFormats.js";

const options = { timestamps: true, attachments: true };
const message = (id, content, extra) => ({ id, role: "user", content, ...extra });
const guest = (messages, settings = options) => exportSnapshot({
  title: "Résumé 日本語 🚀", source: "guest", messages, token: "private",
}, settings, () => assert.fail("Guest export called the API"));

test("private project instructions are excluded from saved-chat exports", async () => {
  const result = await exportSnapshot({ id: "a", title: "Chat", customInstructions: "private guidance" },
    options, async () => ({
      messages: [message("1", "Visible", { role: "assistant", conversationId: "a", customInstructions: "private guidance",
        generationMetadata: { model: "internal model", inputTokens: 456 },
        memorySources: [{ excerpt: "private memory" }],
        sources: [{ name: "guide.pdf", excerpt: "private knowledge" }] })],
      pagination: { page: 1, total: 1, hasNextPage: false },
    }));
  assert.doesNotMatch(JSON.stringify(result), /private guidance|customInstructions|private knowledge|guide.pdf|private memory|memorySources|generationMetadata|internal model|inputTokens/);
});

test("guest JSON allowlists fields and strips paths, secrets and hidden instructions", async () => {
  const input = [message("x", "private", { role: "system" }),
    message("y", "Bearer secret api_key=hidden", {
      createdAt: "2026-01-01", selectedReference: { text: "private" }, internal: "private",
      attachments: [{ name: "C:\\private\\file.txt", size: 123, mimeType: "text/plain", url: "private" }],
    })];
  const json = await (await generateFile(await guest(input), "json")).text();
  assert.doesNotMatch(json, /private|secret|hidden/);
  const data = JSON.parse(json);
  assert.equal(data.schemaVersion, 1);
  assert.equal(data.messages.length, 1);
  assert.equal(data.messages[0].createdAt, "2026-01-01T00:00:00.000Z");
  assert.deepEqual(data.messages[0].attachments, [{ name: "file.txt", size: 123, mimeType: "text/plain" }]);
  assert.deepEqual(Object.keys((await guest(input, {})).messages[0]), ["role", "content"]);
});

for (const isArchived of [false, true]) {
  test("saved chat retrieves every page before selecting branch and version, archived=" + isArchived, async () => {
    const reply = { role: "assistant", versionGroupId: "p" };
    const rows = [message("p", "question"), message("v1", "first", reply),
      message("q", "original"), message("edit", "edited", { parentMessageId: "q", branchId: "b" }),
      message("v2", "last", reply)];
    const snapshot = await exportSnapshot({ id: "chat", isArchived, source: "persistent", messages: [] },
      { branchId: "b", selectedVersions: { p: "v1" } }, async (id, { page }) => ({
        messages: rows.slice((page - 1) * 3, page * 3).map(m => ({ ...m, conversationId: id })),
        pagination: { page, total: 5, hasNextPage: page === 1 },
      }));
    assert.deepEqual(snapshot.messages.map(m => m.content), ["question", "first", "edited"]);
  });
}

test("access denial cannot fall back to cache or produce a partial export", async () => {
  const chat = { id: "a", messages: [message("1", "cached")] };
  await assert.rejects(exportSnapshot(chat, options, async () => { throw Error("404"); }), /404/);
  await assert.rejects(exportSnapshot(chat, options, async () => ({
    messages: [{ conversationId: "b" }], pagination: { page: 1, total: 1 },
  })), /changed/);
  await assert.rejects(guest(Array(5001).fill(message("x", "a"))), /limit/);
});

test("Markdown and text retain Unicode, GFM, links and literal code without active HTML", async () => {
  const code = "const a = '<b>';";
  const chat = await guest([message("a", [
    "# Hello", "", "- café", "", "| a | b |", "|---|---|", "| 1 | 2 |", "",
    "[docs](https://example.org)", "", "```js", code, "```", "", "<script>alert(1)</script>",
    "", "[bad](javascript:alert)", "",
  ].join("\n"))]);
  const md = await (await generateFile(chat, "md")).text();
  const txt = await (await generateFile(chat, "txt")).text();
  for (const content of [md, txt]) {
    assert.ok(content.includes(code));
    assert.match(content, /日本語 🚀/);
    assert.match(content, /https:\/\/example.org/);
  }
  assert.match(md, /```js/);
  assert.match(md, /# Hello\n\n[*-] café\n\n/);
  assert.match(md, /\| a \| b \|/);
  assert.doesNotMatch(md, /<script>|javascript:/);
  assert.doesNotMatch(txt, /```|# Hello/);
});

test("empty chats have headers and long PDFs paginate", async () => {
  const empty = await guest([]);
  for (const format of ["md", "txt", "json"]) {
    assert.ok((await (await generateFile(empty, format)).text()).includes(empty.exportedAt));
  }
  const chat = await guest([message("1", "# Heading\n\n- list\n\n```\n" + "a".repeat(14000) + "\n```")]);
  const pdf = await generateFile(chat, "pdf");
  const bytes = Buffer.from(await pdf.arrayBuffer()).toString("latin1");
  assert.match(bytes, /^%PDF-/);
  assert.ok(bytes.match(/\/Type \/Page\b/g).length > 1);
});

test("download names resist traversal, reserved devices and bidi overrides", () => {
  assert.equal(fileStem("../../CON"), "Nexora-chat");
  assert.equal(fileStem("日本語 / résumé\u202e"), "日本語-résumé");
  assert.equal(fileStem("a".repeat(500)).length, 60);
});
