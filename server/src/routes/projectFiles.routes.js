import { Router } from "express";
import multer from "multer";
import { rateLimit } from "express-rate-limit";
import { createProjectFileService, FileError } from "../services/projectFiles.service.js";
import { limits } from "../config/knowledge.js";

const parse = multer({
  storage: multer.memoryStorage(), preservePath: true, defParamCharset: "utf8",
  limits: { files: 1, fileSize: limits.bytes + 1, fields: 0, parts: 2, fieldNameSize: 16 },
}).single("file");

let active = 0;
export function createFileRouter(service = createProjectFileService()) {
  const router = Router({ mergeParams: true });
  const throttle = rateLimit({ windowMs: 15 * 60000, limit: 30, standardHeaders: true,
    legacyHeaders: false, message: { message: "Upload limit reached. Try again later." } });
  const authorize = async (req, res, next) => {
    res.locals.owner = await service.authorize(req.authUser.id, req.params.id, req.params.fileId);
    next();
  };
  router.post("/", throttle, authorize, async (req, res) => {
    const length = Number(req.headers["content-length"]);
    if (!req.is("multipart/form-data") || !Number.isSafeInteger(length) || length <= 0 || req.headers["transfer-encoding"])
      throw new FileError(400, "A multipart file with a known length is required.");
    if (length > limits.bytes + 32768) throw new FileError(413, "File exceeds the upload limit.");
    if (active >= limits.concurrency) throw new FileError(429, "Processors are busy. Try again shortly.");
    active++;
    const timeout = setTimeout(() => req.destroy(), 30000);
    try {
      await new Promise((resolve, reject) => parse(req, res, err => err
        ? reject(new FileError(400, "Upload one supported file within the size limit.")) : resolve()));
      clearTimeout(timeout);
      if (!req.file) throw new FileError(400, "Select a file.");
      const file = await service.upload(res.locals.owner, req.file);
      res.status(201).json({ data: { file } });
    } finally {
      clearTimeout(timeout);
      req.file?.buffer.fill(0);
      req.file = undefined;
      active--;
    }
  });
  router.get("/", authorize, async (req, res) => {
    res.json({ data: await service.list(res.locals.owner, Number(req.query.page ?? 1)) });
  });
  router.get("/:fileId", authorize, async (req, res) => {
    res.json({ data: { file: await service.get(res.locals.owner, req.params.fileId, req.query.chunkIndex) } });
  });
  router.delete("/:fileId", authorize, async (req, res) => {
    const sourceKey = await service.remove(res.locals.owner, req.params.fileId);
    res.json({ data: { sourceKey } });
  });
  router.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.code === 11000) return res.status(409).json({ message: "This file is already in the project." });
    res.status(err instanceof FileError ? err.status : 500)
      .json({ message: err instanceof FileError ? err.message : "Project file operation failed." });
  });
  return router;
}
