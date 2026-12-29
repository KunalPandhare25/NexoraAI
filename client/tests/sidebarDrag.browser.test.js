import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "vite";

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}

const origin = "https://nexora.test";
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function setup(browser, output, width, theme, sample = false) {
  const touch = width < 1000;
  const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: touch, isMobile: touch });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  await page.addInitScript(value => { if (!localStorage.getItem("nexora-theme")) localStorage.setItem("nexora-theme", value); }, theme);
  const projects = ["alpha", "beta"].map(id => ({ id, name: id, color: "blue", icon: "folder" }));
  const chats = Array.from({ length: 36 }, (_, n) => ({
    id: String(n), title: "Chat " + n, isPinned: !n, isArchived: false, projectId: null, createdAt: "2026-01-01",
  }));
  const state = { moves: [], errors, chats };
  if (sample) {
    projects[0].name = "Field research";
    projects[0].description = "Interview planning, pilot findings and next steps for the research team.";
    projects[1].name = "Product design";
    chats.splice(6);
    ["Research questions", "Pilot study findings", "Interview guide", "Release checklist",
      "Design review", "Workshop agenda"].forEach((title, i) => { chats[i].title = title; });
  }
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith("/api/")) {
      const name = request.isNavigationRequest() ? "index.html" : url.pathname.slice(1);
      const asset = output.find(file => file.fileName === name);
      if (!asset) return route.abort();
      if (name.endsWith(".woff2")) {
        return route.fulfill({ body: Buffer.from(asset.source), contentType: "font/woff2" });
      }
      const contentType = name.endsWith(".js") ? "text/javascript" : name.endsWith(".css") ? "text/css" : "text/html";
      return route.fulfill({ body: asset.code ?? asset.source, contentType });
    }
    const path = url.pathname.slice(5);
    const [, id] = path.split("/");
    const send = data => route.fulfill({ json: { data } });
    if (path === "shares") return route.fulfill({ json: { links: [], pagination: {} } });
    if (path === "auth/me") return send({ user: { id: "user", fullName: "Test User", email: "test@example.org" } });
    if (path === "projects" && request.method() === "POST") {
      const project = { id: "new", ...request.postDataJSON() };
      projects.push(project);
      return send({ project });
    }
    if (path === "projects/new" && request.method() === "PATCH") {
      const project = projects.find(item => item.id === "new");
      Object.assign(project, request.postDataJSON());
      return send({ project });
    }
    if (path === "projects/new" && request.method() === "DELETE") {
      projects.splice(projects.findIndex(item => item.id === "new"), 1);
      return send({});
    }
    if (path === "projects") return send({ projects, pagination: {} });
    if (path === "projects/alpha/search") {
      const body = request.postDataJSON();
      state.search = body;
      if (body.q === "slow") {
        await wait(850);
        return send({ results: [], pagination: { total: 0 } });
      }
      const common = { date: "2026-01-01", preview: "Lumen", title: "Chat 1" };
      const hits = [
        { ...common, type: "knowledge", id: "chunk", title: "guide.txt", fileId: "file", chunkIndex: 7, pageNumber: 4 },
        { ...common, type: "messages", id: "answer", role: "assistant", conversationId: "1", messageId: "answer" },
        { ...common, type: "bookmarks", id: "mark", conversationId: "1", messageId: "answer", note: "My private note" },
      ].filter(hit => body.type === "all" || body.type === hit.type);
      return send({ results: hits, pagination: { page: 1, total: hits.length }, truncated: true });
    }
    if (path === "conversations/search") return send({ results: [], pagination: { total: 0 } });
    if (path === "projects/alpha/files") {
      if (request.method() === "POST") {
        if (state.projectFile) return route.fulfill({ status: 409, json: { message: "This file is already in the project." } });
        await state.indexing.promise;
        state.projectFile = { id: "file", originalName: "guide.txt", size: 18,
          status: "ready", mimeType: "text/plain", chunkCount: 1 };
        return send({ file: state.projectFile });
      }
      return send({ files: state.projectFile ? [state.projectFile] : [], total: state.projectFile ? 1 : 0 });
    }
    if (path === "projects/alpha/files/file") {
      if (request.method() === "DELETE") { state.projectFile = null; return send({}); }
      if (url.searchParams.has("chunkIndex")) state.chunk = url.searchParams.get("chunkIndex");
      return send({ file: { ...state.projectFile, preview: "<script>bad()</script> Lumen" } });
    }
    if (path === "projects/sources/status") return send({ available: state.projectFile ? ["reference"] : [] });
    if (path === "projects/alpha/memory/status") return send({ available: state.availableMemory || [] });
    if (path === "projects/alpha/memory") {
      state.memory = request.postDataJSON();
      return send(state.memory);
    }
    if (path === "projects/alpha/instructions" && request.method() === "PATCH") {
      if (state.rejectSettings) return route.fulfill({ status: 500, json: {} });
      state.settings = request.postDataJSON();
      return send(state.settings);
    }
    if (projects.some(project => path === "projects/" + project.id))
      return send({ project: { ...projects.find(p => p.id === id),
        ...(id === "alpha" && state.settings),
        conversationCount: chats.filter(chat => chat.projectId === id).length } });
    if (path === "conversations/0/context-options") return send({
      projectId: "alpha", options: { useProjectInstructions: true, useProjectKnowledge: true, useProjectMemory: true },
      files: [{ sourceKey: "reference", fileId: "file" }],
    });
    if (path === "ai/chat/stream" && state.lens) {
      state.request = request.postDataJSON();
      const message = { id: "new-answer", content: "Revised answer", role: "assistant", status: "complete",
        versionGroupId: "prompt", parentMessageId: "prompt", version: 2, createdAt: "2026-01-03",
        generationMetadata: { ...state.lens, memoryPassageCount: 0 } };
      return route.fulfill({ contentType: "text/event-stream",
        body: "event: generation-completed\ndata: " + JSON.stringify({ message }) + "\n\n" });
    }
    if (path === "ai/chat/stream") {
      await state.stream.promise;
      return route.fulfill({ contentType: "text/event-stream",
        body: 'event: generation-completed\ndata: {"message":{"id":"answer","role":"assistant","content":"Finished after moving"}}\n\n' });
    }
    if (path.startsWith("projects/")) {
      const query = (url.searchParams.get("search") || "").toLowerCase();
      const archived = url.searchParams.get("isArchived") === "true";
      return send({ conversations: chats.filter(c => c.projectId === id && c.isArchived === archived &&
        c.title.toLowerCase().includes(query)), pagination: {} });
    }
    if (path === "conversations" && request.method() === "POST") {
      const conversation = { ...chats[1], id: String(chats.length), ...request.postDataJSON() };
      chats.push(conversation);
      return send({ conversation });
    }
    if (path === "conversations" && url.searchParams.get("isArchived") === "true") {
      return send({ conversations: [{ ...chats[1], id: "past", title: "Archived example",
        isArchived: true, archivedAt: "2026-01-05" }], pagination: {} });
    }
    if (path === "conversations")
      return send({ conversations: chats.filter(c => !c.projectId || c.isPinned), pagination: {} });
    if (path.endsWith("/project")) {
      const { projectId } = request.postDataJSON();
      state.moves.push([id, projectId]);
      if (state.failure) {
        await state.failure.promise;
        return route.fulfill({ status: 500, json: { message: "Move rejected" } });
      }
      chats[id].projectId = projectId;
      return send({ conversation: chats[id] });
    }
    if (path === "conversations/1/insights") {
      if (request.method() === "POST") {
        state.selection = request.postDataJSON();
        state.insight = { summary: "Lumen launch", keyTopics: ["Design"], keyDecisions: [],
          unresolvedQuestions: ["Which room?"], importantInformation: [], generatedAt: "2026-01-02",
          actionItems: [{ id: "item", title: "Prepare slides", description: "Draft deck",
            priority: "high", status: "pending", sourceMessageIds: ["prompt"] }] };
      }
      if (request.method() === "DELETE") state.insight = null;
      return send({ insight: state.insight || null });
    }
    if (path === "conversations/1/insights/items/item") {
      const item = state.insight.actionItems[0];
      item.status = request.postDataJSON().status;
      return send({ item });
    }
    if (path === "conversations/1/messages/prompt") return send({ message: state.messages[0] });
    if (path.endsWith("/messages")) return send({ messages: state.messages || [], pagination: {} });
    if (path === "bookmarks" && request.method() === "POST") return send({ id: "saved" });
    if (path === "bookmarks") return send({ items: [], total: 0 });
    return send({});
  });
  await page.goto(origin + "/saved");
  if (width <= 800) {
    await page.getByLabel("Open navigation").tap();
    await page.waitForFunction(() => document.querySelector(".app-sidebar").getBoundingClientRect().left === 0);
  }
  const row = n => page.locator('.conversation-list__item[title="Chat ' + n + '"]');
  const folder = id => page.locator('[data-target="' + id + '"] .project-row');
  const general = page.locator(".conversation-history__heading");
  const history = page.locator(".conversation-history");
  const preview = page.locator(".chat-floating");
  await folder("alpha").waitFor();
  await (sample ? page.getByTitle("Pilot study findings") : row(1)).waitFor();
  assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
  const fonts = await page.evaluate(async () => {
    const faces = await Promise.all(["Inter", "JetBrains Mono"].map(
      name => document.fonts.load('14px "' + name + '"'),
    ));
    return faces.map(matches => matches[0]?.status);
  });
  assert.deepEqual(fonts, ["loaded", "loaded"]);
  return { page, row, folder, general, history, preview, state };
}

