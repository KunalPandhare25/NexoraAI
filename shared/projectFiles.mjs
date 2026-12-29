export const fileTypes = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain", md: "text/markdown", markdown: "text/markdown",
  csv: "text/csv", json: "application/json", sql: "application/sql",
};
export const fileAccept = Object.keys(fileTypes).map(ext => "." + ext).join(",");
export const fileDefaults = { files: 20, bytes: 10 * 1024 * 1024 };

export function projectExtension(name) {
  if (typeof name !== "string" || !/^[\p{L}\p{N}_][\p{L}\p{M}\p{N} ._()+-]{0,113}\.[a-z]+$/iu.test(name)
      || name.length > 124 || name.includes("..") || /^(con|prn|aux|nul|com\d|lpt\d)\./i.test(name)) return null;
  const ext = name.split(".").at(-1).toLowerCase();
  return Object.hasOwn(fileTypes, ext) ? ext : null;
}
