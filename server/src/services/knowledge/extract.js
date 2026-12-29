import { fromBufferPromise } from "yauzl";
import { crc32 } from "node:zlib";
import { SaxesParser } from "saxes";
import { parse } from "csv-parse/sync";

const MB = 1024 * 1024;
export class DocumentError extends Error {}
function reject(message = "Unsupported or damaged document.") {
  throw new DocumentError(message);
}
const decode = bytes => new TextDecoder("utf8", { fatal: true }).decode(bytes);

async function wordText(bytes, max) {
  const zip = await fromBufferPromise(bytes, { strictFileNames: true, validateEntrySizes: true });
  const names = new Set();
  let total = 0, document, types;
  try {
    if (zip.entryCount > 500) reject();
    for await (const entry of zip.eachEntry()) {
      const { fileName: name, compressedSize, uncompressedSize } = entry;
      total += uncompressedSize;
      if (names.has(name) || entry.isEncrypted() || ![0, 8].includes(entry.compressionMethod) ||
          /(?:^\/|\\|\.\.|:|vbaProject|activeX|embeddings\/|\.(?:exe|zip|jar|dll|js|bin)$)/i.test(name) ||
          total > 32 * MB || uncompressedSize > 8 * MB ||
          uncompressedSize > Math.max(65536, compressedSize * 150)) reject("Unsafe or oversized DOCX archive.");
      names.add(name);
      // Other entries, including images and relationships, are never decompressed or followed.
      if (!["word/document.xml", "[Content_Types].xml"].includes(name)) continue;
      const stream = await zip.openReadStreamPromise(entry);
      let size = 0;
      const parts = [];
      for await (const part of stream) {
        size += part.length;
        if (size > uncompressedSize || size > 8 * MB) reject();
        parts.push(part);
      }
      const xml = Buffer.concat(parts);
      if (size !== uncompressedSize || crc32(xml) !== entry.crc32) reject();
      if (name === "word/document.xml") document = decode(xml);
      else types = decode(xml);
    }
  } finally {
    zip.close();
  }
  if (!document || !types?.includes("wordprocessingml.document.main+xml") ||
      /macroEnabled|vbaProject|<!DOCTYPE|<!ENTITY/i.test(types) || /<!DOCTYPE|<!ENTITY/i.test(document)) reject();
  const parser = new SaxesParser({ xmlns: true });
  let depth = 0, inText = false, word = false, text = "";
  const isWord = node => /\/(?:wordprocessingml\/2006\/main|wordprocessingml\/main)$/.test(node.uri);
  parser.on("doctype", () => reject());
  parser.on("opentag", node => {
    if (++depth > 96) reject();
    if (!isWord(node)) return;
    if (node.local === "document" && depth === 1) word = true;
    if (node.local === "t") inText = true;
    if (node.local === "tab") text += "\t";
    if (node.local === "br") text += "\n";
  });
  parser.on("text", part => {
    if (inText) text += part;
    if (text.length > max) reject("Extracted text exceeds the project file limit.");
  });
  parser.on("closetag", node => {
    depth--;
    if (!isWord(node)) return;
    if (node.local === "t") inText = false;
    if (node.local === "p") text += "\n";
  });
  parser.write(document).close();
  if (!word) reject();
  return text;
}

async function pdfText(bytes, max) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true,
    useSystemFonts: false, useWorkerFetch: false, stopAtErrors: true,
    enableXfa: false, maxImageSize: 0, verbosity: 0,
  });
  const pages = [];
  let length = 0;
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 400) reject("PDF exceeds the 400-page limit.");
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      let text = "";
      for await (const batch of page.streamTextContent()) {
        for (const item of batch.items) {
          if (typeof item.str !== "string") continue;
          text += item.str + (item.hasEOL ? "\n" : " ");
          if (length + text.length > max) reject("Extracted text exceeds the project file limit.");
        }
      }
      page.cleanup();
      length += text.length;
      if (text.trim()) pages.push({ text, pageNumber });
    }
    if (!pages.length) reject("No readable PDF text. Scanned pages require OCR before upload.");
    return pages;
  } finally {
    await task.destroy();
  }
}

export async function extract(bytes, ext, max) {
  if (ext === "pdf") return pdfText(bytes, max);
  const text = ext === "docx" ? await wordText(bytes, max) : decode(bytes);
  if (text.length > max) reject("Extracted text exceeds the project file limit.");
  if (!text.trim()) reject("This file contains no readable text.");
  if (/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text) ||
      /^(MZ|%PDF-|#!|PK\x03\x04|\x7fELF)/i.test(text.trimStart())) reject();
  if (ext === "json") JSON.parse(text);
  if (ext === "csv") {
    const rows = parse(text, { skip_empty_lines: true, max_record_size: 65536 });
    if (!rows.length || rows[0].length < 2) reject("Expected comma-separated columns.");
  }
  if (ext === "sql" && !/\b(select|insert|alter|update|delete|create|drop|with|grant|begin|merge|truncate|declare|set|exec|use|show)\b/i.test(text))
    reject("Expected SQL text.");
  return [{ text }];
}
