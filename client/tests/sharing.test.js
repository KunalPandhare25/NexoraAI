import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("public transcript is read-only and link creation requires privacy confirmation", async t => {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    appType: "custom",
  });
  t.after(() => vite.close());
  const { SharedTranscript } = await vite.ssrLoadModule("/src/pages/SharedPage.jsx");
  const { Review } = await vite.ssrLoadModule("/src/components/chat/ShareDialog.jsx");
  const snapshot = {
    title: "A shared chat", createdAt: new Date().toISOString(), account: "private",
    messages: [
      { role: "user", content: "**question**", bookmarkNote: "private" },
      { role: "assistant", content: "answer [bad](javascript:alert) ![image](https://tracker.test) <script>alert(1)</script>" },
    ],
  };
  const html = renderToStaticMarkup(createElement(SharedTranscript, { snapshot }));
  assert.match(html, /Read only/);
  assert.match(html, /<strong>question<\/strong>/);
  assert.ok(html.indexOf("question") < html.indexOf("answer"));
  assert.doesNotMatch(html, /private|<button|<img|<script|javascript:|tracker.test|Regenerate|Settings/);
  const review = confirmed => renderToStaticMarkup(createElement(Review, {
    preview: snapshot, confirmed, busy: false, days: "7", setDays() {}, setConfirmed() {},
  }));
  assert.match(review(false), /Anyone with this link/);
  assert.match(review(false), /disabled=""[^>]*><span>Create link/);
  assert.doesNotMatch(review(true), /disabled=""[^>]*><span>Create link/);
});
