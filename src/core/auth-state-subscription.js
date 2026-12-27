function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = error.message;
    return message == null ? void 0 : String(message);
  }
  return void 0;
}
function warn(logger, event, label, error) {
  try {
    logger?.warn?.(event, { label, message: errorMessage(error) });
  } catch {
    // Logging must not break auth subscription cleanup or application startup.
  }
}
function bindAuthStateSubscription(client, handler, logger = null, label = "auth") {
  let registration;
  try {
    registration = client?.auth?.onAuthStateChange?.(handler);
  } catch (error) {
    warn(logger, "auth.state.subscribe.failed", label, error);
    return null;
  }
  const subscription = registration?.data?.subscription ?? registration?.subscription
    ?? (typeof registration?.unsubscribe === "function" ? registration : null);
  const unsubscribe = subscription?.unsubscribe;
  if (typeof unsubscribe !== "function") return null;
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    try {
      const result = unsubscribe.call(subscription);
      if (result && typeof result.then === "function") {
        void Promise.resolve(result).catch((error) => warn(logger, "auth.state.unsubscribe.failed", label, error));
      }
    } catch (error) {
      warn(logger, "auth.state.unsubscribe.failed", label, error);
    }
  };
}
export {
  bindAuthStateSubscription
};
