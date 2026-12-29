import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { createServer } from "vite";
import { deleteProject, saveProject, mergePage } from "../src/services/projects.js";
import { groupChats } from "../src/services/sidebarChats.js";
import { projectError } from "../../shared/projects.mjs";

test("project mutations validate first, preserve state on failure, and detach only on success", async () => {
  const calls = [];
  const client = {
    async post(path, body) {
      calls.push(path);
      return { data: { data: { project: { id: "folder", ...body } } } };
    },
    async patch(path, body) {
      calls.push(path);
      return { data: { data: { project: { id: "folder", ...body } } } };
    },
    async delete() { throw Error("offline"); },
  };
  await assert.rejects(saveProject(null, { name: "  " }, client), /name/);
  assert.ok(projectError({ name: "a", icon: "invalid" }));
  assert.ok(projectError({ name: "a", color: "invalid" }));
  assert.ok(projectError({ name: "a", description: "a".repeat(501) }));
  assert.equal(calls.length, 0);
  const project = await saveProject(null, { name: "Example" }, client);
  assert.equal((await saveProject(project.id, { name: "New" }, client)).name, "New");
  assert.deepEqual(calls, ["/projects", "/projects/folder"]);
  const detached = [];
  await assert.rejects(deleteProject(project.id, id => detached.push(id), client), /offline/);
  assert.deepEqual(detached, []);
  client.delete = async path => calls.push(path);
  await deleteProject(project.id, id => detached.push(id), client);
  assert.deepEqual(detached, ["folder"]);
  client.patch = async () => { throw Error("duplicate"); };
  await assert.rejects(saveProject(project.id, { name: "New" }, client), /duplicate/);
});

test("pagination deduplicates rows and project pins remain global without duplicating recents", () => {
  const chat = { id: "p", projectId: "folder", isPinned: true };
  const general = { id: "g" };
  const nested = { id: "n", projectId: "folder" };
  const list = mergePage([general, nested], [nested, chat]);
  assert.equal(list.length, 3);
  assert.deepEqual(groupChats(list, new Map()), { pinned: [chat], recent: [general] });
  assert.deepEqual(groupChats(list, new Map([["p", { isPinned: false }]])), { pinned: [], recent: [general] });
  assert.deepEqual(groupChats([{ ...nested, projectId: null }], new Map()).recent.map(c => c.id), ["n"]);
});

test("project forms escape user content and deletion explains preservation", async t => {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true }, appType: "custom",
  });
  t.after(() => vite.close());
  const load = async path => (await vite.ssrLoadModule("/src/" + path + ".jsx")).default;
  const Dialog = await load("components/projects/ProjectDialog");
  const Conversations = await load("context/ConversationContext");
  const Toast = await load("context/ToastContext");
  const project = { name: "<script>alert(1)</script>", description: "<img src=x>", icon: "code", color: "blue" };
  function render(props) {
    return renderToStaticMarkup(h(MemoryRouter, null, h(Toast.Provider, { value: {} },
      h(Conversations.Provider, { value: {} }, h(Dialog, props)))));
  }
  const edit = render({ project });
  assert.match(edit, /Edit project/);
  assert.match(edit, /&lt;script&gt;/);
  assert.doesNotMatch(edit, /<img|<script/);
  assert.match(edit, /aria-label="code"[^>]*aria-pressed="true"/);
  assert.match(render({}), /Create project/);
  assert.match(render({ project, deleting: true }), /Deleting this project will remove the folder. Its conversations will remain in your chat history./);
});
