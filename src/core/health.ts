const now = (): number => globalThis.performance?.now?.() ?? Date.now();

export type HealthCheck = () => unknown | PromiseLike<unknown>;
export type HealthCheckStatus = 'ok' | 'error';
export type HealthReportStatus = 'ok' | 'degraded';

export interface HealthRegistryOptions {
  readonly timeoutMs?: number | string;
}

export interface HealthCheckOptions {
  readonly timeoutMs?: number | string;
}

export interface HealthCheckResult {
  readonly name: string;
  readonly status: HealthCheckStatus;
  readonly durationMs: number;
  readonly message?: string;
}

export interface HealthReport {
  readonly status: HealthReportStatus;
  readonly checks: readonly HealthCheckResult[];
  readonly at: string;
}

interface RegisteredHealthCheck {
  readonly check: HealthCheck;
  readonly timeoutMs: number;
}

function normalizeTimeout(value: number | string | undefined, fallback: number): number {
  const parsed = Number(value || fallback);
  return Number.isFinite(parsed) && parsed > 0 ? Math.max(100, parsed) : fallback;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || 'failed';
  if (typeof error === 'string' && error) return error;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { readonly message?: unknown }).message;
    return message == null || message === '' ? 'failed' : String(message);
  }
  return 'failed';
}

export class HealthRegistry {
  #checks = new Map<string, RegisteredHealthCheck>();
  readonly timeoutMs: number;

  constructor({ timeoutMs = 8000 }: HealthRegistryOptions = {}) {
    this.timeoutMs = normalizeTimeout(timeoutMs, 8000);
  }

  register(name: string, check: HealthCheck, { timeoutMs = this.timeoutMs }: HealthCheckOptions = {}): () => boolean {
    if (!name || typeof check !== 'function') throw new TypeError('Health check requires a name and function');
    const entry: RegisteredHealthCheck = {
      check,
      timeoutMs: normalizeTimeout(timeoutMs, this.timeoutMs)
    };
    this.#checks.set(name, entry);
    return () => {
      // A stale disposer must not remove a newer registration with the same name.
      if (this.#checks.get(name) !== entry) return false;
      return this.#checks.delete(name);
    };
  }

  async run(): Promise<HealthReport> {
    const checks = await Promise.all([...this.#checks].map(async ([name, item]): Promise<HealthCheckResult> => {
      const started = now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.resolve().then(item.check),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () => reject(new Error(`Health check timed out after ${item.timeoutMs}ms`)),
              item.timeoutMs
            );
          })
        ]);
        return { name, status: 'ok', durationMs: Math.round(now() - started) };
      } catch (error: unknown) {
        return { name, status: 'error', durationMs: Math.round(now() - started), message: errorMessage(error) };
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    }));
    return {
      status: checks.every(check => check.status === 'ok') ? 'ok' : 'degraded',
      checks,
      at: new Date().toISOString()
    };
  }
}
