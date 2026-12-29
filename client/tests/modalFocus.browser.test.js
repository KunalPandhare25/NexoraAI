import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "vite";

// Run with Playwright available locally or via NODE_PATH. Set BROWSER_CHANNEL
// to msedge or chrome to use an installed browser instead of bundled Chromium.
const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}

test("controlled edits keep focus, caret and keyboard navigation across dialogs", {
  skip: !chromium && "Requires Playwright",
  timeout: 60000,
}, async t => {
  const { output } = await build({
    build: { write: false }, logLevel: "error",
    define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") },
  });
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  page.setDefaultTimeout(7000);
  const origin = "https://nexora.test";
  const project = { id: "project", name: "Design", description: "Plans", color: "blue", icon: "book" };
  const chat = { id: "chat", title: "Example", createdAt: "2026-01-01", isArchived: false };
  const responses = {
    "/auth/csrf": {}, "/auth/refresh": {},
    "/auth/me": { user: { id: "user", fullName: "Test User", email: "test@example.com" } },
    "/projects": { projects: [project], pagination: {} },
    "/conversations": { conversations: [chat], pagination: {} },
    "/conversations/chat/messages": { messages: [], pagination: {} },
    "/bookmarks": { items: [{ ...chat, role: "user", content: "Example", note: "Draft" }], total: 1 },
  };
  const pending = Promise.withResolvers();
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith("/api/")) {
      const name = url.pathname === "/saved" ? "index.html" : url.pathname.slice(1);
      const asset = output.find(file => file.fileName === name);
      if (!asset) return route.abort();
      if (name.endsWith(".woff2")) {
        return route.fulfill({ body: Buffer.from(asset.source), contentType: "font/woff2" });
      }
      const contentType = name.endsWith(".js") ? "text/javascript" : name.endsWith(".css") ? "text/css" : "text/html";
      return route.fulfill({ body: asset.code ?? asset.source, contentType });
    }
    const path = url.pathname.slice(4);
    if (path === "/projects" && route.request().method() === "POST") {
      await pending.promise;
      return route.fulfill({ status: 409, json: { message: "Duplicate name" } });
    }
    if (path === "/shares/preview") return route.fulfill({ json: { ...chat, messages: [] } });
    return route.fulfill({ json: { data: responses[path] } });
  });

  await page.goto(origin + "/saved");
  const button = name => page.getByRole("button", { name, exact: true });
  const modal = page.getByRole("dialog");
  const press = key => page.keyboard.press(key);
  const focused = async field => assert.ok(await field.evaluate(el => el === document.activeElement));
  async function edit(field, text) {
    await field.click();
    await press("ControlOrMeta+a");
    await page.keyboard.type(text);
    await focused(field);
    assert.equal(await field.inputValue(), text);
    await press("ArrowLeft");
    await press("ArrowLeft");
    await press("Backspace");
    await page.keyboard.type("XY");
    await focused(field);
    assert.equal(await field.inputValue(), text.slice(0, -3) + "XY" + text.slice(-2));
    assert.deepEqual(await field.evaluate(el => [el.selectionStart, el.selectionEnd]), [text.length - 1, text.length - 1]);
  }
  async function escape() {
    await press("Escape");
    await modal.waitFor({ state: "hidden" });
  }

  const trigger = button("Create project");
  await button("Project actions for Design").waitFor();
  await trigger.click();
  const name = modal.getByLabel("Project name");
  const description = modal.getByLabel("Description (optional)");
  await edit(name, "Product research and design");
  await press("Tab");
  await focused(description);
  await edit(description, "Plan the first interview. Review the notes. Prepare a prototype.");
  await press("Shift+Tab");
  await focused(name);
  await escape();
  await focused(trigger);

  await trigger.click();
  await name.fill("Duplicate");
  await button("Create").click();
  await modal.locator('button[type="submit"]:disabled').waitFor();
  await press("Escape");
  assert.ok(await modal.isVisible());
  await button("Close dialog").click();
  assert.ok(await modal.isVisible());
  pending.resolve();
  await modal.getByRole("alert").waitFor();
  await escape();
  await focused(trigger);

  await button("Project actions for Design").click();
  await button("Edit project").click();
  await edit(name, "Updated design");
  await edit(description, "First sentence. Second sentence.");
  await button("Close dialog").click();
  await modal.waitFor({ state: "hidden" });

  async function action(label) {
    await button("Actions for Example").click();
    await page.getByRole("menuitem", { name: label, exact: true }).click();
    await modal.waitFor();
  }
  await action("Rename");
  await edit(modal.getByLabel("Conversation title"), "Revised conversation");
  await page.locator(".modal-backdrop").click({ position: { x: 4, y: 4 } });
  await modal.waitFor({ state: "hidden" });

  await action("Export Chat");
  const format = modal.getByRole("combobox");
  await format.focus();
  await format.selectOption("md");
  await focused(format);
  await escape();
  await action("Share Chat");
  const expiration = modal.getByRole("combobox");
  await expiration.focus();
  await press("ArrowDown");
  await focused(expiration);
  const confirmation = modal.getByRole("checkbox");
  await confirmation.click();
  await focused(confirmation);
  await escape();

  await button("Edit note").click();
  await edit(page.getByLabel("Personal note"), "Keep this note. Add context.");
});
