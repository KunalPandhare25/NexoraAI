import { reviewAdmin, checkDownload } from "./adminChecks.js";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { createServer } from "vite";

let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); }
catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("directory filters, export, details, confirmations and themes", {
  skip: !chromium && "Requires Playwright", timeout: 90000,
}, async t => {
  const server = await createServer({
    server: { host: "127.0.0.1", port: 5205 }, logLevel: "error",
    define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") },
  });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1366, height: 1080 } });
  page.setDefaultTimeout(9000);
  const users = ["Alex Morgan", "Noor Ellis", "Dev Shah", "Iris Wang", "Lev Green", "Anya Park", "Sam Hill", "Aria Mills"].map((fullName, i) => ({
    id: String(i), fullName, email: fullName.split(" ")[0].toLowerCase() + "@example.org", role: i ? "user" : "admin",
    isActive: i !== 2, createdAt: new Date(Date.UTC(2026, 8, 21 - i)).toISOString(),
    lastLogin: i === 4 ? null : new Date(Date.UTC(2026, 9, 28 - i, 7, 15)).toISOString(),
  }));
  const user = { ...users[0], fullName: "Synthetic Data" };
  const changes = [];
  let exported, denied = false;
  await page.route("**/api/**", route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    const send = data => route.fulfill({ json: { data } });
    if (pathname === "/api/admin/me") return send({ role: user.role });
    if (pathname === "/api/admin/users") {
      const rows = users.filter(row => row.email.includes(searchParams.get("search") || ""));
      return send({ users: rows, total: 8, enabled: 7, suspended: 1, matched: rows.length, limit: 20 });
    }
    if (pathname.endsWith("/export.csv")) {
      if (denied) return route.fulfill({ status: 403, json: {} });
      exported = searchParams.get("search");
      return route.fulfill({ body: "Full name,Email\r\n1,Zo\u00eb", contentType: "text/csv" });
    }
    if (pathname === "/api/admin/users/1") return send({ user: users[1],
      counts: { conversations: 6, messages: 39, projects: 2, projectFiles: 4, savedMessages: 8, sharedConversations: 1 } });
    if (pathname.startsWith("/api/admin/users/1/")) {
      const data = request.postDataJSON();
      changes.push(data);
      if ("isActive" in data) users[1].isActive = data.isActive;
      return send({});
    }
    return send({ user, projects: [], conversations: [], pagination: {} });
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const menu = button("Actions for noor@example.org");
  await page.goto(server.resolvedUrls.local[0] + "admin/users");
  await menu.waitFor();
  await reviewAdmin(page, "users");
  const shot = async name => {
    await page.evaluate(() => document.fonts.ready);
    if (process.env.DIRECTORY_SHOTS) await page.screenshot({ path: "../docs/admin/users-" + name + ".png", animations: "disabled" });
  };
  for (const theme of ["light", "dark"]) {
    if (await page.locator("html").getAttribute("data-theme") !== theme) await button("Switch to " + theme + " theme").click();
    await page.locator('html[data-theme="' + theme + '"]').waitFor();
    await shot(theme);
  }
  await button("Actions for alex@example.org").click();
  assert.equal(await button("Suspend account").count(), 0);
  await page.keyboard.press("Escape");
  await page.getByLabel("Search accounts").fill("noor");
  await page.getByText(/1 match/).waitFor();
  await checkDownload(page, "users");
  assert.equal(exported, "noor");
  await menu.press("Enter");
  await menu.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.getByText("39", { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText("CSV download started").waitFor({ state: "hidden" });
  await shot("details-mobile");
  await page.keyboard.press("Escape");
  for (const action of ["Suspend account", "Reactivate account", "Revoke sessions"]) {
    await menu.click();
    await button(action).click();
    const confirm = button("Confirm " + action.toLowerCase());
    if (action === "Suspend account") {
      assert.ok(await confirm.isDisabled());
      await page.getByLabel("Suspension reason").fill("Synthetic moderation test");
      await button("Cancel").click();
      assert.equal(changes.length, 0);
      await menu.click();
      await button(action).click();
      await page.getByLabel("Suspension reason").fill("Synthetic moderation test");
    }
    await confirm.click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await menu.waitFor();
  }
  assert.deepEqual(changes, [{ confirmed: true, isActive: false, reason: "Synthetic moderation test" },
    { confirmed: true, isActive: true }, { confirmed: true }]);
  for (const width of [390, 768, 1100]) {
    await page.setViewportSize({ width, height: 840 });
    assert.ok(await page.locator("main").evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  denied = true;
  await button("Export CSV").click();
  await page.getByText("Access denied").waitFor();
  assert.equal(await page.locator(".ud").count(), 0);
});
