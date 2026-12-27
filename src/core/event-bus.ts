/**
 * Synchronous event bus.
 *
 * Handlers are invoked synchronously and never block the publisher. Returned
 * promises are observed so an async subscriber rejection cannot become an
 * unhandled rejection. Use an explicit async use case when callers must await
 * subscriber completion.
 */
export type EventHandler<Payload> = (payload: Payload) => unknown;
export type EventUnsubscribe = () => void;

export interface EventSubscriptionOptions {
  readonly signal?: AbortSignal;
  readonly once?: boolean;
}

export interface EventBusOptions<EventKey extends PropertyKey> {
  readonly onError?: (error: unknown, type: EventKey) => void;
}

interface ListenerEntry {
  readonly handler: (payload: never) => unknown;
  readonly once: boolean;
  off: EventUnsubscribe | null;
}

export class EventBus<Events extends object = Record<string, unknown>> {
  #listeners = new Map<keyof Events, Set<ListenerEntry>>();
  #onError: (error: unknown, type: keyof Events) => void;

  constructor({ onError }: EventBusOptions<keyof Events> = {}) {
    this.#onError = onError || ((error, type) => {
      console.error('[RIM] event subscriber failed', type, error);
    });
  }

  #report(error: unknown, type: keyof Events): void {
    try {
      this.#onError(error, type);
    } catch {
      // Error reporting must never break event dispatch.
    }
  }

  on<K extends keyof Events>(
    type: K,
    handler: EventHandler<Events[K]>,
    { signal, once = false }: EventSubscriptionOptions = {}
  ): EventUnsubscribe {
    if (typeof handler !== 'function') throw new TypeError('Event handler must be a function');
    if (signal?.aborted) return () => {};

    let bucket = this.#listeners.get(type);
    if (!bucket) {
      bucket = new Set();
      this.#listeners.set(type, bucket);
    }

    const entry: ListenerEntry = { handler: handler as (payload: never) => unknown, once, off: null };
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

  once<K extends keyof Events>(
    type: K,
    handler: EventHandler<Events[K]>,
    options: EventSubscriptionOptions = {}
  ): EventUnsubscribe {
    return this.on(type, handler, { ...options, once: true });
  }

  emit<K extends keyof Events>(type: K, payload: Events[K]): number {
    const bucket = this.#listeners.get(type);
    if (!bucket?.size) return 0;

    let delivered = 0;
    for (const entry of [...bucket]) {
      if (!bucket.has(entry)) continue;
      if (entry.once) entry.off?.();

      try {
        const result = (entry.handler as (value: Events[K]) => unknown)(payload);
        delivered += 1;
        if (result !== null && (typeof result === 'object' || typeof result === 'function')) {
          void Promise.resolve(result).catch(error => this.#report(error, type));
        }
      } catch (error) {
        this.#report(error, type);
      }
    }

    return delivered;
  }

  listenerCount(type: keyof Events): number {
    return this.#listeners.get(type)?.size || 0;
  }

  clear(type?: keyof Events): void {
    const buckets = type === undefined
      ? [...this.#listeners.values()]
      : [this.#listeners.get(type)].filter((bucket): bucket is Set<ListenerEntry> => Boolean(bucket));

    for (const bucket of buckets) {
      for (const entry of [...bucket]) entry.off?.();
    }

    if (type === undefined) this.#listeners.clear();
  }

  dispose(): void {
    this.clear();
  }
}
