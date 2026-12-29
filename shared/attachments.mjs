export const MB = 1024 * 1024;
export const uploadLimits = { files: 3, fileBytes: 5 * MB, totalBytes: 10 * MB };
export const binaryTypes = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg",
  jpeg: "image/jpeg", webp: "image/webp",
};
export const textExtensions = [
  "txt", "csv", "md", "markdown", "js", "jsx", "ts", "tsx", "mjs", "cjs",
  "py", "java", "c", "cpp", "h", "hpp", "cs", "go", "rs", "rb", "php",
  "html", "css", "json", "sql", "yaml", "yml", "xml", "kt", "swift",
];
export const acceptFiles = [...Object.keys(binaryTypes), ...textExtensions]
  .map(ext => "." + ext).join(",");

export function attachmentType(name) {
  if (!/^[\p{L}\p{N}_][\p{L}\p{N} ._()+-]{0,113}\.[a-z0-9]{1,8}$/iu.test(name) ||
      name.includes("..") || /^(con|prn|aux|nul|com\d|lpt\d)\./i.test(name)) return null;
  const ext = name.split(".").pop().toLowerCase();
  if (Object.hasOwn(binaryTypes, ext)) return binaryTypes[ext];
  return textExtensions.includes(ext) ? "text/plain" : null;
}

export function fileError(files, limits = uploadLimits) {
  if (files.length > limits.files) return `Attach up to ${limits.files} files.`;
  if (files.some(f => !attachmentType(f.name))) return "Unsupported file type or unsafe file name.";
  if (files.some(f => !f.size || f.size > limits.fileBytes))
    return `Choose nonempty files up to ${limits.fileBytes / MB} MB each.`;
  if (files.reduce((n, f) => n + f.size, 0) > limits.totalBytes)
    return `Attachments must total at most ${limits.totalBytes / MB} MB.`;
  return "";
}

export const removeAttachment = (files, index) => files.filter((_, i) => i !== index);
