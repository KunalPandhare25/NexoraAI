import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("chat and preview keep HTML inert and filter unsafe link protocols", async t => {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => vite.close());
  const { default: Markdown } = await vite.ssrLoadModule("/src/components/chat/MessageMarkdown.jsx");
  for (const preview of [false, true]) {
    const content = '<script>sample</script>\n\n[unsafe](javascript:sample) [安全](https://example.org/)';
    const html = renderToStaticMarkup(createElement(Markdown, { content, preview }));
    assert.doesNotMatch(html, /<script|javascript:/i);
    assert.match(html, /href="https:\/\/example.org\/"/);
    assert.match(html, /rel="noopener noreferrer/);
    assert.match(html, /安全/);
  }
});
