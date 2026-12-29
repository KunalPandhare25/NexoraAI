import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { createServer } from "vite";

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)("playwright"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}

test("cold worker downloads, file picker, archived and guest exports and auth layouts", {
  skip: !chromium && "Requires Playwright", timeout: 120000,
}, async t => {
  const server = await createServer({
    server: { host: "127.0.0.1", port: 5197 },
    optimizeDeps: { force: true }, cacheDir: "node_modules/.vite-export-test",
    define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") },
    logLevel: "error",
  });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
  page.setDefaultTimeout(15000);
  const origin = server.resolvedUrls.local[0];
  const id = "1".repeat(24);
  let guest = false;
  let historyRequests = 0;
  const title = "Research plan";
  await page.route("**/api/**", route => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(5);
    const archived = url.searchParams.get("isArchived") === "true";
    let data = {};
    if (guest && path === "auth/refresh") return route.fulfill({ status: 401, json: {} });
    if (path === "auth/me") data = { user: { id: "abc", fullName: "Alex Morgan" } };
    if (path === "projects") data = { projects: [], pagination: {} };
    if (path === "conversations") data = { conversations: [{ id: archived ? "4".repeat(24) : id,
      title, isArchived: archived, createdAt: "2026-01-01" }], pagination: {} };
    if (path.endsWith("/messages")) {
      historyRequests++;
      const conversationId = path.split("/")[1];
      data = { messages: [
        { id: "2", role: "user", content: "How should we structure the pilot study?", conversationId },
        { id: "3", role: "assistant", content: "Start with a **small cohort** and define success before recruiting.\n\n1. Choose one task to observe.\n2. Run five sessions.\n3. Compare results and refine the protocol.", status: "complete", conversationId },
      ], pagination: { total: 2, page: 1, hasNextPage: false } };
    }
    if (path === "ai/guest/chat/stream") return route.fulfill({ contentType: "text/event-stream",
      body: 'event: generation-completed\ndata: {"message":{"role":"assistant","content":"Guest answer"}}\n\n' });
    return route.fulfill({ json: { data } });
  });
  async function capture(name) {
    if (!process.env.REFINEMENT_SHOTS) return;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: "../docs/refinements/" + name + ".png", fullPage: true, animations: "disabled" });
  }
  const button = name => page.getByRole("button", { name, exact: true });
  async function open() {
    await page.getByLabel(/^Actions for /).first().click();
    await page.getByRole("menuitem", { name: "Export Chat" }).click();
  }
  async function download(format) {
    await page.getByLabel("File format").selectOption(format);
    const [file] = await Promise.all([page.waitForEvent("download"), button("Save").click()]);
    const bytes = await readFile(await file.path());
    return { name: file.suggestedFilename(), bytes, path: await file.path() };
  }
  await page.goto(origin + "chat");
  await page.locator(".chat-message__plain").waitFor();
  await page.locator(".chat-message__markdown strong").waitFor();
  const completed = await page.locator(".chat-message__markdown strong").elementHandle();
  const composer = page.locator("#chat-message");
  await composer.fill("ac");
  await composer.press("ArrowLeft");
  await composer.press("b");
  assert.equal(await composer.inputValue(), "abc");
  assert.equal(await composer.evaluate(el => el.selectionStart), 2);
  assert.equal(await completed.evaluate(el => el.isConnected), true);
  await composer.fill("");
  await completed.dispose();
  const sizes = await page.evaluate(() => Object.fromEntries(
    ["html", ".chat-message__plain", ".chat-message__markdown p", ".conversation-list__item",
      ".chat-title", "#chat-message", ".sidebar-section-label", ".profile-trigger__name"]
      .map(q => [q, getComputedStyle(document.querySelector(q)).fontSize])));
  t.diagnostic(JSON.stringify(sizes));
  assert.deepEqual(Object.values(sizes), ["16px", "15px", "15px", "14px", "14px", "14px", "12px", "12px"]);
  await capture("workspace");
  const supported = await page.evaluate(() => typeof window.showSaveFilePicker === "function");
  t.diagnostic("Native picker available: " + supported);
  await page.evaluate(() => { window.showSaveFilePicker = undefined; });
  for (const ext of ["pdf", "md", "txt", "json"]) {
    await open();
    assert.equal(await page.getByLabel("File name").inputValue(), title);
    if (ext === "pdf") await capture("export");
    await page.getByLabel("File name").fill("Résumé:test.pdf.md");
    const { name, bytes, path } = await download(ext);
    assert.equal(name, "Résumé-test." + ext);
    if (ext === "pdf") {
      assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
      assert.match(bytes.subarray(-15).toString(), /%%EOF/);
      if (process.env.CHECK_PDF) {
        const { execFileSync } = await import("node:child_process");
        assert.match(execFileSync("pdftotext", [path, "-"]).toString(), /small cohort/);
      }
    } else if (ext === "json") assert.equal(JSON.parse(bytes).messages.length, 2);
    else assert.match(bytes.toString(), /small cohort/);
    t.diagnostic(name + " " + bytes.length + " bytes");
  }
  await open();
  const before = historyRequests;
  await page.evaluate(() => {
    window.showSaveFilePicker = () => { throw new DOMException("Cancelled", "AbortError"); };
  });
  await button("Save").click();
  await page.locator(".chat-export select:enabled").waitFor();
  assert.equal(await page.locator(".chat-export [role=alert]").count(), 0);
  assert.equal(historyRequests, before);
  if (supported) {
    // Substitute only the OS chooser, exercising an actual writable file in isolated browser storage.
    await page.evaluate(() => {
      window.showSaveFilePicker = async ({ suggestedName }) => {
        if (!navigator.userActivation.isActive) throw new Error("Missing activation");
        const directory = await navigator.storage.getDirectory();
        return directory.getFileHandle(suggestedName, { create: true });
      };
    });
    await page.getByLabel("File format").selectOption("txt");
    await button("Save").click();
    await page.locator(".chat-export").waitFor({ state: "hidden" });
    assert.match(await page.evaluate(async () => {
      const directory = await navigator.storage.getDirectory();
      const handle = await directory.getFileHandle("Research-plan.txt");
      return (await handle.getFile()).text();
    }), /small cohort/);
  } else await button("Cancel").click();
  await page.evaluate(() => { window.showSaveFilePicker = undefined; });
  await button("Show archived chats").click();
  await page.locator(".archive-entry").getByText("Export Chat").first().click();
  assert.match((await download("txt")).bytes.toString(), /small cohort/);

  guest = true;
  for (const theme of ["light", "dark"]) {
    await page.evaluate(value => localStorage.setItem("nexora-theme", value), theme);
    for (const route of ["login", "register"]) {
      await page.goto(origin + route);
      await page.locator(".auth-form").waitFor();
      assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
      await capture(route + "-" + theme);
      await page.setViewportSize({ width: 390, height: 844 });
      await capture(route + "-mobile-" + theme);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.locator(".auth-submit").click();
      await page.locator('input[aria-invalid="true"]').first().waitFor();
      await button("Show password").first().click();
      await button("Hide password").first().click();
      await page.setViewportSize({ width: 1366, height: 850 });
    }
  }
  await page.getByText("Continue as guest").click();
  await page.locator("#chat-message").fill("Temporary question");
  await button("Send message").click();
  await page.getByText("Guest answer").first().waitFor();
  await page.evaluate(() => { window.showSaveFilePicker = undefined; });
  const count = historyRequests;
  await open();
  assert.match((await download("txt")).bytes.toString(), /Guest answer/);
  assert.equal(historyRequests, count);
});
