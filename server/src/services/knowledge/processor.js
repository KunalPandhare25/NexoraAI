import { operations } from "../monitoring/measurements.js";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";

export class ProcessingError extends Error {}

// Parse untrusted documents in a disposable process without server credentials.
export function processDocument(bytes, ext, max) {
  return new Promise((resolve, reject) => {
    const path = relative => fileURLToPath(new URL(relative, import.meta.url));
    const child = fork(path("worker.js"), [], {
      windowsHide: true, env: {}, serialization: "advanced",
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      execArgv: ["--max-old-space-size=128", "--permission",
        "--allow-fs-read=" + path("."), "--allow-fs-read=" + path("../../../node_modules"),
        "--allow-fs-read=" + path("../../../package.json"),
        ...(ext === "pdf" ? ["--allow-addons"] : [])],
    });
    let observed = false;
    function observe(responded) {
      if (!observed) operations.record("documents", responded);
      observed = true;
    }
    const fail = () => {
      if (observed) return;
      observe(false);
      clearTimeout(timer);
      if (child.pid && child.exitCode === null && child.signalCode === null && !child.killed)
        child.kill("SIGKILL");
      reject(new ProcessingError("Processing failed or exceeded the safety limits."));
    };
    const timer = setTimeout(() => {
      if (observed) child.kill("SIGKILL");
      else fail();
    }, 20000);
    child.once("error", fail);
    child.once("exit", () => { clearTimeout(timer); fail(); });
    child.once("message", result => {
      if (observed) return;
      observe(true);
      if (result.error) reject(new ProcessingError(result.error));
      else resolve(result.pages);
    });
    try {
      child.send({ bytes, ext, max }, error => { if (error) fail(); });
    } catch { fail(); }
  });
}
