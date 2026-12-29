import { reviewAdmin, checkDownload } from "./adminChecks.js";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { createServer } from "vite";
import { interfaceScales } from "../src/services/appearance.js";

let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); }
catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

function fixture() {
  const daily = Array.from({ length: 30 }, (_, i) => {
    const requests = 48 + (i % 7) * 4 + i;
    const failed = i % 4, cancelled = i % 3;
    return { date: "2026-09-" + String(i + 1).padStart(2, "0"), requests, failed,
      cancelled, successful: requests - failed - cancelled, averageMs: 900 + i % 5 * 40,
      firstTextMs: 201 + i % 6 * 25, timedOut: i % 2, rateLimited: failed - i % 2,
      inputTokens: requests * 180, outputTokens: requests * 92, totalTokens: requests * 272 };
  });
  const total = key => daily.reduce((sum, r) => sum + r[key], 0);
  const current = Object.fromEntries(Object.keys(daily[0]).slice(1).map(k => [k, total(k)]));
  const n = current.requests;
  Object.assign(current, { averageMs: 980, medianMs: 952, p95Ms: 1440, firstTextMs: 264,
    durationSamples: n, firstTextSamples: 1350, guest: 502, authenticated: n - 502, users: 231,
    successRate: +(100 * current.successful / n).toFixed(2), instructions: 801, knowledge: 407, memory: 212,
    provider_rate_limit: current.rateLimited, request_timeout: current.timedOut,
    user_cancellation: current.cancelled, beforeProvider: 0, chat: n - 413, regenerate: 193, edit: 129, insights: 91 });
  for (const key of ["inputTokens", "outputTokens", "totalTokens"]) {
    current[key + "Samples"] = n;
    current[key + "Coverage"] = 100;
  }
  return { current, daily, previous: {}, changes: {}, retentionDays: 180,
    firstRecordedAt: "2026-09-01T00:00:00Z", generatedAt: "2026-10-01T10:40:00Z",
    models: [{ ...current, model: "gemini-demo" }],
    period: { current: { start: "2026-09-01", end: "2026-09-30" }, previous: { start: "2026-08-02", end: "2026-08-31" } } };
}

test("AI usage filters, export, retry, charts, themes and all interface scales", {
  skip: !chromium && "Requires Playwright", timeout: 90000,
}, async t => {
  const server = await createServer({ server: { host: "127.0.0.1", port: 5206 }, logLevel: "error",
    define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") } });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1460, height: 3100 } });
  page.setDefaultTimeout(12000);
  const user = { id: "fixture", role: "admin", fullName: "Synthetic Data", email: "mock@example.org" };
  let last, failure = false;
  await page.route("**/api/**", route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/admin/me")) return route.fulfill({ json: { data: { role: "admin" } } });
    if (url.pathname.includes("/ai-analytics")) {
      last = Object.fromEntries(url.searchParams);
      if (failure) return route.fulfill({ status: 503, json: {} });
      if (url.pathname.endsWith(".csv")) return route.fulfill({ body: "Scope,Label\r\n1,Zo\u00eb", contentType: "text/csv" });
      return route.fulfill({ json: { data: fixture() } });
    }
    return route.fulfill({ json: { data: { user, projects: [], conversations: [], pagination: {} } } });
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const ready = () => page.getByRole("heading", { name: "Model performance" }).waitFor();
  await page.goto(server.resolvedUrls.local[0] + "admin/ai-analytics");
  await ready();
  await page.locator(".analytics-plot svg").nth(9).waitFor();
  await reviewAdmin(page, "ai-analytics");
  for (const theme of ["light", "dark"]) {
    if (await page.locator("html").getAttribute("data-theme") !== theme) await button("Switch to " + theme + " theme").click();
    await page.locator('html[data-theme="' + theme + '"]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    if (process.env.USAGE_SHOTS) {
      await page.setViewportSize({ width: 1460, height: await page.locator(".admin-body").evaluate(el => el.offsetHeight + 140) });
      await page.screenshot({ path: "../docs/admin/ai-usage-synthetic-" + theme + ".png", animations: "disabled" });
    }
  }
  await button("Model").click();
  await page.getByLabel("All models").selectOption("gemini-demo");
  await page.getByLabel("All audiences").selectOption("guest");
  await page.getByLabel("All purposes").selectOption("chat");
  await page.getByLabel("Reporting period").selectOption("custom");
  await page.getByLabel("Start UTC").fill("2026-01-01");
  await page.getByLabel("End UTC").fill("2026-10-01");
  assert.equal(await button("Apply").isDisabled(), true);
  await page.getByLabel("Start UTC").fill("2026-09-01");
  await button("Apply").click();
  await ready();
  await checkDownload(page, "ai-usage");
  assert.deepEqual(last, { range: "custom", start: "2026-09-01", end: "2026-10-01",
    audience: "guest", purpose: "chat", model: "gemini-demo" });
  failure = true;
  await button("Reset").click();
  await page.getByText(/Could not load AI usage/).waitFor();
  failure = false;
  await button("Refresh").click();
  await ready();
  assert.equal(last.range, "30");
  await page.getByText("Daily values and error trends").click();
  await page.getByRole("region", { name: "Daily AI usage" }).waitFor();
  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 840 });
    for (const scale of interfaceScales) {
      await page.evaluate(value => document.documentElement.style.setProperty("--interface-scale", value + "%"), scale);
      await page.waitForFunction(() => [...document.querySelectorAll(".analytics-plot svg")].every(svg =>
        svg.getBoundingClientRect().width <= svg.closest(".analytics-plot").clientWidth + 1));
      assert.ok(await page.locator("main").evaluate(el => el.scrollWidth <= el.clientWidth), width + " " + scale);
    }
  }
});
