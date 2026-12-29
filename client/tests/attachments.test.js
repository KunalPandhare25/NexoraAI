import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { canSubmit, checkAttachment } from "../src/services/attachmentState.js";
import { buildGuestContext } from "../src/services/aiApi.js";
import { removeAttachment } from "../../shared/attachments.mjs";

const file = new File(["%PDF-1.4\n%%EOF"], "notes.pdf");
const ready = { file, status: "ready" };

test("composer gates submission on nonempty text or ready files, including removal", async () => {
  assert.ok(canSubmit("Question", [], false));
  assert.ok(canSubmit("", [ready], false));
  assert.ok(canSubmit(" ", [ready, ready], false));
  assert.ok(canSubmit("Question", [ready], false));
  assert.equal(canSubmit("", removeAttachment([ready], 0), false), false);
  assert.equal(canSubmit(" ", [], false), false);
  assert.equal(canSubmit("Question", [ready], true), false);
  for (const status of ["checking", "error"])
    assert.equal(canSubmit("Question", [{ file, status }], false), false);
  await checkAttachment(file);
  await assert.rejects(checkAttachment(new File(["broken"], "bad.pdf")));
  assert.equal(buildGuestContext([], " "), null);
  assert.deepEqual(buildGuestContext([], "", null, [file]), [{ role: "user", content: "" }]);
});

test("tray renders expired metadata without links and offers zoom only with a local preview", async t => {
  const vite = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true }, oxc: { jsx: { runtime: "automatic" } },
  });
  t.after(() => vite.close());
  const { default: Tray } = await vite.ssrLoadModule("/src/components/chat/AttachmentTray.jsx");
  const render = props => renderToStaticMarkup(createElement(Tray, props));
  const metadata = { name: "photo.png", size: 1200, mimeType: "image/png" };
  const expired = render({ attachments: [metadata] });
  assert.match(expired, /photo.png/);
  assert.match(expired, /Reattach to analyze again/);
  assert.doesNotMatch(expired, /<img|<button|href=/);
  const local = render({ attachments: [metadata], previews: [new File([new Uint8Array(1200)], metadata.name)] });
  assert.match(local, /Enlarge photo.png/);
  assert.doesNotMatch(local, /Reattach/);
  assert.match(render({ entries: [ready], remove() {} }), /Remove notes.pdf/);
  assert.match(render({ attachments: [{ name: file.name, size: file.size }] }), /PDF/);
});
