import assert from "node:assert/strict";
import test from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
import { once } from "node:events";
import { createApp } from "../src/app.js";
import { createProjectFileService, validateUpload } from "../src/services/projectFiles.service.js";
import { processDocument } from "../src/services/knowledge/processor.js";
import { extract } from "../src/services/knowledge/extract.js";
import { splitPages, rankPassages, retrieveKnowledge, termScore } from "../src/services/knowledge/retrieval.js";
import { limits } from "../src/config/knowledge.js";
import ProjectFile from "../src/models/ProjectFile.js";
import ProjectChunk from "../src/models/ProjectChunk.js";
import { fileTypes } from "../../shared/projectFiles.mjs";

test("ranking retains Unicode normalization, coverage and capped frequency", () => {
  const words = ["the", "blue", "moon", "z".repeat(65)];
  const text = "the " + "ＢＬＵＥ ".repeat(15) + "moon " + words[3];
  assert.equal(termScore(text, words, new Set(words)), 2);
  assert.equal(termScore(text, words, new Set(words), true), 29);
  assert.deepEqual(rankPassages([{ fileId: "missing", get content() { assert.fail(); } }], [], words), []);
});

// Small, generated fixtures keep all parser tests independent of external documents.
function zip(entries) {
  const data = [], index = [];
  let offset = 0;
  for (const [filename, body] of Object.entries(entries)) {
    const name = Buffer.from(filename), bytes = Buffer.from(body), compressed = deflateRawSync(bytes);
    const header = Buffer.alloc(30), directory = Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(crc32(bytes), 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(bytes.length, 22);
    header.writeUInt16LE(name.length, 26);
    directory.writeUInt32LE(0x02014b50);
    header.copy(directory, 6, 4);
    directory.writeUInt32LE(offset, 42);
    data.push(header, name, compressed);
    index.push(directory, name);
    offset += header.length + name.length + compressed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(index.length / 2, 8);
  end.writeUInt16LE(index.length / 2, 10);
  end.writeUInt32LE(Buffer.concat(index).length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...data, ...index, end]);
}

function pdf(content) {
  const commands = content ? "BT /F1 12 Tf 20 80 Td (" + content + ") Tj ET" : "";
  let body = "%PDF-1.4\n";
  const offsets = [];
  for (const object of [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    "<< /Length " + commands.length + " >>\nstream\n" + commands + "\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ]) {
    offsets.push(body.length);
    body += offsets.length + " 0 obj\n" + object + "\nendobj\n";
  }
  const xref = body.length;
  body += "xref\n0 6\n0000000000 65535 f \n";
  for (const offset of offsets) body += String(offset).padStart(10, "0") + " 00000 n \n";
  return Buffer.from(body + "trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n" + xref + "\n%%EOF\n");
}

const file = (name, body, type = fileTypes[name.split(".").pop()]) =>
  ({ originalname: name, mimetype: type, buffer: Buffer.from(body) });

test("all supported formats, safe DOCX, real PDF text and no OCR fallback", async () => {
  const doc = {
    "[Content_Types].xml": '<Types><Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    "word/document.xml": '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Lumen</w:t></w:r></w:p></w:body></w:document>',
  };
  for (const [ext, body] of Object.entries({
    txt: "Lumen こんにちは", md: "# Lumen", json: '{"name":"Lumen"}',
    csv: "name,id\nLumen,1", sql: "SELECT 'Lumen';", docx: zip(doc), pdf: pdf("Lumen"),
  })) {
    const f = file("notes." + ext, body);
    assert.equal(validateUpload(f).ext, ext);
    const pages = await processDocument(f.buffer, ext, 4000);
    assert.match(pages[0].text, /Lumen/);
    if (ext === "pdf") assert.equal(pages[0].pageNumber, 1);
  }
  await assert.rejects(processDocument(pdf(""), "pdf", 4000), /OCR/);
  await assert.rejects(extract(zip({ ...doc, "word/vbaProject.bin": "macro" }), "docx", 4000));
  await assert.rejects(extract(zip({ ...doc, "word/document.xml": "a".repeat(500000) }), "docx", 4000), /Unsafe/);
  await assert.rejects(extract(zip({ ...doc, "word/document.xml": "<!DOCTYPE malicious>" }), "docx", 4000));
});

test("rejects invalid content, unsupported files, paths, MIME mismatches and excessive sizes", async () => {
  for (const f of [file("a.exe", "hello"), file("../a.txt", "text"), file("a.txt", "MZbad"),
    file("a.txt", "test", "image/png"), file("a.docx", "bad"), file("a.pdf", "bad"),
    file("a.csv", ""), file("a.json", Buffer.alloc(limits.bytes + 1))]) assert.throws(() => validateUpload(f));
  for (const [ext, body] of [["txt", " "], ["json", "invalid"], ["csv", "a,b\nc"], ["sql", "unrelated"],
    ["txt", "a\u0000b"], ["txt", Buffer.from([255])], ["txt", "a".repeat(501)]])
    await assert.rejects(extract(Buffer.from(body), ext, 500));
});

test("logical chunking, page and line provenance, deduplication and bounded context", () => {
  const options = { ...limits, size: 350, overlap: 40, context: 600 };
  const text = "# Lumen\n" + Array.from({ length: 36 }, (_, i) => "Lumen record " + i + " for voyage.").join("\n");
  const chunks = splitPages([{ text, pageNumber: 4 }], options);
  assert.ok(chunks.length > 1);
  assert.equal(chunks[0].section, "Lumen");
  assert.ok(chunks[1].line > 1);
  assert.equal(chunks.map(c => c.content.slice(c.overlap)).join(""), text);
  assert.throws(() => splitPages([{ text }], { ...options, chunks: 1 }), /chunk limit/);
  const rows = chunks.map(c => ({ ...c, fileId: "f" }));
  const files = [{ _id: "f", originalName: "plan.pdf", sourceKey: "opaque" }];
  const result = rankPassages([...rows, ...rows], files, ["lumen", "voyage"], options);
  assert.ok(result.length && result.length <= options.results);
  assert.ok(result.map(r => r.text).join("\n").length <= options.context);
  assert.equal(result[0].source.pageNumber, 4);
  assert.equal(new Set(result.map(r => r.text)).size, result.length);
  assert.deepEqual(rankPassages(rows, [], ["lumen"]), []);
  assert.deepEqual(rankPassages(rows, files, ["missing"]), []);
  assert.ok(ProjectChunk.schema.indexes().some(([keys]) => keys.userId && keys.projectId && keys.terms));
});

const userId = "a".repeat(24), projectId = "1".repeat(24);
const owner = { userId, projectId };
const matches = (row, filter) => Object.entries(filter).every(([key, value]) =>
  value?.$in ? value.$in.some(v => Array.isArray(row[key]) ? row[key].includes(v) : String(row[key]) === String(v))
    : String(row[key]) === String(value));
function query(rows) {
  let n = 0, limit = 100;
  return {
    sort() { return this; }, skip(value) { n = value; return this; },
    limit(value) { limit = value; return this; }, maxTimeMS() { return this; },
    session() { return this; }, hint() { return this; }, lean: () => rows.slice(n, n + limit),
  };
}

function fixture(process = (bytes, ext, max) => extract(bytes, ext, max)) {
  const files = [], chunks = [];
  const session = {};
  const Projects = {
    exists: filter => filter.userId === userId && filter._id === projectId,
    findOneAndUpdate(filter) { return this.exists(filter); },
  };
  const Files = {
    find: filter => query(files.filter(row => matches(row, filter))),
    findOne: filter => files.find(row => matches(row, filter)),
    countDocuments: filter => files.filter(row => matches(row, filter)).length,
    create([input]) {
      const doc = new ProjectFile(input).toObject();
      files.push(doc);
      return [doc];
    },
    findOneAndUpdate(filter, update) {
      const row = this.findOne(filter);
      return row && Object.assign(row, update.$set);
    },
    updateOne(filter, update) { return { matchedCount: Number(Boolean(this.findOneAndUpdate(filter, update))) }; },
    findOneAndDelete(filter) {
      const index = files.findIndex(row => matches(row, filter));
      if (index >= 0) return files.splice(index, 1)[0];
    },
    deleteOne(filter) { return this.findOneAndDelete(filter); },
  };
  const Chunks = {
    find: filter => query(chunks.filter(row => matches(row, filter))),
    insertMany(rows, opts) {
      assert.equal(opts.session, session);
      chunks.push(...rows);
    },
    deleteMany(filter, opts) {
      assert.equal(opts.session, session);
      for (let i = chunks.length - 1; i >= 0; i--) if (matches(chunks[i], filter)) chunks.splice(i, 1);
    },
  };
  const transaction = async fn => {
    const old = files.map(row => ({ ...row })), prev = [...chunks];
    try { return await fn(session); }
    catch (err) {
      files.splice(0, files.length, ...old);
      chunks.splice(0, chunks.length, ...prev);
      throw err;
    }
  };
  const service = createProjectFileService({ Projects, Files, Chunks, transaction, process });
  return { service, Files, Chunks, files, chunks };
}

test("project file count and pagination are bounded and identical bytes are scoped per owner/project", async () => {
  const { service, files } = fixture();
  const document = file("quota.txt", "Lumen quota");
  const checksum = validateUpload(document).checksum;
  files.push({ ...owner, projectId: "8".repeat(24), checksum }, { ...owner, userId: "9".repeat(24), checksum });
  await service.upload(owner, document);
  for (let i = 1; i < limits.files; i++) files.push({ ...owner, _id: String(i) });
  await assert.rejects(service.upload(owner, file("extra.txt", "extra")), /limit reached/);
  const page = await service.list(owner, 1);
  assert.equal(page.total, limits.files);
  assert.equal(page.files.length, Math.min(5, limits.files));
  assert.equal(page.hasNextPage, limits.files > 5);
  await assert.rejects(service.list(owner, 0), { status: 400 });
});

test("deleting a processing file prevents a late worker from publishing chunks", async () => {
  const started = Promise.withResolvers(), finish = Promise.withResolvers();
  const { service, chunks, files } = fixture(async () => {
    started.resolve();
    return finish.promise;
  });
  const upload = service.upload(owner, file("guide.txt", "Lumen"));
  await started.promise;
  await service.remove(owner, String(files[0]._id));
  finish.resolve([{ text: "Lumen" }]);
  await assert.rejects(upload, { status: 404 });
  assert.equal(chunks.length, 0);
  assert.equal(files.length, 0);
});

test("transaction rollback removes partial writes and failed documents can be resubmitted", async () => {
  const { service, files, chunks, Chunks } = fixture();
  const insert = Chunks.insertMany;
  Chunks.insertMany = rows => { chunks.push(rows[0]); throw Error("internal detail"); };
  const document = file("plan.txt", "Lumen");
  const failed = await service.upload(owner, document);
  assert.equal(failed.status, "failed");
  assert.doesNotMatch(failed.errorMessage, /internal detail/);
  assert.equal(chunks.length, 0);
  Chunks.insertMany = insert;
  assert.equal((await service.upload(owner, document)).status, "ready");
  assert.equal(files.length, 1);
  assert.equal(chunks.length, 1);
});

test("authenticated multipart API, ownership, bounded retrieval, safe preview and deletion", async t => {
  const db = fixture();
  const app = createApp({ projectFiles: db.service, service: {
    authenticateAccessToken: async token => ({ id: token === "owner" ? userId : "b".repeat(24) }),
  } });
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/api/projects/";
  function request(suffix = "", token = "owner", method = "GET", body) {
    return fetch(base + projectId + "/files" + suffix, {
      method, body, headers: token ? { Authorization: "Bearer " + token } : {},
    });
  }
  const upload = (token = "owner") => {
    const form = new FormData();
    form.append("file", new Blob(["# Lumen\nVoyage code is amber."], { type: "text/markdown" }), "guide.md");
    return request("", token, "POST", form);
  };
  assert.equal((await request("", "")).status, 401);
  assert.equal((await upload("other")).status, 404);
  const response = await upload();
  assert.equal(response.status, 201);
  const { data: { file: saved } } = await response.json();
  assert.equal(saved.status, "ready");
  assert.equal((await upload()).status, 409);
  assert.equal((await (await request()).json()).data.total, 1);
  assert.equal((await request("/" + saved.id, "other")).status, 404);
  assert.equal((await request("/invalid")).status, 400);
  const preview = (await (await request("/" + saved.id)).json()).data.file;
  assert.match(preview.preview, /Voyage/);
  assert.doesNotMatch(JSON.stringify(preview), /checksum|userId|buffer|fileId/);
  const retrieve = scope => retrieveKnowledge({ ...scope, query: "Lumen voyage" }, db);
  const result = await retrieve(owner);
  assert.equal(result.length, 1);
  assert.equal(result[0].source.name, "guide.md");
  assert.deepEqual(await retrieve({ ...owner, projectId: "2".repeat(24) }), []);
  assert.deepEqual(await retrieve({ ...owner, userId: "b".repeat(24) }), []);
  assert.equal((await request("/" + saved.id, "other", "DELETE")).status, 404);
  assert.equal((await request("/" + saved.id, "owner", "DELETE")).status, 200);
  assert.equal(db.chunks.length, 0);
  assert.deepEqual(await retrieve(owner), []);
  assert.deepEqual(await db.service.available(userId, [saved.sourceKey]), []);
  assert.match(result[0].source.excerpt, /amber/);
});
