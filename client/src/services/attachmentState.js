import { attachmentType, fileError } from "../../../shared/attachments.mjs";

export function canSubmit(text, entries, busy) {
  return !busy && Boolean(text.trim() || entries.length) &&
    entries.every(entry => entry.status === "ready") &&
    !fileError(entries.map(entry => entry.file));
}

export async function checkAttachment(file) {
  const type = attachmentType(file.name);
  if (type?.startsWith("image/")) {
    const image = new Image();
    const url = URL.createObjectURL(file);
    try {
      image.src = url;
      await image.decode();
    } finally {
      URL.revokeObjectURL(url);
    }
  } else if (type === "application/pdf") {
    const header = await file.slice(0, 8).text();
    const trailer = await file.slice(-1024).text();
    if (!header.startsWith("%PDF-") || !/%%EOF\s*$/.test(trailer))
      throw new Error("Invalid PDF");
  } else {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    if (!text.trim() || text.includes("\0")) throw new Error("Invalid text");
  }
}

export function describeAttachment(metadata, file) {
  const { name, size } = metadata;
  const type = metadata.mimeType || attachmentType(name);
  const image = type?.startsWith("image/");
  const label = type === "application/pdf" ? "PDF" : name.split(".").pop().toUpperCase();
  const bytes = size >= 1048576 ? (size / 1048576).toFixed(1) + " MB" :
    Math.ceil(size / 1024) + " KB";
  return { name, image, label, bytes, preview: image && file?.name === name && file.size === size };
}
