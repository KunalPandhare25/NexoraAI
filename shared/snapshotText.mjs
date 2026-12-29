export function clean(value) {
  return typeof value === "string" ? value
    // oxlint-disable-next-line no-control-regex -- remove control bytes but retain tabs and newlines
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\bBearer\s+[\w.~+/-]+=*|\b(?:sk-|AIza|ghp_|github_pat_)[\w-]{16,}|\beyJ[\w-]+\.[\w-]+\.[\w-]+/gi, "[redacted]")
    .replace(/\b(api[_-]?key|access[_-]?token|refresh[_-]?token|token)(["']?\s*[:=]\s*["']?)[^\s"'&,;]+/gi, "$1$2[redacted]") : "";
}
