export interface LoggerSink {
  info?: (...args: unknown[]) => void;
  warn?: (...args: unknown[]) => void;
  error?: (...args: unknown[]) => void;
}

export interface LoggerOptions {
  readonly app?: string;
  readonly version?: string;
  readonly sink?: LoggerSink;
}

export type LoggerContext = Record<string, unknown>;

const id = (): string => globalThis.crypto?.randomUUID?.()
  || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export class Logger {
  app: string;
  version: string;
  sink: LoggerSink;

  constructor({ app = 'RIM', version = '2.0.0', sink = console }: LoggerOptions = {}) {
    this.app = app;
    this.version = version;
    this.sink = sink;
  }

  context(extra: LoggerContext = {}): LoggerContext {
    return {
      app: this.app,
      version: this.version,
      correlationId: extra.correlationId || id(),
      at: new Date().toISOString(),
      ...extra
    };
  }

  info(event: string, data: LoggerContext = {}): void {
    this.sink.info?.('[RIM]', event, this.context(data));
  }

  warn(event: string, data: LoggerContext = {}): void {
    this.sink.warn?.('[RIM]', event, this.context(data));
  }

  error(event: string, error: unknown, data: LoggerContext = {}): void {
    const details = error as { readonly name?: unknown; readonly message?: unknown; readonly code?: unknown } | null | undefined;
    this.sink.error?.('[RIM]', event, this.context({
      ...data,
      error: { name: details?.name, message: details?.message, code: details?.code }
    }));
  }
}
