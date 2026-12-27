const now = () => globalThis.performance?.now?.() ?? Date.now();
function normalizeTimeout(value, fallback) {
  const parsed = Number(value || fallback);
  return Number.isFinite(parsed) ? Math.max(100, parsed) : fallback;
}
function errorMessage(error) {
  if (error instanceof Error) return error.message || "failed";
  if (typeof error === "string" && error) return error;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = error.message;
    return message == null || message === "" ? "failed" : String(message);
  }
  return "failed";
}
class HealthRegistry {
  #checks = /* @__PURE__ */ new Map();
  timeoutMs;
  constructor({ timeoutMs = 8e3 } = {}) {
    this.timeoutMs = normalizeTimeout(timeoutMs, 8e3);
  }
  register(name, check, { timeoutMs = this.timeoutMs } = {}) {
    if (!name || typeof check !== "function") throw new TypeError("Health check requires a name and function");
    const entry = {
      check,
      timeoutMs: normalizeTimeout(timeoutMs, this.timeoutMs)
    };
    this.#checks.set(name, entry);
    return () => {
      if (this.#checks.get(name) !== entry) return false;
      return this.#checks.delete(name);
    };
  }
  async run() {
    const checks = await Promise.all([...this.#checks].map(async ([name, item]) => {
      const started = now();
      let timer;
      try {
        await Promise.race([
          Promise.resolve().then(item.check),
          new Promise((_resolve, reject) => {
            timer = setTimeout(
              () => reject(new Error(`Health check timed out after ${item.timeoutMs}ms`)),
              item.timeoutMs
            );
          })
        ]);
        return { name, status: "ok", durationMs: Math.round(now() - started) };
      } catch (error) {
        return { name, status: "error", durationMs: Math.round(now() - started), message: errorMessage(error) };
      } finally {
        if (timer !== void 0) clearTimeout(timer);
      }
    }));
    return {
      status: checks.every((check) => check.status === "ok") ? "ok" : "degraded",
      checks,
      at: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
}
export {
  HealthRegistry
};
