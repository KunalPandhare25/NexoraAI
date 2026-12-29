import { createHash } from "node:crypto";
import Project from "../models/Project.js";
import ProjectFile from "../models/ProjectFile.js";
import ProjectChunk from "../models/ProjectChunk.js";
import { limits } from "../config/knowledge.js";
import { fileTypes, projectExtension } from "../../../shared/projectFiles.mjs";
import { runMongoTransaction } from "./conversation.service.js";
import { processDocument, ProcessingError } from "./knowledge/processor.js";
import { splitPages } from "./knowledge/retrieval.js";

export class FileError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const missing = () => new FileError(404, "Project or file not found.");
const isId = value => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);
const stale = record => ["pending", "processing"].includes(record.status) &&
  Date.now() - new Date(record.updatedAt).getTime() > 120000;
function present(record) {
  const { originalName, mimeType, size, chunkCount, createdAt, updatedAt, sourceKey } = record;
  const interrupted = stale(record);
  return { id: String(record._id), originalName, mimeType, size, chunkCount, createdAt, updatedAt, sourceKey,
    status: interrupted ? "failed" : record.status,
    errorMessage: interrupted ? "Processing was interrupted. Upload again." : record.errorMessage };
}

export function validateUpload({ originalname, mimetype, buffer }) {
  const ext = projectExtension(originalname);
  if (!ext) throw new FileError(400, "Unsupported file format or unsafe filename.");
  if (!buffer?.length || buffer.length > limits.bytes) throw new FileError(413, "File is empty or too large.");
  const mimeType = fileTypes[ext];
  const allowed = [mimeType, "application/octet-stream"];
  if (!["pdf", "docx"].includes(ext)) allowed.push("text/plain");
  if (ext === "csv") allowed.push("application/vnd.ms-excel");
  if (ext === "sql") allowed.push("text/x-sql", "application/x-sql");
  if (mimeType === "text/markdown") allowed.push("text/x-markdown");
  const prefix = buffer.subarray(0, 16).toString("latin1");
  if (!allowed.includes(mimetype) || /^(MZ|\x7fELF|#!)/.test(prefix) ||
      (ext === "pdf" ? !/^%PDF-[12]\.\d/.test(prefix) || !/%%EOF\s*$/.test(buffer.subarray(-1024).toString("latin1"))
        : ext === "docx" ? !prefix.startsWith("PK\x03\x04") : /^(%PDF-|PK\x03\x04)/.test(prefix)))
    throw new FileError(400, "File content or type does not match the selected format.");
  return { ext, mimeType, checksum: createHash("sha256").update(buffer).digest("hex") };
}

export function createProjectFileService({
  Projects = Project, Files = ProjectFile, Chunks = ProjectChunk, transaction = runMongoTransaction,
  process = processDocument,
} = {}) {
  return {
    async available(userId, keys) {
      const rows = await Files.find({ userId, sourceKey: { $in: keys }, status: "ready" },
        "sourceKey").limit(keys.length).lean();
      return rows.map(row => row.sourceKey);
    },
    async authorize(userId, projectId, fileId) {
      if (!isId(projectId) || (fileId !== undefined && !isId(fileId))) throw new FileError(400, "Invalid ID.");
      if (!await Projects.exists({ _id: projectId, userId })) throw missing();
      return { userId, projectId };
    },
    async upload(owner, file) {
      const { ext, mimeType, checksum } = validateUpload(file);
      const { userId, projectId } = owner;
      const record = await transaction(async session => {
        // Serialize quota reservations and project deletion on the same project document.
        if (!await Projects.findOneAndUpdate({ _id: projectId, userId }, { $inc: { __v: 1 } }, { session }))
          throw missing();
        const duplicate = await Files.findOne({ ...owner, checksum }, "status updatedAt", { session });
        if (duplicate) {
          if (duplicate.status !== "failed" && !stale(duplicate)) throw new FileError(409, "This file is already in the project.");
          await Chunks.deleteMany({ ...owner, fileId: duplicate._id }, { session });
          await Files.deleteOne({ ...owner, _id: duplicate._id }, { session });
        } else if (await Files.countDocuments(owner, { session }) >= limits.files) {
          throw new FileError(409, "Project file limit reached.");
        }
        const [created] = await Files.create([{ ...owner, originalName: file.originalname,
          mimeType, size: file.buffer.length, checksum, status: "pending" }], { session });
        return created;
      });
      const filter = { ...owner, _id: record._id };
      try {
        if (!(await Files.updateOne({ ...filter, status: "pending" }, { $set: { status: "processing" } })).matchedCount)
          throw missing();
        const pages = await process(file.buffer, ext, limits.characters);
        const chunks = splitPages(pages).map(chunk => ({ ...owner, fileId: record._id, ...chunk }));
        return await transaction(async session => {
          const ready = await Files.findOneAndUpdate({ ...filter, status: "processing" },
            { $set: { status: "ready", chunkCount: chunks.length } }, { session, returnDocument: "after" });
          if (!ready) throw missing();
          // Chunks and ready state become visible together or the entire write rolls back.
          await Chunks.insertMany(chunks, { session, ordered: true, limit: 20 });
          return present(ready);
        });
      } catch (error) {
        if (error instanceof FileError) throw error;
        const errorMessage = error instanceof ProcessingError ? error.message : "Could not index document. Upload it again.";
        const failed = await Files.findOneAndUpdate({ ...filter, status: { $in: ["pending", "processing"] } },
          { $set: { status: "failed", errorMessage, chunkCount: 0 } }, { returnDocument: "after" });
        if (!failed) throw missing();
        return present(failed);
      }
    },
    async list(owner, page) {
      if (!Number.isSafeInteger(page) || page < 1 || page > 20) throw new FileError(400, "Invalid page.");
      const limit = 5;
      const [files, total] = await Promise.all([
        Files.find(owner, "originalName mimeType size chunkCount createdAt updatedAt sourceKey status errorMessage").sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
        Files.countDocuments(owner),
      ]);
      return { files: files.map(present), total, page, hasNextPage: total > page * limit,
        limits: { files: limits.files, bytes: limits.bytes, characters: limits.characters } };
    },
    async get(owner, fileId, chunkIndex) {
      if (chunkIndex !== undefined && (typeof chunkIndex !== "string" ||
          !/^(0|[1-9]\d{0,2})$/.test(chunkIndex) || Number(chunkIndex) >= 800))
        throw new FileError(400, "Invalid passage.");
      const record = await Files.findOne({ ...owner, _id: fileId });
      if (!record) throw missing();
      if (chunkIndex !== undefined) {
        if (record.status !== "ready") throw missing();
        const chunk = await Chunks.findOne({ ...owner, fileId, chunkIndex: Number(chunkIndex) },
          "content pageNumber section line").maxTimeMS(1000).lean();
        if (!chunk) throw missing();
        return { ...present(record), preview: chunk.content, pageNumber: chunk.pageNumber,
          section: chunk.section, line: chunk.line };
      }
      const chunks = record.status === "ready" ? await Chunks.find({ ...owner, fileId }, "content overlap")
        .sort({ chunkIndex: 1 }).limit(5).lean() : [];
      return { ...present(record), preview: chunks.map(c => c.content.slice(c.overlap)).join("").slice(0, 4000) };
    },
    async remove(owner, fileId) {
      return transaction(async session => {
        const file = await Files.findOneAndDelete({ ...owner, _id: fileId }, { session });
        if (!file) throw missing();
        await Chunks.deleteMany({ ...owner, fileId }, { session });
        return file.sourceKey;
      });
    },
  };
}