async function manage(page, name) {
  const menu = page.getByRole("button", { name: "Manage project", exact: true });
  await menu.click();
  await page.locator(".project-tools").getByRole("button", { name }).click();
}

async function capture(page, name, theme) {
  if (!process.env.PROJECT_SHOTS) return;
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  await wait(400);
  await page.screenshot({ path: "../docs/project-workspace/" + name + "-" + theme + ".png" });
}

async function checkPanelScales(panel) {
  const overflows = await panel.evaluate(element => {
    const root = document.documentElement;
    const original = root.style.getPropertyValue("--interface-scale");
    try {
      return [90, 100, 110, 125, 150].filter(scale => {
        root.style.setProperty("--interface-scale", scale + "%");
        const areas = [element, ...element.querySelectorAll(".insight-body, .search-panel, .search-results, .memory-list")];
        return areas.some(area => area.scrollWidth > area.clientWidth + 1);
      });
    } finally {
      root.style.setProperty("--interface-scale", original);
    }
  });
  assert.deepEqual(overflows, [], "Panel should fit at every interface scale");
}

async function center(locator) {
  const box = await locator.boundingBox();
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

test("conversation workspace, sidebar and project settings", { skip: !chromium && "Requires Playwright", timeout: 300000 }, async t => {
  const { output } = await build({ build: { write: false }, logLevel: "error",
    define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") } });
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  t.after(() => browser.close());

  for (const [width, theme] of [[1366, "light"], [390, "dark"]]) {
    await t.test("project management, archive filter and scale checks in " + theme, async () => {
      const { page, state, folder } = await setup(browser, output, width, theme, true);
      try {
        for (const chat of state.chats) chat.projectId = "alpha";
        state.chats[5].isArchived = true;
        await folder("alpha").getByRole("link").click();
        const workspace = page.locator(".project-workspace");
        await workspace.getByText("Pilot study findings").waitFor();
        await capture(page, "project", theme);
        const menu = workspace.getByLabel("Manage project");
        await menu.press("Enter");
        await menu.press("ArrowDown");
        assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "Instructions");
        await page.keyboard.press("Escape");
        assert.ok(await menu.evaluate(el => document.activeElement === el));
        await workspace.getByRole("button", { name: "Archived" }).click();
        await workspace.getByText("Workshop agenda").waitFor();
        await workspace.getByRole("button", { name: "Active" }).click();
        const input = workspace.getByRole("searchbox");
        await input.fill("pilot");
        await workspace.getByText("Pilot study findings").waitFor();
        assert.equal(await workspace.locator(".project-chat").count(), 1);
        await input.fill("");
        await manage(page, "Edit project");
        const dialog = page.getByRole("dialog");
        await dialog.getByLabel("Project name").waitFor();
        await dialog.getByText("Cancel").click();
        await manage(page, "Delete project");
        await dialog.getByText("Cancel").click();
        for (const scale of [90, 100, 110, 125, 150]) {
          await page.evaluate(value => document.documentElement.style.setProperty("--interface-scale", value + "%"), scale);
          for (const w of [1280, 768, 390]) {
            await page.setViewportSize({ width: w, height: 840 });
            assert.ok(await workspace.evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
              document.documentElement.scrollWidth <= innerWidth + 1), theme + " " + w + " at " + scale);
          }
        }
        await manage(page, "Project files");
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        await dialog.getByText("Done").click();
        await workspace.getByRole("button", { name: "New chat" }).click();
        await page.waitForURL(origin + "/chat");
        assert.equal(state.chats.at(-1).projectId, "alpha");
        assert.deepEqual(state.errors, []);
      } finally { await page.close(); }
    });
  }

  for (const [width, theme] of [[1366, "light"], [390, "dark"], [1366, "dark"], [390, "light"]]) {
    await t.test("conversation controls, file metadata and keyboard access in " + theme + " at " + width, async () => {
      const { page, state } = await setup(browser, output, width, theme, true);
      try {
        state.messages = [
          { id: "question", role: "user", status: "complete", createdAt: "2026-01-01",
            content: "What should we change before the next round of interviews?",
            attachments: [{ name: "Pilot study.pdf", mimeType: "application/pdf", size: 182400 }] },
          ...[1, 2].map(version => ({
            id: String(version).repeat(24), role: "assistant", status: "complete", version,
            versionGroupId: "question", createdAt: "2026-01-0" + (version + 1),
            content: version === 1 ? "Earlier draft" :
              "## Start with the first five minutes\n\nFour of six participants asked what to do after signing in. Keep the task the same, but give them more time to explore before offering help.\n\n### Changes for the next round\n\n1. **Ask for a prediction.** Before the first click, ask what they expect to find.\n2. **Time the first task.** Record when they open a project without a prompt.\n3. **Compare notes.** Separate observed actions from participant comments.\n\n> What would you try first if you were working on your own?",
          })),
        ];
        await page.getByTitle("Pilot study findings").click();
        await page.getByText("Pilot study.pdf").waitFor();
        await page.getByText("Start with the first five minutes").waitFor();
        await page.mouse.move(0, 0);
        await page.evaluate(() => document.fonts.ready);
        if (process.env.WORKSPACE_SHOTS) {
          await wait(700);
          await page.screenshot({ path: "../docs/workspace/" + theme + (width < 800 ? "-mobile" : "") + ".png" });
        }
        await page.getByLabel("Previous response version").click();
        await page.getByText("Earlier draft").waitFor();
        await page.getByLabel("Next response version").click();
        const more = page.getByLabel("More response actions");
        await more.press("Enter");
        await more.press("Tab");
        const lens = page.getByRole("button", { name: "Context Lens" });
        assert.ok(await lens.evaluate(el => el === document.activeElement));
        await lens.press("ArrowDown");
        assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Save message");
        await page.keyboard.press("ArrowUp");
        await lens.press("Escape");
        assert.equal(await more.getAttribute("aria-expanded"), "false");
        await more.click();
        await page.locator(".action-options").getByLabel("Save message").click();
        await page.getByText("Message saved", { exact: true }).waitFor();
        await page.locator(".action-options").getByLabel("Remove bookmark").waitFor();
        await page.locator(".chat-message--user").hover();
        await page.getByLabel("Edit message", { exact: true }).click();
        await page.getByText("Reattach the files in a new message to revise this question.").waitFor();
        assert.deepEqual(state.errors, []);
      } finally {
        await page.close();
      }
    });
  }

  await t.test("appearance, responsive reading measure and message typography", async () => {
    const { page, state, row } = await setup(browser, output, 1280, "light");
    try {
      await page.getByLabel("Settings", { exact: true }).click();
      const select = name => page.getByRole("combobox", { name });
      const appearance = page.getByRole("link", { name: "Appearance" });
      await appearance.click();
      const theme = name => page.getByRole("radio", { name });
      await theme("System").check();
      for (const colorScheme of ["dark", "light"]) {
        await page.emulateMedia({ colorScheme });
        await page.waitForFunction(mode => document.documentElement.dataset.theme === mode, colorScheme);
      }
      await select("Conversation text").selectOption("17");
      await select("Interface scale").selectOption("125");
      assert.equal(await page.locator(".appearance p").evaluate(el => getComputedStyle(el).fontSize), "21.25px");
      await page.reload();
      await theme("System").waitFor();
      assert.ok(await theme("System").isChecked());
      assert.equal(await select("Interface scale").inputValue(), "125");
      assert.equal(await select("Conversation text").inputValue(), "17");
      await page.getByText("Reset to defaults").click();
      assert.ok(await theme("Light").isChecked());
      assert.equal(await select("Conversation text").inputValue(), "15");
      assert.equal(await select("Interface scale").inputValue(), "100");
      state.messages = [
        { id: "a", role: "user", content: "Two lines\n" + "x".repeat(120), status: "complete", createdAt: "2026-01-01" },
        { id: "b", role: "assistant", status: "complete", createdAt: "2026-01-02",
          content: "## Notes\n\nA paragraph\n\n| A | B | C | D | E |\n|---|---|---|---|---|\n|1|2|3|4|5|\n\n~~~js\nconst s = " + "1".repeat(200) + ";\n~~~" },
      ];
      for (const scale of [90, 100, 110, 125, 150]) {
        await page.setViewportSize({ width: 1280, height: 850 });
        await page.locator(".sidebar-footer__action[aria-label=Settings]").click();
        await page.getByRole("navigation", { name: "Settings categories" }).waitFor();
        if (await appearance.isVisible()) await appearance.click();
        else await select("Settings category").selectOption("appearance");
        await select("Interface scale").selectOption(String(scale));
        await row(1).click();
        await page.locator(".chat-code-block").waitFor();
        const composer = page.locator("#chat-message");
        await composer.fill("Compare our last two interview cohorts and summarize the patterns in their notes.");
        for (const width of [1280, 768, 390]) {
          await page.setViewportSize({ width, height: 850 });
          await page.waitForFunction(() => {
            const input = document.querySelector("#chat-message");
            return input.scrollHeight <= input.clientHeight + 1 || input.clientHeight === 180;
          });
          const metrics = await page.evaluate(() => {
            const find = q => document.querySelector(q);
            const style = q => getComputedStyle(find(q));
            const box = q => find(q).getBoundingClientRect();
            return {
              overflow: document.documentElement.scrollWidth - innerWidth,
              right: innerWidth - box(".chat-conversation").right,
              header: box(".app-topbar").height,
              message: style(".chat-message__plain").fontSize,
              ai: style(".chat-message__markdown p").fontSize,
              user: style(".chat-message--user .chat-message__body").backgroundColor,
              code: style(".chat-code-block code").fontFamily,
              align: Math.abs(box(".chat-composer").left - box(".chat-message-list").left),
              width: box(".chat-message-list").width,
              codeSize: style(".chat-code-block code").fontSize,
              composer: style("#chat-message").fontSize,
              clipped: find(".chat-conversation").scrollWidth > find(".chat-conversation").clientWidth + 1,
              fits: box(".chat-composer").bottom <= innerHeight,
            };
          });
          assert.ok(metrics.overflow <= 1 && metrics.width <= 860 && metrics.align <= 1 && metrics.fits, JSON.stringify(metrics));
          assert.equal(metrics.right, 0);
          assert.equal(metrics.header, 58);
          assert.equal(metrics.user, "rgba(0, 0, 0, 0)");
          assert.equal(metrics.message, (15 * scale / 100) + "px");
          assert.equal(metrics.ai, metrics.message);
          assert.equal(metrics.composer, (14 * scale / 100) + "px");
          assert.equal(metrics.codeSize, (13 * scale / 100) + "px");
          assert.equal(metrics.clipped, false);
          assert.match(metrics.code, /JetBrains Mono/);
          assert.ok(await page.locator("#chat-message").evaluate(el =>
            ["+", "-", "0"].every(key => el.dispatchEvent(new KeyboardEvent("keydown",
              { key, ctrlKey: true, cancelable: true, bubbles: true })))));
        }
      }
      assert.deepEqual(state.errors, []);
    } finally {
      await page.close();
    }
  });

  await t.test("file-only composer, image zoom, removal, cancel and recovery", async () => {
    const { page, row, state } = await setup(browser, output, 390, "dark");
    try {
      await row(1).click();
      await page.locator(".chat-welcome").waitFor();
      const session = await page.context().newCDPSession(page);
      await session.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1.5 });
      assert.equal(await page.evaluate(() => visualViewport.scale), 1.5);
      await session.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
      await session.detach();
      const input = page.locator("input[type=file]").first();
      const send = page.getByLabel("Send message", { exact: true });
      const pdf = { name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\n%%EOF") };
      const png = { name: "mark.png", mimeType: "image/png", buffer: await page.locator(".welcome-brand").screenshot() };
      await input.setInputFiles([pdf, png]);
      await page.getByLabel("Remove notes.pdf").click();
      await page.locator(".chat-composer img").waitFor();
      state.stream = Promise.withResolvers();
      await send.click();
      await page.getByLabel("Enlarge mark.png").click();
      await page.locator(".attachment-dialog[open] img").waitFor();
      await page.getByLabel("Close image").click();
      await page.getByLabel("Stop generating response").click();
      state.stream.resolve();
      await send.waitFor();
      await input.setInputFiles(pdf);
      await send.click();
      await page.getByText("Finished after moving").waitFor();
      await page.locator(".attachment-tray--sent").getByText("notes.pdf").waitFor();
      assert.equal(await page.locator(".chat-user-content").count(), 0);
      assert.deepEqual(state.errors, []);
    } finally {
      state.stream?.resolve();
      await page.close();
    }
  });

  await t.test("sidebar project lifecycle retains custom settings outside the folder list", async () => {
    const { page, folder } = await setup(browser, output, 1280, "dark");
    try {
      const sidebar = page.locator(".app-sidebar");
      const dialog = page.getByRole("dialog");
      const button = name => dialog.getByRole("button", { name, exact: true });
      await sidebar.getByLabel("Create project").click();
      await dialog.getByLabel("Project name").fill("Launch");
      await button("rocket").click();
      await button("teal").click();
      await button("Create").click();
      await page.waitForURL(origin + "/projects/new");
      const project = folder("new");
      await project.getByTitle("Launch").waitFor();
      assert.equal(await project.locator("a svg[data-color]").count(), 0);
      await project.locator(".project-actions").click();
      await project.getByText("Edit project").click();
      assert.equal(await button("rocket").getAttribute("aria-pressed"), "true");
      assert.equal(await button("teal").getAttribute("aria-pressed"), "true");
      await dialog.getByLabel("Project name").fill("Launch plan");
      await button("Save").click();
      await project.getByTitle("Launch plan").waitFor();
      await project.locator(".project-actions").click();
      await project.getByText("Delete project").click();
      await button("Delete project").click();
      await page.waitForURL(origin + "/chat");
      await folder("alpha").waitFor();
      assert.equal(await project.count(), 0);
    } finally {
      await page.close();
    }
  });

  for (const theme of ["light", "dark"]) {
    await t.test("sidebar controls, scroll and saved preference in " + theme, async () => {
      const { page, row, history, folder, state } = await setup(browser, output, 1280, theme);
      try {
        const sidebar = page.locator(".app-sidebar");
        const button = name => sidebar.getByRole("button", { name, exact: true });
        const footer = page.locator(".sidebar-footer");
        const top = (await footer.boundingBox()).y;
        const scrollbar = () => history.evaluate(el => ({
          width: getComputedStyle(el, "::-webkit-scrollbar").width,
          thumb: getComputedStyle(el, "::-webkit-scrollbar-thumb").backgroundColor,
        }));
        await page.mouse.move(800, 20);
        assert.deepEqual(await scrollbar(), { width: "4px", thumb: "rgba(0, 0, 0, 0)" });
        await history.hover();
        assert.notEqual((await scrollbar()).thumb, "rgba(0, 0, 0, 0)");
        assert.equal((await sidebar.boundingBox()).width, 256);
        await history.evaluate(el => { el.scrollTop = 200; });
        assert.equal(await history.evaluate(el => el.scrollTop), 200);
        assert.equal((await footer.boundingBox()).y, top);
        await history.evaluate(el => { el.scrollTop = 0; });
        await button("Pinned").click();
        assert.equal(await row(0).isVisible(), false);
        await button("Pinned").click();
        assert.equal(await row(0).count(), 1);
        await button("Show archived chats").click();
        await sidebar.getByText("Archived example").waitFor();
        await button("Show active chats").click();
        await row(1).waitFor();
        await button("Expand alpha").click();
        const actions = folder("alpha").locator(".project-actions");
        await actions.focus();
        await page.keyboard.press("Enter");
        await button("Edit project").waitFor();
        await page.keyboard.press("Escape");
        assert.ok(await actions.evaluate(el => el === document.activeElement));
        await row(1).click();
        await row(1).focus();
        await page.keyboard.press("Tab");
        await page.keyboard.press("Enter");
        await sidebar.getByRole("menuitem", { name: "Rename" }).waitFor();
        await page.keyboard.press("Escape");
        await button("Collapse sidebar").click();
        assert.equal((await sidebar.boundingBox()).width, 64);
        assert.equal(await history.isVisible(), false);
        await button("Search chats").click();
        await page.getByRole("dialog").waitFor();
        await page.keyboard.press("Escape");
        await button("Expand sidebar").click();
        assert.equal(await row(1).getAttribute("aria-current"), "page");
        await button("Collapse sidebar").click();
        await page.reload();
        await button("Expand sidebar").waitFor();
        assert.equal((await sidebar.boundingBox()).width, 64);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.getByLabel("Open navigation").click();
        await row(1).waitFor();
        assert.equal(await page.locator(".sidebar-toggle").isVisible(), false);
        await sidebar.locator(".sidebar-close").click();
        await page.setViewportSize({ width: 1280, height: 900 });
        await button("New chat").click();
        await button("Expand sidebar").click();
        await sidebar.locator('.conversation-list__item[aria-current="page"][title="New conversation"]').waitFor();
        assert.equal(state.chats.length, 37);
        assert.deepEqual(state.errors, []);
      } finally {
        await page.close();
      }
    });
  }

  for (const [width, theme] of [[1280, "light"], [390, "dark"]]) {
    await t.test("composer scrolling and auto-resize in " + theme, async () => {
      const { page, row, state } = await setup(browser, output, width, theme);
      try {
        state.messages = [{ id: "question", role: "user", content: "Scroll test", status: "complete", createdAt: "2026-01-01" }];
        await row(1).click();
        await page.getByText("Scroll test", { exact: true }).waitFor();
        await page.locator(".chat-message--user").hover();
        await page.getByLabel("Edit message", { exact: true }).click();
        const edit = page.getByLabel("Edit your message");
        await edit.fill("Updated draft");
        await page.getByRole("button", { name: "Cancel", exact: true }).click();
        await page.getByText("Scroll test", { exact: true }).waitFor();
        const input = page.locator("#chat-message");
        const measure = () => input.evaluate(el => ({
          width: el.clientWidth, height: el.clientHeight,
          thumb: getComputedStyle(el, "::-webkit-scrollbar-thumb").backgroundColor,
          bar: getComputedStyle(el, "::-webkit-scrollbar").width,
          gap: document.querySelector(".chat-composer__send").getBoundingClientRect().left
            - el.getBoundingClientRect().right,
        }));
        const initial = await measure();
        assert.equal(initial.bar, "4px");
        assert.ok(initial.gap > 0);
        await input.fill("Sample line\n".repeat(30));
        await page.waitForFunction(() => document.querySelector("#chat-message").clientHeight === 180);
        await input.evaluate(el => {
          el.setSelectionRange(0, 0);
          el.scrollTop = 0;
        });
        await page.mouse.move(0, 0);
        await page.waitForFunction(() => {
          const el = document.querySelector("#chat-message");
          return el.scrollHeight > el.clientHeight && el.scrollTop === 0 && !el.hasAttribute("data-scrolling");
        });
        const idle = await measure();
        assert.equal(idle.height, 180);
        assert.equal(idle.width, initial.width);
        assert.equal(idle.thumb, "rgba(0, 0, 0, 0)");
        if (width > 1000) {
          await input.hover();
          assert.notEqual((await measure()).thumb, idle.thumb);
          await page.mouse.wheel(0, 80);
          await page.waitForFunction(() => document.querySelector("#chat-message").scrollTop > 0);
          await page.mouse.move(0, 0);
        }
        await input.press("Control+End");
        await page.waitForSelector("#chat-message[data-scrolling]");
        assert.notEqual((await measure()).thumb, idle.thumb);
        await input.fill("");
        assert.equal((await measure()).height, initial.height);
      } finally {
        await page.close();
      }
    });

    await t.test("legacy answers and expired attachments in " + theme, async () => {
      const { page, row, state } = await setup(browser, output, width, theme);
      state.messages = [
        { id: "prompt", role: "user", content: "Review", status: "complete", createdAt: "2026-01-01",
          attachments: [{ name: "data.txt", mimeType: "text/plain", size: 4 }] },
        { id: "old", role: "assistant", content: "Legacy response", status: "complete", createdAt: "2026-01-02" },
      ];
      await row(1).click();
      await page.getByLabel("More response actions").click();
      const button = page.getByRole("button", { name: "Context Lens" });
      await button.click();
      const dialog = page.getByRole("dialog");
      await dialog.getByText(/Generation details are unavailable/).waitFor();
      await dialog.getByText(/Temporary attachments are unavailable/).waitFor();
      assert.equal(await dialog.getByRole("checkbox").count(), 0);
      assert.equal(await dialog.getByText("Regenerate with selected context").count(), 0);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.ok(await button.evaluate(el => document.activeElement === el));
      assert.deepEqual(state.errors, []);
      await page.close();
    });
    await t.test("Context Lens metadata, scoped references and selective regeneration in " + theme, async () => {
      const { page, row, state } = await setup(browser, output, width, theme);
      state.projectFile = { originalName: "guide.txt", size: 18, status: "ready", chunkCount: 9 };
      state.lens = { model: "gemini-demo", generatedAt: "2026-01-02", durationMs: 321,
        timeToFirstTokenMs: 123, inputTokens: 85, outputTokens: 7, totalTokens: 92, contextTruncated: true,
        conversationMessageCount: 0, attachmentCount: 0, projectInstructionsApplied: true,
        documentPassageCount: 1, memoryPassageCount: 1 };
      state.messages = [
        { id: "prompt", role: "user", status: "complete", content: "Lumen?", createdAt: "2026-01-01" },
        { id: "first", role: "assistant", status: "complete", content: "First answer", createdAt: "2026-01-02",
          generationMetadata: state.lens, parentMessageId: "prompt", versionGroupId: "prompt", version: 1,
          memorySources: [{ projectId: "alpha", conversationId: "2", messageId: "old", title: "Past decisions",
            role: "user", date: "2026-01-01", excerpt: "Amber" }],
          sources: [{ name: "guide.txt", sourceKey: "reference", line: 3, excerpt: "Lumen", chunkIndex: 8 }] },
      ];
      state.chats[0].projectId = "alpha";
      await page.reload();
      if (width < 800) await page.getByLabel("Open navigation").tap();
      await row(0).click();
      await page.getByLabel("More response actions").click();
      const trigger = page.getByRole("button", { name: "Context Lens" });
      await trigger.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog");
      await dialog.getByText("gemini-demo").waitFor();
      await dialog.getByText("321 ms").waitFor();
      await dialog.getByText(/Some context was omitted/).waitFor();
      await capture(page, "lens", theme);
      await checkPanelScales(dialog);
      assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
      await dialog.getByText("Conversation memory (1)").click();
      assert.equal(await dialog.getByRole("button", { name: "Source unavailable" }).isDisabled(), true);
      await dialog.getByText("Project sources (1)").click();
      await dialog.getByText("Open document").click();
      await dialog.locator("pre mark").waitFor();
      assert.equal(state.chunk, "8");
      await dialog.getByText("Done").click();
      await dialog.getByRole("checkbox", { name: "Project memory" }).uncheck();
      await dialog.getByRole("button", { name: "Regenerate with selected context" }).click();
      await page.getByText("Revised answer").waitFor();
      assert.deepEqual(state.request.contextOptions, { useProjectInstructions: true,
        useProjectKnowledge: true, useProjectMemory: false });
      assert.equal(state.request.action, "regenerate");
      assert.equal(state.request.parentMessageId, "prompt");
      if (!await trigger.isVisible()) await page.getByLabel("More response actions").click();
      await trigger.click();
      await dialog.getByText("View response version 2").click();
      await page.locator(".chat-search-hit").waitFor();
      assert.deepEqual(state.errors, []);
      await page.close();
    });
    await t.test("Insights layout, checklist, freshness and source navigation in " + theme, async () => {
      const { page, row, state } = await setup(browser, output, width, theme);
      state.messages = [{ id: "prompt", role: "user", status: "complete", content: "I will prepare slides.",
        createdAt: "2026-01-01" }];
      await row(1).click();
      const trigger = page.getByRole("button", { name: "Nexora Insights", exact: true });
      await trigger.click();
      const panel = width > 1050 ? page.locator(".insight-panel") : page.getByRole("dialog", { name: "Insights" });
      await panel.getByText("Generate Insights").click();
      await panel.getByText("Lumen launch").waitFor();
      assert.equal(state.selection.branchId, null);
      assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      assert.equal(await panel.getByText("Decisions", { exact: true }).count(), 0);
      await panel.getByRole("checkbox", { name: "Prepare slides" }).check();
      await panel.getByText("1 of 1 completed").waitFor();
      await capture(page, "insights", theme);
      await checkPanelScales(panel);
      await panel.getByRole("button", { name: "pending", exact: true }).click();
      await panel.getByText("No pending tasks.").waitFor();
      await panel.getByRole("button", { name: "completed", exact: true }).click();
      await panel.getByText("View source").click();
      await page.locator(".chat-search-hit").waitFor();
      if (width > 1050) await panel.getByLabel("Close insights").click();
      state.insight.outdated = true;
      await trigger.click();
      await panel.getByText("Conversation updated. Insights may be outdated.").waitFor();
      await panel.getByText("Dismiss", { exact: true }).click();
      await panel.getByText("Restore").waitFor();
      page.once("dialog", dialog => dialog.accept());
      await panel.getByLabel("Delete insights").click();
      await panel.getByText("Generate Insights").waitFor();
      assert.deepEqual(state.errors, []);
      await page.close();
    });
    await t.test("workspace search, project scope, keyboard and document and message navigation in " + theme, async () => {
      const { page, folder, state } = await setup(browser, output, width, theme);
      state.projectFile = { originalName: "guide.txt", size: 18, status: "ready", chunkCount: 8 };
      state.chats[1].projectId = "alpha";
      state.messages = [
        { id: "turn", role: "user", content: "Prompt", branchId: "fork", createdAt: "2026-01-01" },
        ...["answer", "new"].map((id, i) => ({ id, role: "assistant", branchId: "fork",
          content: i ? "Other version" : "Lumen answer", version: i + 1, versionGroupId: "turn",
          status: "complete", createdAt: "2026-01-0" + (2 + i) })),
      ];
      await folder("alpha").getByRole("link").click();
      await page.locator(".project-search-trigger").click();
      const dialog = page.getByRole("dialog");
      const scope = dialog.getByLabel("Scope");
      assert.equal(await scope.inputValue(), "alpha");
      const started = page.waitForRequest(request => request.url().endsWith("/alpha/search") &&
        request.postDataJSON().q === "slow");
      await dialog.getByRole("button", { name: "Filters" }).click();
      await dialog.getByLabel("Sort by").selectOption("recent");
      await dialog.getByRole("button", { name: /Filters/ }).click();
      await dialog.getByRole("searchbox").fill("slow");
      await started;
      await scope.selectOption("");
      await dialog.getByRole("searchbox").fill("Lumen");
      await dialog.getByText(/No matches/).waitFor();
      await scope.selectOption("alpha");
      await dialog.getByText(/My private note/).waitFor();
      await wait(350);
      assert.ok(await dialog.getByText(/My private note/).isVisible());
      await dialog.getByText(/Limited coverage/).waitFor();
      await capture(page, "search", theme);
      await checkPanelScales(dialog);
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
      await dialog.getByRole("searchbox").focus();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await dialog.locator("pre mark").getByText("Lumen").waitFor();
      assert.equal(state.chunk, "7");
      await dialog.getByText("Done").click();
      await page.keyboard.press("Control+k");
      assert.equal(await scope.inputValue(), "alpha");
      await dialog.getByLabel("Result type").selectOption("messages");
      await dialog.getByRole("searchbox").fill("Lumen");
      await dialog.locator(".search-match").click();
      assert.equal(state.search.type, "messages");
      await page.locator(".chat-search-hit").getByText("Lumen answer").waitFor();
      assert.deepEqual(state.errors, []);
      await page.close();
    });
    await t.test("project file management and historical sources in " + theme, async () => {
      const { page, folder, state } = await setup(browser, output, width, theme);
      await folder("alpha").getByRole("link").click();
      await manage(page, "Project files");
      const modal = page.getByRole("dialog");
      const picker = modal.locator('input[type="file"]');
      await modal.getByText("No project files yet.").waitFor();
      await picker.setInputFiles({ name: "bad.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") });
      await modal.getByText(/Unsupported format/).waitFor();
      state.indexing = Promise.withResolvers();
      const sample = { name: "guide.txt", mimeType: "text/plain", buffer: Buffer.from("Lumen") };
      if (width === 1280) {
        const dataTransfer = await page.evaluateHandle(() => {
          const transfer = new DataTransfer();
          transfer.items.add(new File(["Lumen"], "guide.txt", { type: "text/plain" }));
          return transfer;
        });
        await modal.locator(".project-drop").dispatchEvent("drop", { dataTransfer });
      } else await picker.setInputFiles(sample);
      await modal.getByRole("progressbar").waitFor();
      state.indexing.resolve();
      await modal.getByText("ready", { exact: true }).waitFor();
      await capture(page, "files", theme);
      await checkPanelScales(modal);
      await picker.setInputFiles(sample);
      await modal.getByText(/already in the project/).waitFor();
      await modal.getByText("Preview", { exact: true }).click();
      assert.match(await modal.locator("pre").innerText(), /<script>bad/);
      assert.equal(await modal.locator("script").count(), 0);
      await modal.getByLabel("Delete guide.txt").click();
      await modal.getByRole("button", { name: "Delete", exact: true }).click();
      await modal.getByText("No project files yet.").waitFor();
      await modal.getByText("Done").click();
      assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true);
      if (width === 1280) {
        state.messages = [{ id: "answer", content: "Amber", role: "assistant", status: "complete",
          memorySources: [{ projectId: "alpha", conversationId: "2", messageId: "old",
            title: "Past decisions", role: "user", date: "2026-01-01", excerpt: "Orange" }],
          sources: [{ name: "guide.txt", sourceKey: "reference", line: 2, excerpt: "Lumen" }] }];
        await page.locator('.conversation-list__item[title="Chat 1"]').click();
        await page.getByText("Conversation memory (1)").click();
        await page.getByText("Past decisions").waitFor();
        assert.ok(await page.getByRole("button", { name: "Source unavailable" }).isDisabled());
        await page.getByText("Project sources (1)").click();
        await page.getByText("Source no longer available").waitFor();
        await page.locator(".project-sources blockquote").getByText("Lumen").waitFor();
        state.availableMemory = ["old"];
        state.messages = [{ id: "old", role: "user", content: "Original memory passage", createdAt: "2026-01-01" }];
        await page.getByText("Conversation memory (1)").click();
        await page.getByText("Conversation memory (1)").click();
        await page.getByRole("button", { name: "Open original message" }).click();
        await page.locator(".chat-search-hit").getByText("Original memory passage").waitFor();
      }
      assert.deepEqual(state.errors, []);
      await page.close();
    });
  }

  for (const [width, theme] of [[1280, "light"], [390, "dark"]]) {
    await t.test("project instructions, focus, persistence and discard in " + theme, async () => {
      const { page, folder, state } = await setup(browser, output, width, theme);
      await folder("alpha").getByRole("link").click();
      state.chats[2].projectId = "alpha";
      await manage(page, "Project memory");
      const memory = page.getByRole("dialog");
      await memory.getByRole("switch").click();
      await memory.getByText("Cancel").click();
      assert.equal(state.memory, undefined);
      await manage(page, "Project memory");
      assert.equal(await memory.getByRole("switch").isChecked(), false);
      await memory.getByRole("switch").click();
      await memory.getByRole("checkbox", { name: "Chat 2", exact: true }).uncheck();
      await capture(page, "memory", theme);
      await checkPanelScales(memory);
      await memory.getByRole("button", { name: "Save" }).click();
      await memory.waitFor({ state: "hidden" });
      assert.equal(state.memory.memoryEnabled, true);
      assert.deepEqual(state.memory.changes, [{ id: "2", excluded: true }]);
      await page.reload();
      const open = () => manage(page, /^Instructions/);
      const modal = page.getByRole("dialog");
      const textarea = modal.getByRole("textbox");
      const save = modal.getByRole("button", { name: "Save", exact: true });
      const toggle = modal.getByRole("switch");
      await open();
      const text = "Use examples.\nWrite concise replies.";
      await textarea.click();
      await page.keyboard.type(text);
      assert.equal(await textarea.inputValue(), text);
      assert.ok(await textarea.evaluate(el => el === document.activeElement && el.selectionStart === el.value.length));
      await modal.getByText(text.length + " / 4000").waitFor();
      await capture(page, "instructions", theme);
      await checkPanelScales(modal);
      assert.equal(await textarea.getAttribute("maxlength"), "4000");
      page.once("dialog", dialog => dialog.dismiss());
      await page.keyboard.press("Escape");
      assert.equal(await textarea.inputValue(), text);
      state.rejectSettings = true;
      await save.click();
      await modal.getByRole("alert").waitFor();
      assert.equal(await textarea.inputValue(), text);
      state.rejectSettings = false;
      await save.click();
      await modal.waitFor({ state: "hidden" });
      await page.locator(".instructions-active").waitFor({ state: "attached" });
      await page.reload();
      await open();
      assert.equal(await textarea.inputValue(), text);
      await toggle.click();
      await save.click();
      await modal.waitFor({ state: "hidden" });
      assert.equal(await page.locator(".instructions-active").count(), 0);
      await open();
      assert.equal(await toggle.isChecked(), false);
      assert.equal(await textarea.inputValue(), text);
      await modal.getByText("Clear instructions").click();
      page.once("dialog", dialog => dialog.accept());
      await modal.getByText("Cancel").click();
      await open();
      assert.equal(await textarea.inputValue(), text);
      await toggle.click();
      await modal.getByText("Clear instructions").click();
      await save.click();
      await modal.waitFor({ state: "hidden" });
      assert.deepEqual(state.settings, { customInstructions: "", instructionsEnabled: true });
      assert.deepEqual(state.errors, []);
      await page.close();
    });
  }

  await t.test("desktop mouse, collapsed targets, cancellation, rollback, keyboard, menu, undo and autoscroll", async () => {
    const { page, row, folder, general, history, preview, state } = await setup(browser, output, 1280, "light");
    const { mouse, keyboard } = page;
    async function start(n) {
      const { x, y } = await center(row(n));
      await mouse.move(x, y);
      await mouse.down();
      await mouse.move(x + 9, y);
      await preview.waitFor();
    }
    async function hover(target) {
      const { x, y } = await center(target);
      await mouse.move(x, y, { steps: 4 });
      await target.locator('xpath=ancestor::*[@data-drop="over" or @data-drop="invalid"]').waitFor();
    }
    async function release() {
      await mouse.up();
      await preview.waitFor({ state: "hidden" });
      // dnd-kit still captures clicks briefly after the overlay disappears.
      // Probe propagation on the document without clicking any application control.
      await page.waitForFunction(() => {
        let reachedWindow = false;
        const onClick = () => { reachedWindow = true; };
        window.addEventListener("click", onClick);
        document.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        window.removeEventListener("click", onClick);
        return reachedWindow;
      });
      assert.deepEqual(state.errors, []);
      assert.equal(page.url(), origin + "/saved");
    }
    // An optimistic row can render before the PATCH even reaches the route handler.
    // Observe the next response for this chat, then verify the exact transition.
    async function expectMove(id, from, to, action) {
      const [response] = await Promise.all([
        page.waitForResponse(res => res.request().method() === "PATCH" &&
          res.url() === origin + "/api/conversations/" + id + "/project"),
        action(),
      ]);
      const request = response.request();
      const transition = "Chat " + id + ": " + (from ?? "general") + " -> " + (to ?? "general");
      assert.equal(request.headers()["x-previous-project"], from ?? "general", transition);
      assert.equal(request.postDataJSON().projectId, to, transition);
      assert.ok(response.ok(), transition + " returned " + response.status());
      assert.equal(state.chats[id].projectId, to, transition);
    }
    const nested = id => page.locator('[data-target="' + id + '"] .project-nested');
    await start(1);
    await hover(folder("alpha"));
    assert.equal(await nested("alpha").count(), 0);
    await expectMove("1", null, "alpha", release);
    await page.getByText("Moved to alpha", { exact: true }).waitFor();
    assert.deepEqual(state.moves, [["1", "alpha"]]);
    await page.getByRole("button", { name: "Expand alpha" }).click();
    await nested("alpha").getByTitle("Chat 1").waitFor();
    await start(1);
    await hover(folder("alpha"));
    await release();
    await start(1);
    await hover(folder("beta"));
    await keyboard.press("Escape");
    await release();
    await start(1);
    await mouse.move(600, 450);
    await release();
    assert.equal(state.moves.length, 1);

    await start(1);
    await hover(folder("beta"));
    await nested("beta").waitFor();
    await expectMove("1", "alpha", "beta", release);
    await page.getByText("Moved to beta", { exact: true }).waitFor();
    await nested("beta").getByTitle("Chat 1").waitFor();
    assert.equal(await row(1).count(), 1);
    await page.getByRole("button", { name: "Undo" }).first().click();
    assert.equal(state.moves.length, 2, "stale undo must be ignored");
    await start(1);
    await hover(general);
    await expectMove("1", "beta", null, release);
    assert.deepEqual(state.moves.at(-1), ["1", null]);
    const undo = page.locator(".toast").filter({ hasText: "Moved to Recent Chats" })
      .getByRole("button", { name: "Undo" });
    await expectMove("1", null, "beta", () => undo.click());
    await page.getByText("Move undone", { exact: true }).waitFor();
    await nested("beta").getByTitle("Chat 1").waitFor();
    assert.deepEqual(state.moves.at(-1), ["1", "beta"]);

    state.failure = Promise.withResolvers();
    await start(1);
    await hover(folder("alpha"));
    await release();
    await nested("alpha").getByTitle("Chat 1").waitFor();
    state.failure.resolve();
    await page.getByText("Conversation move failed").waitFor();
    await nested("beta").getByTitle("Chat 1").waitFor();
    state.failure = null;
    assert.equal(await row(1).count(), 1);
    await start(0);
    await hover(folder("alpha"));
    await expectMove("0", null, "alpha", release);
    assert.deepEqual(state.moves.at(-1), ["0", "alpha"]);
    await page.locator(".sidebar-pins").getByTitle("Chat 0").waitFor();
    assert.equal(await row(0).count(), 1);

    await row(2).focus();
    await keyboard.press("Space");
    await preview.waitFor();
    // KeyboardSensor attaches the document key listener on the next task.
    await wait(80);
    await keyboard.press("ArrowDown");
    await page.locator('[data-target="alpha"][data-drop="over"]').waitFor();
    await expectMove("2", null, "alpha", () => keyboard.press("Enter"));
    await row(2).and(page.locator("[data-movable]")).waitFor();
    await nested("alpha").getByTitle("Chat 2").waitFor();
    assert.equal(page.url(), origin + "/saved");
    await page.getByLabel("Actions for Chat 2", { exact: true }).click();
    await page.getByRole("menuitem", { name: "Move to Project" }).click();
    await expectMove("2", "alpha", null, () =>
      page.getByRole("dialog").getByRole("button", { name: "Recent Chats" }).click());
    await page.locator('[data-target="general"]').getByTitle("Chat 2", { exact: true }).waitFor();
    assert.deepEqual(state.moves.at(-1), ["2", null]);

    const footer = page.locator(".sidebar-footer");
    const initial = await center(footer);
    await start(2);
    const bounds = await history.boundingBox();
    await mouse.move(bounds.x + 80, bounds.y + bounds.height - 5, { steps: 6 });
    await page.waitForFunction(() => document.querySelector(".conversation-history").scrollTop > 50);
    await keyboard.press("Escape");
    await release();
    assert.deepEqual(await center(footer), initial);
    await history.evaluate(el => { el.scrollTop = 0; });
    const { x, y } = await center(row(2));
    await mouse.move(x, y);
    await mouse.down();
    await mouse.move(x + 3, y);
    await mouse.up();
    await page.waitForURL("**/chat");
    state.stream = Promise.withResolvers();
    await page.locator("#chat-message").fill("Continue while moving");
    await page.getByLabel("Send message").click();
    await page.getByLabel("Stop generating response").waitFor();
    const active = page.locator('.conversation-list__item[aria-current="page"]');
    const location = await center(active);
    await mouse.move(location.x, location.y);
    await mouse.down();
    await mouse.move(location.x + 9, location.y);
    await preview.waitFor();
    await hover(folder("beta"));
    await expectMove("2", null, "beta", () => mouse.up());
    await preview.waitFor({ state: "hidden" });
    assert.deepEqual(state.moves.at(-1), ["2", "beta"]);
    state.stream.resolve();
    await page.getByText("Finished after moving").waitFor();
    await folder("beta").getByRole("link").click();
    await page.locator(".project-summary").getByText("2 total chats including archived").waitFor();
    await start(3);
    await hover(folder("beta"));
    // Wait for the post-commit list fetch, not the transient optimistic row.
    const refreshed = page.waitForResponse(response =>
      response.url().includes("/projects/beta/conversations?") && state.chats[3].projectId === "beta");
    await mouse.up();
    await refreshed;
    await page.locator(".project-summary").getByText("3 total chats including archived").waitFor();
    await page.locator(".project-chat").nth(2).waitFor();
    assert.equal(await page.locator(".project-chat").count(), 3);
    assert.deepEqual(state.errors, []);
    await page.close();
  });

  for (const width of [390, 768]) await t.test("emulated touch " + width, async () => {
    const { page, row, folder, preview, history, state } = await setup(browser, output, width, "dark");
    const session = await page.context().newCDPSession(page);
    const touch = (type, point) => session.send("Input.dispatchTouchEvent", {
      type, touchPoints: point ? [point] : [],
    });
    const point = await center(row(1));
    const destination = await center(folder("alpha"));
    await touch("touchStart", point);
    await touch("touchMove", { ...point, y: point.y - 35 });
    await touch("touchMove", { ...point, y: point.y - 100 });
    await wait(120);
    await touch("touchEnd");
    await page.waitForFunction(() => document.querySelector(".conversation-history").scrollTop > 5);
    assert.equal(await preview.count(), 0);
    await history.evaluate(el => { el.scrollTop = 0; });
    await wait(200);
    await touch("touchStart", point);
    await preview.waitFor();
    await touch("touchCancel");
    await preview.waitFor({ state: "hidden" });
    await touch("touchStart", point);
    await preview.waitFor();
    await page.setViewportSize({ width: 900, height: width });
    await preview.waitFor({ state: "hidden" });
    await touch("touchCancel");
    await page.setViewportSize({ width, height: 900 });
    await wait(350);
    assert.equal(state.moves.length, 0);
    await touch("touchStart", point);
    await preview.waitFor();
    await touch("touchMove", destination);
    await page.locator('[data-target="alpha"][data-drop="over"]').waitFor();
    await touch("touchEnd");
    await preview.waitFor({ state: "hidden" });
    await wait(200);
    assert.deepEqual(state.moves, [["1", "alpha"]]);
    assert.equal(page.url(), origin + "/saved");
    await row(2).tap();
    await page.waitForURL("**/chat");
    assert.deepEqual(state.errors, []);
    await page.close();
  });
});
