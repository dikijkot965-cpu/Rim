const id = () => globalThis.crypto?.randomUUID?.() || \`\${Date.now().toString(36)}-\${Math.random().toString(36).slice(2)}\`;
class Logger {
  app;
  version;
  sink;
  constructor({ app = "RIM", version = "2.0.0", sink = console } = {}) {
    this.app = app;
    this.version = version;
    this.sink = sink;
  }
  context(extra = {}) {
    return {
      app: this.app,
      version: this.version,
      correlationId: extra.correlationId || id(),
      at: (/* @__PURE__ */ new Date()).toISOString(),
      ...extra
    };
  }
  info(event, data = {}) {
    this.sink.info?.("[RIM]", event, this.context(data));
  }
  warn(event, data = {}) {
    this.sink.warn?.("[RIM]", event, this.context(data));
  }
  error(event, error, data = {}) {
    const details = error;
    this.sink.error?.("[RIM]", event, this.context({
      ...data,
      error: { name: details?.name, message: details?.message, code: details?.code }
    }));
  }
}
export {
  Logger
};
