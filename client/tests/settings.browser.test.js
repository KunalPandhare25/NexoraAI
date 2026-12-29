import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { createServer } from "vite";
import { interfaceScales } from "../src/services/appearance.js";

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)("playwright"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}

test("settings navigation, account, appearance controls and shared link management", {
  skip: !chromium && "Requires Playwright", timeout: 90000,
}, async t => {
  const server = await createServer({
    server: { host: "127.0.0.1", port: 5199 }, logLevel: "error",
    define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") },
  });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
  page.setDefaultTimeout(7000);
  const user = { id: "private-id", fullName: "Alex Morgan", email: "alex@example.org" };
  const links = ["Research plan", "Product design review", "Team retrospective", "Pilot study"].map((title, i) => ({
    title, id: "link-" + i, conversationId: "chat-" + i, createdAt: "2026-03-12", viewCount: [12, 1, 8, 4][i],
    expiresAt: i === 1 ? null : i === 2 ? "2026-03-19" : "2027-03-12",
    status: ["Active", "Revoked", "Expired", "Active"][i],
  }));
  let loggedOut = false;
  let published;
  await page.route("**/api/**", route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.slice(5);
    if (path === "auth/logout") loggedOut = true;
    if (path === "shares/preview") return route.fulfill({ json: { title: links[0].title,
      digest: "review", messages: [{ role: "user", content: "Pilot goals" }] } });
    if (path === "shares" && request.method() === "POST") {
      published = request.postDataJSON();
      return route.fulfill({ json: { token: "test-share" } });
    }
    if (path === "shares") {
      const first = url.searchParams.get("page") === "1";
      return route.fulfill({ json: { links: first ? links.slice(0, 3) : links.slice(3), hasNextPage: first } });
    }
    if (path === "shares/link-0" && request.method() === "DELETE") links[0].status = "Revoked";
    return route.fulfill({ json: { data: { user, projects: [], conversations: [], pagination: {} } } });
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const nav = page.getByRole("navigation", { name: "Settings categories" });
  const category = async (id, name) => {
    const picker = nav.getByRole("combobox");
    if (await picker.isVisible()) await picker.selectOption(id);
    else await nav.getByRole("link", { name, exact: true }).press("Enter");
    await page.getByRole("heading", { name, exact: true }).waitFor();
  };
  async function capture(name) {
    if (!process.env.SETTINGS_SHOTS) return;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: "../docs/settings/" + name + ".png", animations: "disabled", fullPage: true });
  }
  await page.goto(server.resolvedUrls.local[0] + "settings");
  await page.getByText(user.email, { exact: true }).first().waitFor();
  assert.ok(!(await page.locator("main").innerText()).includes(user.id));
  await capture("account-light");
  await button("Sign out").click();
  await button("Stay signed in").click();
  assert.equal(loggedOut, false);
  await category("privacy", "Privacy and Data");
  await page.getByText("Manage shared links").click();
  await button("Revoke").waitFor();
  await capture("links-light");
  await button("Next").click();
  await page.getByText("Pilot study").waitFor();
  await button("Previous").click();
  await button("New link").first().click();
  await page.getByRole("checkbox").check();
  await button("Create link").click();
  await button("Done").click();
  assert.equal(published.confirmed, true);
  assert.equal(published.conversationId, "chat-0");
  await button("Revoke").click();
  await page.keyboard.press("Escape");
  assert.equal(links[0].status, "Active");
  await button("Revoke").click();
  await button("Revoke link").click();
  await page.locator(".link-details").first().getByText("Revoked").waitFor();
  await category("appearance", "Appearance");
  const scale = page.getByLabel("Interface scale", { exact: true });
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).check();
    await page.reload();
    await page.getByRole("radio", { name: theme }).waitFor();
    assert.equal(await page.locator("html").getAttribute("data-theme"), theme.toLowerCase());
    await capture("appearance-" + theme.toLowerCase());
  }
  await button("Decrease interface scale").click();
  assert.ok(await button("Decrease interface scale").isDisabled());
  for (const value of interfaceScales) {
    if (value !== 90) await button("Increase interface scale").click();
    assert.equal(await scale.inputValue(), String(value));
    for (const width of [1366, 850, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 850 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        "overflow at " + width + " and " + value);
      if (value === 100 && width === 390) await capture("appearance-mobile-dark");
    }
  }
  assert.ok(await button("Increase interface scale").isDisabled());
  await category("links", "Shared Links");
  await page.locator(".link-details").first().waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 390, height: 850 });
  await category("appearance", "Appearance");
  await scale.selectOption("100");
  await category("links", "Shared Links");
  await page.locator(".link-details").first().waitFor();
  await capture("links-mobile-dark");
  await category("security", "Security");
  await button("Sign out").click();
  await page.locator(".auth-signout").click();
  await page.waitForURL("**/chat");
  assert.ok(loggedOut);
});
