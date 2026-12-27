/**
 * Registers a Supabase auth-state listener and returns an idempotent disposer.
 * Supports the standard Supabase { data: { subscription } } result and
 * lightweight adapters that return a subscription directly.
 */
export type AuthStateChangeHandler = (event: string, session: unknown) => void;

export interface AuthStateSubscription {
  unsubscribe(): unknown;
}

export interface AuthStateRegistration {
  readonly data?: { readonly subscription?: AuthStateSubscription | null } | null;
  readonly subscription?: AuthStateSubscription | null;
  readonly unsubscribe?: (() => unknown) | null;
}

export interface AuthStateClient {
  readonly auth?: {
    readonly onAuthStateChange?: (handler: AuthStateChangeHandler) => AuthStateRegistration | null | undefined;
  } | null;
}

export interface AuthStateLogger {
  warn?(event: string, context: { readonly label: string; readonly message?: string }): void;
}

function errorMessage(error: unknown): string | undefined {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { readonly message?: unknown }).message;
    return message == null ? undefined : String(message);
  }
  return undefined;
}

function warn(logger: AuthStateLogger | null, event: string, label: string, error?: unknown): void {
  try {
    logger?.warn?.(event, { label, message: errorMessage(error) });
  } catch {
    // Logging must not break auth subscription cleanup or application startup.
  }
}

export function bindAuthStateSubscription(
  client: AuthStateClient | null | undefined,
  handler: AuthStateChangeHandler,
  logger: AuthStateLogger | null = null,
  label = 'auth'
): (() => void) | null {
  let registration: AuthStateRegistration | null | undefined;
  try {
    registration = client?.auth?.onAuthStateChange?.(handler);
  } catch (error: unknown) {
    warn(logger, 'auth.state.subscribe.failed', label, error);
    return null;
  }

  const subscription = registration?.data?.subscription ?? registration?.subscription
    ?? (typeof registration?.unsubscribe === 'function' ? registration : null);
  const unsubscribe = subscription?.unsubscribe;
  if (typeof unsubscribe !== 'function') return null;

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    try {
      const result = unsubscribe.call(subscription);
      if (result && typeof (result as { then?: unknown }).then === 'function') {
        void Promise.resolve(result).catch(error => warn(logger, 'auth.state.unsubscribe.failed', label, error));
      }
    } catch (error: unknown) {
      warn(logger, 'auth.state.unsubscribe.failed', label, error);
    }
  };
}
