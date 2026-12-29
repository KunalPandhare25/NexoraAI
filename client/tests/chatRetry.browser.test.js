import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { createServer } from "vite";

let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); }
catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("chat failures show a reason and retry the same turn once", {
  skip: !chromium && "Requires Playwright", timeout: 90000,
}, async t => {
  const vite = await createServer({
    server: { host: "127.0.0.1", port: 5327 },
    define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") },
    logLevel: "error",
  });
  await vite.listen();
  t.after(() => vite.close());
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  t.after(() => browser.close());
  for (const [status, reason] of [
    [429, /request limit/i], [503, /temporarily unavailable/i],
    [504, /too long/i], [0, /check your connection/i],
  ]) {
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    const requests = [];
    await page.route("**/api/**", route => {
      if (!route.request().url().includes("/ai/")) return route.fulfill({ status: 401, json: {} });
      requests.push(route.request().postDataJSON());
      if (requests.length === 1) return status ? route.fulfill({ status, json: {} }) : route.abort();
      return route.fulfill({
        contentType: "text/event-stream",
        body: 'event: text-delta\ndata: {"text":"Recovered"}\n\nevent: generation-completed\ndata: {"text":"Recovered"}\n\n',
      });
    });
    await page.goto(vite.resolvedUrls.local[0] + "chat");
    await page.locator(".chat-composer textarea").fill("Synthetic question");
    await page.getByLabel("Send message", { exact: true }).click();
    const alert = page.getByRole("alert").filter({ hasText: reason });
    await alert.getByRole("button", { name: "Retry" }).click();
    await page.getByText("Recovered", { exact: true }).first().waitFor();
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[1], requests[0]);
    assert.equal(await page.getByText("Synthetic question", { exact: true }).count(), 1);
    await page.close();
  }
});
