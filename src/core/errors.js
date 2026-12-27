class RimError extends Error {
  code;
  retryable;
  correlationId;
  constructor(code, message, options = {}) {
    super(message, options);
    this.name = "RimError";
    this.code = code;
    this.retryable = Boolean(options.retryable);
    this.correlationId = options.correlationId || null;
  }
}
function normalizeError(error, correlationId) {
  if (error instanceof RimError) return error;
  const details = error;
  return new RimError(
    details?.code || "UNEXPECTED",
    String(details?.message || "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430"),
    { cause: error, correlationId }
  );
}
export {
  RimError,
  normalizeError
};
