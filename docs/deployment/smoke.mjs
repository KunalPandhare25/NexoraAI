import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const origin = "http://127.0.0.1:8080";
const projectName = process.argv.includes("--hardening") ? "nx921verify" : "nx92verify";
const compose = (...args) => execFileSync("docker", ["compose", "-p", projectName,
  "-f", "compose.yaml", "-f", "compose.test.yaml", ...args], { encoding: "utf8" }).trim();
assert.equal(compose("port", "frontend", "8080"), "127.0.0.1:8080");
compose("exec", "-T", "backend", "node", "-e",
  `if (process.env.NODE_ENV !== "development" ||
       process.env.GEMINI_API_KEY !== "fixture-only" ||
       process.env.MONGODB_URI !== "mongodb://fixture:27017/nexora_test?replicaSet=rs0" ||
       process.env.NODE_OPTIONS !== "--import=/app/server/mock.mjs" ||
       process.getuid() === 0) process.exit(1)`);
compose("exec", "-T", "backend", "node", "--test", "--test-name-pattern=all supported formats",
  "tests/knowledge.test.js");
console.log("Non-root backend and seven worker formats passed");

const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
try {
  const page = await browser.newPage();
  // Exercise the browser download path without opening a native save dialog.
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  await page.goto(origin + "/login");
  await page.locator('input[type="password"]').first().waitFor();
  await page.reload();
  await page.locator('input[type="password"]').first().waitFor();
  const api = page.request;
  let session;
  async function call(path, data, options = {}) {
    const headers = { Origin: origin };
    if (session) {
      headers.Authorization = "Bearer " + session.accessToken;
      headers["x-csrf-token"] = session.csrfToken;
    }
    const res = await api.fetch(origin + "/api/" + path, {
      method: data === undefined ? "GET" : "POST", data, headers, maxRedirects: 0, ...options,
    });
    assert.ok(res.ok(), path.split("/")[0] + " HTTP " + res.status());
    if (res.status() === 204) return;
    if (res.headers()["content-type"].includes("text/event-stream")) {
      const stream = await res.text();
      assert.match(stream, /event: text-delta/);
      assert.match(stream, /event: generation-completed/);
      assert.ok(stream.includes("Fixture"));
      return;
    }
    const json = await res.json();
    return json.data ?? json;
  }
  assert.equal((await call("health")).status, "ok");
  assert.equal((await api.get(origin + "/.env")).status(), 404);
  assert.equal((await api.get(origin + "/assets/missing.js")).status(), 404);
  assert.match((await api.get(origin + "/index.html")).headers()["cache-control"], /no-store/);
  const script = await page.locator('script[src^="/assets/"]').first().getAttribute("src");
  const asset = await api.get(origin + script);
  assert.equal(asset.status(), 200);
  assert.match(asset.headers()["cache-control"], /immutable/);
  const messages = [{ role: "user", content: "Synthetic question" }];
  await Promise.all(Array.from({ length: 3 }, () => call("ai/guest/chat/stream", { messages })));
  await page.evaluate(async messages => {
    const abort = new AbortController();
    const res = await fetch("/api/ai/guest/chat/stream", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }), signal: abort.signal,
    });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let text = "";
    while (!text.includes("text-delta")) {
      const chunk = await reader.read();
      if (chunk.done) throw Error("Missing delta");
      text += chunk.value;
    }
    if (text.includes("generation-completed")) throw Error("Buffered stream");
    abort.abort();
  }, messages);
  console.log("Routing, health, guest SSE and client cancellation passed");
  const login = { email: randomUUID() + "@example.com", password: randomUUID() + "Aa9!" };
  await call("auth/register", { ...login, fullName: "Fixture User" });
  session = await call("auth/login", login);
  session = await call("auth/refresh", {});
  const { project } = await call("projects", { name: "Fixture" });
  const files = "projects/" + project.id + "/files";
  let { file } = await call(files, undefined, { method: "POST", multipart: {
    file: { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Synthetic project notes.") },
  } });
  for (let i = 0; i < 50 && file.status !== "ready"; i++) {
    await delay(500);
    ({ file } = await call(files + "/" + file.id));
  }
  assert.equal(file.status, "ready");
  console.log("Auth, refresh, project and document passed");
  const { conversation } = await call("conversations", { title: "Fixture chat" });
  const conversationId = conversation.id;
  await call("ai/chat/stream", { conversationId, requestId: randomUUID(), content: "Hello" });
  const history = await call("conversations/" + conversationId + "/messages");
  const parentMessageId = history.messages.find(m => m.role === "user").id;
  await call("ai/chat/stream", { conversationId, requestId: randomUUID(), action: "regenerate", parentMessageId });
  const { digest } = await call("shares/preview", { conversationId });
  const { token } = await call("shares", { conversationId, digest, confirmed: true, days: 1 });
  await call("shares/public/" + token);
  console.log("Authenticated streaming, regeneration and sharing passed");
  await page.goto(origin + "/chat");
  await page.getByLabel(/^Actions for /).first().click();
  await page.getByRole("menuitem", { name: "Export Chat" }).click();
  await page.getByLabel("File format").selectOption("pdf");
  const [fileDownload] = await Promise.all([page.waitForEvent("download"),
    page.getByRole("button", { name: "Save", exact: true }).click()]);
  const pdf = await readFile(await fileDownload.path());
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  console.log("PDF export passed");
  session = await call("auth/refresh", { }, {
    headers: { Origin: origin, "x-csrf-token": (await call("auth/csrf")).csrfToken },
  });
  assert.equal((await api.get(origin + "/api/admin/me", {
    headers: { Authorization: "Bearer " + session.accessToken },
  })).status(), 403);
  await call("projects/" + project.id + "/memory", { memoryEnabled: true }, { method: "PATCH" });
  async function projectChat(content) {
    const { conversation } = await call("conversations", { projectId: project.id, title: "Project check" });
    await call("ai/chat/stream", { conversationId: conversation.id, requestId: randomUUID(), content });
    const { messages } = await call("conversations/" + conversation.id + "/messages");
    return messages.find(message => message.role === "assistant");
  }
  const first = await projectChat("Use the synthetic notes. Orion is green.");
  assert.ok(first.sources?.length, "Project knowledge did not supply a source");
  const next = await projectChat("What color is Orion?");
  assert.ok(next.memorySources?.length, "Missing cross-conversation memory");
  console.log("Project knowledge and cross-conversation memory passed");
  await call("auth/logout", {});
  session = undefined;
  compose("exec", "-T", "fixture", "mongosh", "nexora_test", "--quiet", "--eval",
    "db.users.updateOne({email:" + JSON.stringify(login.email) + "},{$set:{role:'admin'}})");
  session = await call("auth/login", login);
  for (const endpoint of ["me", "overview", "users", "analytics", "ai-analytics",
    "security/overview", "security/events", "audit-logs", "system/health", "system/metrics",
    "system/incidents"]) await call("admin/" + endpoint);
  await call("auth/logout", {});
  console.log("Admin boundary, analytics, monitoring and logout passed");
} finally {
  await browser.close();
}
