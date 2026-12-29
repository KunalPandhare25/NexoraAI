import { reviewAdmin } from "./adminChecks.js";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { createServer } from "vite";

let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); }
catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("admin authorization, totals, refresh, themes, responsive layout and profile isolation", {
  skip: !chromium && "Requires Playwright", timeout: 90000,
}, async t => {
  const server = await createServer({
    server: { host: "127.0.0.1", port: 5203 }, logLevel: "error",
    define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") },
  });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
  page.setDefaultTimeout(9000);
  const user = { id: "fixture", fullName: "Synthetic Data", email: "alex@example.org", role: "admin" };
  let status = 200, guest = false, release;
  const ready = new Promise(resolve => { release = resolve; });
  function fixture(url) {
    const custom = url.searchParams.get("range") === "custom";
    const days = custom ? 2 : Number(url.searchParams.get("range"));
    const date = i => new Date(Date.UTC(2026, 2, 30 + i - days)).toISOString().slice(0, 10);
    const daily = Array.from({ length: days }, (_, i) => ({
      date: date(i), users: 2 + (i * 7 % 11), conversations: 12 + i % 6, activeUsers: 8 + i % 7,
      userMessages: 25 + i % 13, aiResponses: 20 + i % 15, projects: i % 5,
      projectFiles: i % 4, savedMessages: i % 7, sharedConversations: i % 3,
    }));
    const current = Object.fromEntries(Object.keys(daily[0]).slice(1).map(k =>
      [k, k === "activeUsers" ? 16 : daily.reduce((sum, row) => sum + row[k], 0)]));
    const previous = { ...current, users: 92, activeUsers: 20, conversations: 390, aiResponses: 850, projects: 21 };
    const changes = Object.fromEntries(Object.keys(current).map(k =>
      [k, previous[k] ? Math.round((current[k] / previous[k] - 1) * 1000) / 10 : null]));
    return { daily, current, previous, changes, generatedAt: "2026-03-30T15:00:00Z",
      period: { current: { start: date(0), end: date(days - 1) },
        previous: { start: date(-days), end: date(-1) } },
      lifetime: { users: 324, enabled: 310, disabled: 14, conversations: 1864, projects: 91,
        messages: 16254, userMessages: 8530, aiResponses: 7693,
        projectFiles: 243, savedMessages: 836, sharedConversations: 76 } };
  }
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname.slice(5);
    if (guest) return route.fulfill({ status: 401, json: {} });
    if (path === "admin/me") return route.fulfill({ status: user.role === "admin" ? 200 : 403, json: { data: { role: user.role } } });
    if (path === "admin/analytics") {
      await ready;
      return route.fulfill({ status, json: { data: fixture(new URL(route.request().url())) } });
    }
    return route.fulfill({ json: { data: { user, projects: [], conversations: [], pagination: {} } } });
  });
  const base = server.resolvedUrls.local[0];
  await page.goto(base + "admin");
  await page.locator(".admin-skeleton").first().waitFor();
  release();
  await page.locator(".analytics-totals").getByText("324").waitFor();
  await page.locator(".analytics-plot svg").nth(5).waitFor();
  await reviewAdmin(page, "overview");
  for (const theme of ["light", "dark"]) {
    if (await page.locator("html").getAttribute("data-theme") !== theme)
      await page.getByLabel("Switch to " + theme + " theme").click();
    await page.locator('html[data-theme="' + theme + '"]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    if (process.env.ADMIN_SHOTS) {
      await page.setViewportSize({ width: 1366, height: 2130 });
      await page.screenshot({ path: "../docs/admin/analytics-" + theme + ".png", animations: "disabled" });
    }
  }
  await page.getByLabel("Reporting period").selectOption("7");
  await page.getByText(/2026-03-23 – 2026-03-29/).waitFor();
  await page.getByLabel("Reporting period").selectOption("custom");
  await page.getByLabel("Start date UTC").fill("2026-03-28");
  await page.getByLabel("End date UTC").fill("2026-03-29");
  await page.getByRole("button", { name: "Refresh" }).click();
  await page.getByText(/2026-03-28 – 2026-03-29/).waitFor();
  await page.getByLabel("Platform analytics").click();
  await page.getByRole("region", { name: "Daily chart values" }).waitFor();
  await page.locator(".analytics-plot svg").nth(5).waitFor();
  await reviewAdmin(page, "analytics");
  await page.getByLabel("Toggle sidebar").click();
  await page.goBack();
  await page.locator(".admin-shell.compact").waitFor();
  await page.goForward();
  await page.locator(".admin-shell.compact").waitFor();
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 800 });
    // Responsive charts update asynchronously after the viewport changes.
    await page.waitForFunction(() => {
      const main = document.querySelector("main");
      return main && main.scrollWidth <= main.clientWidth;
    });
    assert.ok(await page.locator("main").evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.equal(await page.locator(".analytics-plot svg").count(), 6);
  }
  status = 503;
  await page.getByRole("button", { name: "Refresh" }).click();
  await page.getByText(/Could not refresh totals/).waitFor();
  status = 200;
  await page.getByRole("link", { name: "Security & Audit Logs", exact: true }).click();
  await page.getByText(/Security Overview/).waitFor();
  await page.getByLabel("Return to Workspace").click();
  await page.waitForURL("**/chat");
  await page.locator(".profile-trigger").click();
  await page.getByText("Admin Dashboard").click();
  await page.locator(".analytics-totals").getByText("324").waitFor();
  status = 403;
  await page.getByRole("button", { name: "Refresh" }).click();
  await page.getByText("Access denied").waitFor();
  assert.equal(await page.locator(".admin-cards").count(), 0);
  user.role = "user";
  await page.goto(base + "admin/system");
  await page.getByText("Access denied").waitFor();
  await page.getByText("Return to Workspace").click();
  await page.locator(".profile-trigger").click();
  assert.equal(await page.getByText("Admin Dashboard").count(), 0);
  user.role = "admin";
  status = 200;
  await page.goto(base + "admin");
  await page.locator(".admin-shell .profile-trigger").click();
  const logout = page.waitForRequest(req => req.url().endsWith("/auth/logout") && req.method() === "POST");
  await page.getByText("Sign out", { exact: true }).click();
  await logout;
  await page.locator(".admin-shell").waitFor({ state: "detached" });
  guest = true;
  await page.goto(base + "admin");
  await page.waitForURL("**/login");
});
