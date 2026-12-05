/**
 * Registers a Supabase auth-state listener and returns an idempotent disposer.
 * Supports the standard Supabase { data: { subscription } } result and
 * lightweight adapters that return a subscription directly.
 */
export function bindAuthStateSubscription(client, handler, logger = null, label = 'auth') {
  let registration;
  try {
    registration = client?.auth?.onAuthStateChange?.(handler);
  } catch (error) {
    logger?.warn?.('auth.state.subscribe.failed', { label, message: error?.message });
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
        result.catch(error => logger?.warn?.('auth.state.unsubscribe.failed', { label, message: error?.message }));
      }
    } catch (error) {
      logger?.warn?.('auth.state.unsubscribe.failed', { label, message: error?.message });
    }
  };
}
