import ProjectChunk from "../../models/ProjectChunk.js";
import ProjectFile from "../../models/ProjectFile.js";
import { limits } from "../../config/knowledge.js";
import { ProcessingError } from "./processor.js";

const stop = new Set("the a an to of or in on for and is it what how are does which was this with from that my can you please tell about project files file document".split(" "));
const lexemes = text => text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}_]+/gu) || [];
const searchable = word => word.length <= 64 && !stop.has(word);
export const tokens = text => lexemes(text).filter(searchable);

// Keep only query terms. Memory uses coverage alone, passages also reward repeated hits.
export function termScore(text, words, wanted, passages = false) {
  const found = new Set();
  let frequency = 0;
  for (const term of lexemes(text)) {
    if (!wanted.has(term) || !searchable(term)) continue;
    found.add(term);
    frequency++;
    if (found.size === wanted.size && (!passages || frequency >= 9)) break;
  }
  const coverage = wanted.size === words.length ? found.size : words.filter(word => found.has(word)).length;
  return passages ? coverage * 10 + Math.min(9, frequency) : coverage;
}
const unique = values => [...new Set(values)];

export function splitPages(pages, options = limits) {
  const chunks = [];
  let total = 0;
  for (const page of pages) {
    const text = page.text.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f]/g, "")
      .normalize("NFC").trimEnd();
    total += text.length;
    if (total > options.characters) throw new ProcessingError("Extracted text exceeds the project file limit.");
    let start = 0, previousEnd = 0, line = 1, section;
    while (start < text.length) {
      let end = Math.min(text.length, start + options.size);
      if (end < text.length) {
        const minimum = start + Math.floor(options.size * 0.6);
        const window = text.slice(minimum, end);
        for (const boundary of ["\n\n", "\n", ". ", " "]) {
          const cut = window.lastIndexOf(boundary);
          if (cut >= 0) { end = minimum + cut + boundary.length; break; }
        }
        if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
      }
      const content = text.slice(start, end);
      const heading = /^#{1,6}[ \t]+(.{1,120})$/m.exec(content);
      if (heading) section = heading[1].trim();
      if (content.trim()) {
        if (chunks.length >= options.chunks) throw new ProcessingError("Document exceeds the chunk limit.");
        chunks.push({
          chunkIndex: chunks.length, content, terms: unique(tokens(content)), offset: start,
          overlap: previousEnd - start, pageNumber: page.pageNumber, section, line,
        });
      }
      if (end === text.length) break;
      let next = end - options.overlap;
      if (/[\uDC00-\uDFFF]/.test(text[next])) next--;
      line += text.slice(start, next).split("\n").length - 1;
      previousEnd = end;
      start = next;
    }
  }
  if (!chunks.length) throw new ProcessingError("No readable text found.");
  return chunks;
}

// Return an offset in the original text, even when NFKC changes token length.
export function firstMatch(text, wanted) {
  for (const match of text.matchAll(/[\p{L}\p{N}_]+/gu)) {
    if (wanted.has(match[0].normalize("NFKC").toLowerCase())) return match.index;
  }
}

export function rankPassages(rows, files, words, options = limits) {
  const ready = new Map(files.map(file => [String(file._id), file]));
  const wanted = new Set(words);
  const scored = [];
  for (const row of rows) {
    if (!ready.has(String(row.fileId))) continue;
    const score = termScore(row.content, words, wanted, true);
    if (score) scored.push({ row, score });
  }
  scored.sort((a, b) => b.score - a.score || a.row.chunkIndex - b.row.chunkIndex);
  let available = options.context;
  const chosen = [], seen = new Set(), ranges = [];
  for (const { row, score } of scored) {
    const file = ready.get(String(row.fileId));
    if (!file || !score) continue;
    let start = row.offset, end = row.offset + row.content.length;
    for (const range of ranges) {
      if (range.file !== file || range.page !== row.pageNumber || range.end <= start || range.start >= end) continue;
      if (range.start <= start) start = range.end;
      else end = range.start;
    }
    if (start >= end) continue;
    const raw = row.content.slice(start - row.offset, end - row.offset);
    const content = raw.trim();
    start += raw.length - raw.trimStart().length;
    const normalized = content.replace(/\s+/g, " ").toLowerCase();
    if (seen.has(normalized) || (raw !== row.content && !tokens(content).some(term => wanted.has(term)))) continue;
    const reference = { name: file.originalName, pageNumber: row.pageNumber, section: row.section,
      line: row.line + row.content.slice(0, start - row.offset).split("\n").length - 1 };
    const remaining = available - JSON.stringify({ ...reference, content: "" }).length - 8;
    if (remaining < 60) break;
    const match = firstMatch(content, wanted) ?? 0;
    const begin = Math.max(0, Math.min(match - 90, content.length - remaining));
    let passage = content.slice(begin, begin + remaining);
    while (JSON.stringify(passage).length - 2 > remaining) passage = passage.slice(0, Math.floor(passage.length * 0.9));
    if (passage !== content && !tokens(passage).some(term => wanted.has(term))) continue;
    const excerptStart = Math.max(0, match - begin - 60);
    reference.line += content.slice(0, begin + excerptStart).split("\n").length - 1;
    const text = JSON.stringify({ ...reference, content: passage });
    available -= text.length + 2;
    chosen.push({ text, source: { ...reference, sourceKey: file.sourceKey, chunkIndex: row.chunkIndex,
      excerpt: passage.slice(excerptStart, excerptStart + 220) } });
    seen.add(normalized);
    ranges.push({ file, page: row.pageNumber, start, end });
    if (chosen.length === options.results) break;
  }
  return chosen;
}

// The retrieval contract is independent of ranking strategy. No query text becomes a Mongo expression.
export async function retrieveKnowledge({ userId, projectId, query, session },
  { Chunks = ProjectChunk, Files = ProjectFile } = {}) {
  const words = unique(tokens(query)).slice(0, 16);
  if (!words.length) return [];
  const owner = { userId, projectId };
  const files = await Files.find({ ...owner, status: "ready" },
    "originalName sourceKey").limit(20).maxTimeMS(600).session(session).lean();
  if (!files.length) return [];
  const rows = await Chunks.find({ ...owner, terms: { $in: words } },
    "fileId chunkIndex content offset pageNumber section line -_id")
    .hint({ userId: 1, projectId: 1, terms: 1 }).limit(96).maxTimeMS(900).session(session).lean();
  return rankPassages(rows, files, words);
}
