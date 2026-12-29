import "./env.js";
import { fileDefaults } from "../../../shared/projectFiles.mjs";

function limit(key, fallback, max = fallback, min = 1) {
  const value = Number(process.env[key] ?? fallback);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw Error("Invalid " + key);
  return value;
}

export const memoryLimits = {
  chats: limit("PROJECT_MEMORY_CHATS", 32),
  candidates: limit("PROJECT_MEMORY_CANDIDATES", 160),
  timeout: limit("PROJECT_MEMORY_TIMEOUT_MS", 900, 2000),
  results: limit("PROJECT_MEMORY_RESULTS", 5),
  characters: limit("PROJECT_MEMORY_CHARS", 6000),
};

const size = limit("PROJECT_CHUNK_SIZE", 1600, 3000, 300);
export const limits = {
  files: limit("PROJECT_MAX_FILES", fileDefaults.files),
  bytes: limit("PROJECT_FILE_BYTES", fileDefaults.bytes),
  characters: limit("PROJECT_TEXT_CHARS", 600000, 1000000),
  chunks: limit("PROJECT_MAX_CHUNKS", 500, 800),
  concurrency: limit("PROJECT_PROCESSORS", 2, 4),
  size, overlap: limit("PROJECT_CHUNK_OVERLAP", 120, Math.floor(size / 2), 0),
  context: limit("PROJECT_CONTEXT_CHARS", 6400, 10000, 500),
  results: limit("PROJECT_CONTEXT_RESULTS", 4, 6),
};
