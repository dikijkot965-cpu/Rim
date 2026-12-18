export function normalizeBotCommands(commands) {
  if (!Array.isArray(commands) || commands.length > 100) return null;
  const seen = new Set();
  const normalized = [];
  for (const item of commands) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    if (typeof item.command !== 'string' || typeof item.description !== 'string') return null;
    const command = item.command.trim().toLowerCase();
    const description = item.description.trim();
    if (!/^[a-z0-9_]{1,32}$/.test(command) || description.length > 256) return null;
    if (seen.has(command)) return null;
    seen.add(command);
    normalized.push({ command, description });
  }
  return normalized;
}

export function assertUpdatePayloadSize(update, maxBytes = 256 * 1024) {
  let serialized;
  try {
    serialized = JSON.stringify(update);
  } catch {
    throw new TypeError('Bot update is not serializable');
  }
  if (typeof serialized !== 'string') throw new TypeError('Bot update is not serializable');
  const byteLength = new TextEncoder().encode(serialized).byteLength;
  if (byteLength > maxBytes) throw new RangeError('Bot update exceeds the runtime payload limit');
  return byteLength;
}

export function getNextBotCursor(page, pageSize) {
  if (!Array.isArray(page) || !Number.isInteger(pageSize) || pageSize < 1 || page.length < pageSize) return null;
  return page[page.length - 1]?.id ?? null;
}

export function isRuntimeReady(lastSuccessfulTickAt, now = Date.now(), maxAgeMs = 60_000) {
  return Number.isFinite(lastSuccessfulTickAt)
    && lastSuccessfulTickAt > 0
    && Number.isFinite(now)
    && Number.isFinite(maxAgeMs)
    && maxAgeMs > 0
    && now >= lastSuccessfulTickAt
    && now - lastSuccessfulTickAt <= maxAgeMs;
}

export function createOperationTracker() {
  const pending = new Set();
  const failures = [];

  return {
    track(operation) {
      if (typeof operation !== 'function') throw new TypeError('operation must be a function');
      const task = Promise.resolve().then(operation);
      pending.add(task);
      task.then(
        () => pending.delete(task),
        error => {
          failures.push(error);
          pending.delete(task);
        }
      );
      // The tracker owns rejection reporting; prevent fire-and-forget bridge calls
      // from becoming unhandled rejections before drain() observes them.
      task.catch(() => {});
      return task;
    },

    async drain() {
      while (pending.size) {
        await Promise.allSettled([...pending]);
        // Let promise continuations spawned by completed bridge operations enqueue
        // their own bridge calls before deciding that this update is fully drained.
        await Promise.resolve();
      }
      if (failures.length) throw failures.shift();
    }
  };
}
