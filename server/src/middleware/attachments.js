import multer from "multer";
import { rateLimit } from "express-rate-limit";
import { attachmentType, fileError, uploadLimits } from "../../../shared/attachments.mjs";

function limit(key, max) {
  const value = Number(process.env[key] ?? max);
  if (!Number.isSafeInteger(value) || value < 1 || value > max)
    throw new Error("Invalid upload limit: " + key);
  return value;
}
const limits = {
  files: limit("UPLOAD_MAX_FILES", uploadLimits.files),
  fileBytes: limit("UPLOAD_FILE_BYTES", uploadLimits.fileBytes),
  totalBytes: limit("UPLOAD_TOTAL_BYTES", uploadLimits.totalBytes),
};
const throttle = rateLimit({
  windowMs: 15 * 60_000, limit: 12, standardHeaders: true, legacyHeaders: false,
  message: { message: "Too many uploads. Please try again later." },
});
const parse = multer({
  storage: multer.memoryStorage(), preservePath: true, defParamCharset: "utf8",
  limits: {
    files: limits.files, fileSize: limits.fileBytes + 1, fields: 1,
    fieldSize: 10241, fieldNameSize: 16, parts: limits.files + 2, fieldNestingDepth: 0,
  },
}).array("files", limits.files);

const textMimes = {
  csv: ["text/csv", "application/vnd.ms-excel"], md: ["text/markdown", "text/x-markdown"],
  markdown: ["text/markdown"], js: ["application/javascript", "text/javascript"],
  mjs: ["application/javascript", "text/javascript"], json: ["application/json"],
  css: ["text/css"], html: ["text/html"], xml: ["application/xml", "text/xml"],
  py: ["text/x-python"], java: ["text/x-java-source"], ts: ["text/typescript"],
  c: ["text/x-c"], cpp: ["text/x-c++src", "text/x-c++"], sql: ["application/sql"],
  yaml: ["application/yaml", "text/yaml"], yml: ["application/yaml", "text/yaml"],
};
export function validateFile({ originalname: name, mimetype, buffer: b }) {
  const mimeType = attachmentType(name);
  const ext = name.split(".").pop().toLowerCase();
  const metadata = { name, mimeType, size: b.length };
  const reject = () => { throw new Error("Invalid attachment"); };
  if (!mimeType || !b.length || b.length > limits.fileBytes) reject();
  if (mimeType === "text/plain") {
    if (!["text/plain", "application/octet-stream", ...(textMimes[ext] || [])].includes(mimetype))
      reject();
    const text = new TextDecoder("utf-8", { fatal: true }).decode(b);
    if (!text.trim() || /[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text) ||
        /^(MZ|%PDF-|#!\s*\/.*\b(?:ba)?sh\b)/.test(text)) reject();
    return { metadata, part: { text } };
  }
  if (mimetype !== mimeType) reject();
  const starts = hex => b.subarray(0, hex.length / 2).equals(Buffer.from(hex, "hex"));
  const valid = {
    "image/png": () => starts("89504e470d0a1a0a0000000d49484452") &&
      b.subarray(-8).toString("hex") === "49454e44ae426082",
    "image/jpeg": () => starts("ffd8ff") && b.length > 12 && b.subarray(-2).toString("hex") === "ffd9",
    "image/webp": () => starts("52494646") && b.readUInt32LE(4) === b.length - 8 &&
      /^WEBPVP8[ XL]$/.test(b.toString("latin1", 8, 16)),
    "application/pdf": () => /^%PDF-[12]\.\d/.test(b.toString("latin1", 0, 8)) &&
      /%%EOF\s*$/.test(b.subarray(-1024).toString("latin1")),
  };
  if (!valid[mimeType]()) reject();
  return { metadata, part: { inlineData: { mimeType, data: b.toString("base64") } } };
}

let active = 0;
export function receiveAttachments(req, res, next) {
  if (!req.is("multipart/form-data")) return next();
  return throttle(req, res, error => {
    if (error) return next(error);
    const fail = (status, message) => res.status(status).json({ status: "error", message });
    const length = Number(req.headers["content-length"]);
    if (!Number.isSafeInteger(length) || length < 1 || req.headers["transfer-encoding"])
      return fail(411, "Uploads require a known content length.");
    if (length > limits.totalBytes + 32768) {
      res.set("Connection", "close");
      return fail(413, "Upload too large.");
    }
    if (active >= 3) return fail(429, "Upload capacity reached. Try again shortly.");
    active++;
    const timer = setTimeout(() => req.destroy(), 30000);
    timer.unref();
    const discard = () => {
      for (const file of req.files || []) file.buffer?.fill(0);
      req.files = [];
    };
    res.once("close", () => {
      clearTimeout(timer);
      req.attachments = undefined;
      active--;
    });
    parse(req, res, err => {
      clearTimeout(timer);
      if (res.destroyed || req.aborted) return discard();
      try {
        if (err) return fail(err.code?.startsWith("LIMIT_") ? 413 : 400,
          "Invalid upload or file limit exceeded.");
        if (!req.files?.length || typeof req.body.payload !== "string")
          return fail(400, "Files and a chat payload are required.");
        if (req.files.some(f => !attachmentType(f.originalname)))
          return fail(400, "Unsupported file type or unsafe file name.");
        const problem = fileError(req.files.map(f => ({ name: f.originalname, size: f.size })), limits);
        if (problem) return fail(413, problem);
        req.body = JSON.parse(req.body.payload);
        if (req.body?.action) return fail(400, "Reattach files in a new message.");
        req.attachments = req.files.map(validateFile);
      } catch {
        return fail(400, "Invalid file content, encoding, type or chat payload.");
      } finally {
        discard();
      }
      next();
    });
  });
}
