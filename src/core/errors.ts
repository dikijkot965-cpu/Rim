export interface RimErrorOptions extends ErrorOptions {
  readonly retryable?: boolean;
  readonly correlationId?: string | null;
}

export class RimError extends Error {
  readonly code: unknown;
  readonly retryable: boolean;
  readonly correlationId: string | null;

  constructor(code: unknown, message: string, options: RimErrorOptions = {}) {
    super(message, options);
    this.name = 'RimError';
    this.code = code;
    this.retryable = Boolean(options.retryable);
    this.correlationId = options.correlationId || null;
  }
}

export function normalizeError(error: unknown, correlationId?: string | null): RimError {
  if (error instanceof RimError) return error;
  const details = error as { readonly code?: unknown; readonly message?: unknown } | null | undefined;
  return new RimError(
    details?.code || 'UNEXPECTED',
    String(details?.message || 'Неизвестная ошибка'),
    { cause: error, correlationId }
  );
}
