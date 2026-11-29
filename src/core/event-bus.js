/**
 * Synchronous event bus.
 *
 * Handlers are invoked synchronously and never block the publisher. Returned
 * promises are observed so an async subscriber rejection cannot become an
 * unhandled rejection. Use an explicit async use case when callers must await
 * subscriber completion.
 */
export class EventBus {
  #listeners = new Map();
  #onError;

  constructor({ onError } = {}) {
    this.#onError = onError || ((error, type) => {
      console.error('[RIM] event subscriber failed', type, error);
    });
  }

  #report(error, type) {
    try {
      this.#onError(error, type);
    } catch {
      // Error reporting must never break event dispatch.
    }
  }

  on(type, handler, { signal, once = false } = {}) {
    if (typeof handler !== 'function') {
      throw new TypeError('Event handler must be a function');
    }
    if (signal?.aborted) return () => {};

    let bucket = this.#listeners.get(type);
    if (!bucket) {
      bucket = new Set();
      this.#listeners.set(type, bucket);
    }

    const entry = { handler, once, off: null };
    bucket.add(entry);

    const off = () => {
      if (!bucket.delete(entry)) return;
      if (this.#listeners.get(type) === bucket && bucket.size === 0) {
        this.#listeners.delete(type);
      }
      signal?.removeEventListener('abort', off);
      entry.off = null;
    };

    entry.off = off;
    signal?.addEventListener('abort', off, { once: true });
    return off;
  }

  once(type, handler, options = {}) {
    return this.on(type, handler, { ...options, once: true });
  }

  emit(type, payload) {
    const bucket = this.#listeners.get(type);
    if (!bucket?.size) return 0;

    let delivered = 0;
    for (const entry of [...bucket]) {
      if (!bucket.has(entry)) continue;

      // Remove once-listeners before invocation to make re-entrant emit safe.
      if (entry.once) entry.off?.();

      try {
        const result = entry.handler(payload);
        delivered += 1;

        if (result !== null && (typeof result === 'object' || typeof result === 'function')) {
          // Promise.resolve also safely assimilates custom thenables.
          void Promise.resolve(result).catch(error => this.#report(error, type));
        }
      } catch (error) {
        this.#report(error, type);
      }
    }

    return delivered;
  }

  listenerCount(type) {
    return this.#listeners.get(type)?.size || 0;
  }

  clear(type) {
    const buckets = type === undefined
      ? [...this.#listeners.values()]
      : [this.#listeners.get(type)].filter(Boolean);

    for (const bucket of buckets) {
      for (const entry of [...bucket]) entry.off?.();
    }

    if (type === undefined) this.#listeners.clear();
  }

  dispose() {
    this.clear();
  }
}
