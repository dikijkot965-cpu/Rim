export interface ConfigSource {
  readonly supabaseUrl?: string;
  readonly supabaseAnonKey?: string;
  readonly appVersion?: string;
  readonly requestTimeoutMs?: string;
  readonly pageSize?: string;
}

export interface RimConfig {
  readonly supabaseUrl: string;
  readonly supabaseAnonKey: string;
  readonly appVersion: string;
  readonly requestTimeoutMs: number;
  readonly pageSize: number;
}

interface RuntimeWindow extends Window {
  readonly RIM_CONFIG?: {
    readonly supabaseUrl?: string;
    readonly supabaseAnonKey?: string;
  };
  readonly SUPABASE_URL?: string;
  readonly SUPABASE_ANON_KEY?: string;
}

function required(value: unknown, key: string): string {
  if (!value || typeof value !== 'string') throw new Error(`Missing configuration: ${key}`);
  return value;
}

function finiteNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value || fallback);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = finiteNumber(value, fallback);
  return parsed > 0 ? parsed : fallback;
}

export function readConfig(
  source: ConfigSource = typeof document === 'undefined' ? {} : document.documentElement.dataset
): Readonly<RimConfig> {
  const runtimeWindow = typeof window === 'undefined' ? undefined : window as RuntimeWindow;
  const requestTimeoutMs = positiveNumber(source.requestTimeoutMs, 12000);
  const pageSize = Math.min(100, Math.max(20, finiteNumber(source.pageSize, 50)));

  return Object.freeze({
    supabaseUrl: required(source.supabaseUrl || runtimeWindow?.RIM_CONFIG?.supabaseUrl || runtimeWindow?.SUPABASE_URL, 'supabaseUrl'),
    supabaseAnonKey: required(source.supabaseAnonKey || runtimeWindow?.RIM_CONFIG?.supabaseAnonKey || runtimeWindow?.SUPABASE_ANON_KEY, 'supabaseAnonKey'),
    appVersion: source.appVersion || '2.0.0',
    requestTimeoutMs,
    pageSize
  });
}
