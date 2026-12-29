import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { parseSearch } from "../../shared/chatSearch.mjs";
import { mergeMessages, resolveSearchHit, runSearch, searchGuests } from "../src/services/chatSearch.js";

test("guest search and navigation cannot retrieve saved conversations", async () => {
  const saved = { id: "private", title: "Notes", source: "persistent", messages: [] };
  const guest = { id: "temporary", title: "Notes", source: "guest", messages: [] };
  const result = searchGuests([saved, guest], parseSearch({ q: "notes" }));
  assert.deepEqual(result.results.map(c => c.conversationId), ["temporary"]);
  await assert.rejects(resolveSearchHit({ guest: true, current: saved }), /expired/);
  await assert.rejects(resolveSearchHit({ guest: true, current: guest, messageId: "bad" }), /unavailable/);
});

test("a slow cancelled search cannot replace or report an error over a newer result", async () => {
  const seen = [];
  const old = new AbortController();
  const deferred = Promise.withResolvers();
  const record = value => seen.push(value);
  const slow = runSearch(() => deferred.promise, old.signal, record, record);
  old.abort();
  await runSearch(() => "latest", new AbortController().signal, record, record);
  deferred.resolve("old");
  await slow;
  await runSearch(() => Promise.reject(new Error()), old.signal, record, record);
  assert.deepEqual(seen, ["latest"]);
});

test("opens an archived result outside the loaded page on the correct branch and version", async () => {
  const target = { id: "m2", role: "assistant", branchId: "branch", versionGroupId: "turn",
    createdAt: "2026-02-01" };
  const first = { id: "m1", createdAt: "2026-01-01" };
  const hit = await resolveSearchHit({ id: "chat", messageId: "m2" }, {
    get: async id => ({ id, isArchived: true }),
    listMessages: async () => ({ messages: [first] }),
    getMessage: async (id, messageId) => {
      assert.deepEqual([id, messageId], ["chat", "m2"]);
      return target;
    },
  });
  assert.equal(hit.conversation.isArchived, true);
  assert.deepEqual(hit.focus, { id: "chat", messageId: "m2", branchId: "branch", versions: { turn: "m2" } });
  assert.deepEqual(mergeMessages(hit.page.messages, [hit.target], [target]), [first, target]);
  const cached = await resolveSearchHit({ id: "chat", messageId: "m2",
    current: { messagesLoaded: true, messages: [target] } }, {});
  assert.deepEqual(cached.focus, hit.focus);
});

test("matching markup is rendered as escaped text with literal highlights", async t => {
  const vite = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true }, oxc: { jsx: { runtime: "automatic" } },
  });
  t.after(() => vite.close());
  const { Highlight } = await vite.ssrLoadModule("/src/components/chat/ChatSearch.jsx");
  const html = renderToStaticMarkup(createElement(Highlight, { text: "<script>[.*]</script>", term: "[.*]" }));
  assert.match(html, /<mark>\[\.\*\]<\/mark>/);
  assert.doesNotMatch(html, /<script>/);
});
