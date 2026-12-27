/**
 * Registers a Supabase auth-state listener and returns an idempotent disposer.
 * Supports the standard Supabase { data: { subscription } } result and
 * lightweight adapters that return a subscription directly.
 */
function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = error.message;
    return message == null ? undefined : String(message);
  }
  return undefined;
}
function warn(logger, event, label, error) {
  try {
    logger?.warn?.(event, { label, message: errorMessage(error) });
  } catch {
    // Logging must not break auth subscription cleanup or application startup.
  }
}
export function bindAuthStateSubscription(client, handler, logger = null, label = 'auth') {
  let registration;
  try {
    registration = client?.auth?.onAuthStateChange?.(handler);
  } catch (error) {
    warn(logger, 'auth.state.subscribe.failed', label, error);
    return null;
  }
  const subscription = registration?.data?.subscription ?? registration?.subscription
    ?? (typeof registration?.unsubscribe === 'function' ? registration : null);
  if (typeof subscription?.unsubscribe !== 'function') return null;
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    try {
      const result = subscription.unsubscribe();
      if (result && typeof result.then === 'function') {
        void Promise.resolve(result).catch(error => warn(logger, 'auth.state.unsubscribe.failed', label, error));
      }
    } catch (error) {
      warn(logger, 'auth.state.unsubscribe.failed', label, error);
    }
  };
}
