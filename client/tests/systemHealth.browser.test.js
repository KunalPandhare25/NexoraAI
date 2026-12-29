import { reviewAdmin, checkDownload } from "./adminChecks.js";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { createServer } from "vite";
import { interfaceScales } from "../src/services/appearance.js";

let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); }
catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

const startedAt = "2026-12-12T10:00:00Z";
const time = "2026-12-12T12:30:00Z";
const point = {
  time, requests: 41, completed: 40, cancelled: 1, averageMs: 83, medianMs: 61, p95Ms: 157,
  streamAverageMs: 1240, streamMedianMs: 1150, streamP95Ms: 2200,
  "1xx": 0, "2xx": 37, "3xx": 1, "4xx": 2, "5xx": 0,
  serverErrorRate: 0, clientErrorRate: 5, cpuPercent: 12.5, rss: 185597952,
  heapUsed: 62914560, heapTotal: 100663296, heapPercent: 62.5, loopP95Ms: 11.2, pingMs: 23,
};
const health = { time, servedAt: time, interval: 60, days: 7,
  runtime: { ...point, startedAt, uptimeSeconds: 9000, application: "1.0.0", node: "v24.1.0",
    environment: "test", intervalMs: 60000 },
  http: { all: point },
  checks: [
    { service: "api", successes: 40, failures: 0 },
    { service: "mongodb", state: "connected", latency: 23, failures: 0, lastSuccess: time },
    { service: "gemini", samples: 25, minutes: 15, minimum: 5, successes: 24, failures: 1, timeouts: 1,
      limited: 0, latency: 1340, lastSuccess: time, lastFailure: "2026-12-12T12:18:00Z" },
    { service: "authentication", successes: 8, failures: 0 },
    { service: "documents", status: "unknown", checkedAt: null, successes: 0, failures: 0 },
    { service: "analytics", successes: 6, failures: 0 },
  ].map(c => ({ status: "operational", checkedAt: time, ...c })) };
const metrics = { startedAt, page: 1, interval: 60, rows: Array.from({ length: 60 }, (_, i) => {
  const wave = Math.round(Math.sin(i / 4) * 5 + (i % 7));
  return { ...point, time: new Date(Date.parse(time) - i * 60000).toISOString(),
    requests: 41 + wave, completed: 40 + wave, "2xx": 37 + wave, averageMs: 83 + wave,
    medianMs: 61 + wave, p95Ms: 157 + wave * 3, streamAverageMs: 1240 + wave * 14,
    streamP95Ms: 2200 + wave * 40, cpuPercent: 12.5 + wave, heapUsed: point.heapUsed + wave * 1000000,
    loopP95Ms: 11.2 + Math.abs(wave) / 3, pingMs: 23 + wave };
}).filter((_, i) => i < 29 || i > 32) };
const incidents = { startedAt, page: 1, rows: [{ service: "mongodb", severity: "degraded", category: "slow_ping",
  startedAt: "2026-12-12T11:37:00Z", recoveredAt: "2026-12-12T11:44:00Z", state: "resolved" }] };

test("system monitoring themes, pagination controls, polling, visibility, stale state and cleanup", {
  skip: !chromium && "Requires Playwright", timeout: 90000,
}, async t => {
  const server = await createServer({ server: { host: "127.0.0.1", port: 5210 }, logLevel: "error",
    define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") } });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1460, height: 3200 } });
  page.setDefaultTimeout(12000);
  await page.clock.install({ time: new Date(time) });
  const user = { id: "fixture", role: "admin", fullName: "Synthetic Data", email: "mock@example.org" };
  let failure = false, checks = 0, exported, empty = false, hold, release;
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    const send = data => route.fulfill({ json: { data } });
    if (url.pathname.endsWith("/admin/me")) return send({ role: "admin" });
    if (url.pathname.includes("/admin/system/")) {
      const key = url.pathname.split("/").at(-1);
      if (key === "export.csv") {
        exported = url.searchParams.get("hours");
        return route.fulfill({ body: "UTC,requests\r\n1,Zo\u00eb", contentType: "text/csv" });
      }
      if (key === "health") { checks++; if (hold) await hold; }
      if (failure) return route.fulfill({ status: 503, json: {} });
      if (key === "metrics" && empty) return send({ ...metrics, rows: [] });
      return send({ health, metrics, incidents }[key]);
    }
    return send({ user, projects: [], conversations: [], pagination: {} });
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const ready = () => page.getByText(/Last successful refresh/).filter({ hasNotText: "Refreshing" }).waitFor();
  await page.goto(server.resolvedUrls.local[0] + "admin/system");
  await ready();
  await page.locator(".analytics-plot svg").nth(7).waitFor();
  await reviewAdmin(page, "system");
  for (const theme of ["light", "dark"]) {
    if (await page.locator("html").getAttribute("data-theme") !== theme) await button("Switch to " + theme + " theme").click();
    await page.locator('html[data-theme="' + theme + '"]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    if (process.env.SYSTEM_SHOTS) {
      await page.setViewportSize({ width: 1460, height: await page.locator(".admin-body").evaluate(el => el.offsetHeight + 150) });
      await page.screenshot({ path: "../docs/admin/system-synthetic-" + theme + ".png", animations: "disabled" });
    }
  }
  await page.getByLabel("History period").selectOption("6");
  await ready();
  await checkDownload(page, "system");
  assert.equal(exported, "6");
  await page.getByText("View measurement tables").click();
  await page.getByRole("region", { name: "API volume" }).waitFor();
  await page.getByText("View measurement tables").click();
  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 840 });
    for (const scale of interfaceScales) {
      await page.evaluate(value => document.documentElement.style.setProperty("--interface-scale", value + "%"), scale);
      await page.waitForFunction(() => [...document.querySelectorAll(".analytics-plot svg")].every(svg =>
        svg.getBoundingClientRect().width <= svg.closest(".analytics-plot").clientWidth + 1));
      assert.ok(await page.locator("main").evaluate(el => el.scrollWidth <= el.clientWidth), width + " " + scale);
    }
  }
  failure = true;
  await page.getByLabel("History period").selectOption("24");
  await page.getByText(/Refresh failed/).waitFor();
  assert.equal(await page.locator(".analytics-plot").count(),0);
  failure = false;
  await button("Refresh").click();
  await ready();
  await page.getByRole("switch").check();
  await ready();
  const visibility = hidden => page.evaluate(value => {
    Object.defineProperty(document, "hidden", { configurable: true, value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  await visibility(true);
  const before = checks;
  await page.clock.fastForward(125000);
  await page.getByText(/Stale sample/).waitFor();
  assert.equal(checks, before);
  await visibility(false);
  await ready();
  assert.equal(checks, before + 1);
  failure = true;
  await page.clock.fastForward(31000);
  await page.getByText(/Refresh failed/).waitFor();
  failure = false;
  empty = true;
  await button("Refresh").click();
  await page.getByText(/No saved measurements/).waitFor();
  hold = new Promise(resolve => { release = resolve; });
  const pending = page.waitForRequest("**/admin/system/health");
  await page.clock.fastForward(31000);
  await pending;
  await button("Refresh").isDisabled().then(value => assert.equal(value, true));
  await page.getByLabel("Audit Logs").click();
  await page.getByText(/Security Overview/).waitFor();
  release();
  const last = checks;
  await page.clock.fastForward(61000);
  assert.equal(checks, last);
});
