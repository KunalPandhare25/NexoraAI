// Only best-effort telemetry uses this counter. Required audit writes stay in
// the request transaction. Keep no references to request bodies or events.
let pending = 0;
const waiting = new Set();

export async function trackWrite(operation) {
  pending++;
  try {
    return await operation();
  } finally {
    if (--pending === 0) {
      for (const resolve of waiting) resolve(true);
      waiting.clear();
    }
  }
}

export async function drainWrites(timeoutMs = 10000) {
  if (!pending) return true;
  let finish, timer;
  try {
    return await new Promise(resolve => {
      finish = resolve;
      waiting.add(resolve);
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
  } finally {
    waiting.delete(finish);
    clearTimeout(timer);
  }
}
