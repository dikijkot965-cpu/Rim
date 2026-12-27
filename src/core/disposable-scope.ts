/**
 * Small deterministic lifecycle owner for listeners, observers and async UI work.
 * Disposers run in reverse registration order and are idempotent.
 */
export type Disposer = () => void | PromiseLike<unknown>;
export type Dispose = () => void;

export interface DisposableObserver<T extends object = object, O = unknown> {
  observe(target: T, options?: O): void;
  disconnect(): void;
  unobserve?(target: T): void;
}

export interface DisposableScopeOptions {
  readonly onError?: (error: unknown) => void;
}

export class DisposableScope {
  onError: (error: unknown) => void;
  disposers: Dispose[] = [];
  disposed = false;
  timeouts = new Set<ReturnType<typeof setTimeout>>();

  constructor({ onError = () => {} }: DisposableScopeOptions = {}) {
    this.onError = onError;
  }

  add(disposer: Disposer): Dispose {
    if (typeof disposer !== 'function') throw new TypeError('Disposer must be a function');
    if (this.disposed) {
      this.#run(disposer);
      return () => {};
    }
    let active = true;
    const wrapped = () => {
      if (!active) return;
      active = false;
      const index = this.disposers.indexOf(wrapped);
      if (index !== -1) this.disposers.splice(index, 1);
      this.#run(disposer);
    };
    this.disposers.push(wrapped);
    return wrapped;
  }

  listen<T extends EventTarget>(
    target: T,
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ): Dispose {
    if (!target || typeof target.addEventListener !== 'function') throw new TypeError('Event target is invalid');
    target.addEventListener(type, listener, options);
    return this.add(() => target.removeEventListener(type, listener, options));
  }

  observe<T extends object, O = unknown>(
    observer: DisposableObserver<T, O>,
    target: T,
    options?: NoInfer<O>
  ): Dispose {
    if (!observer || typeof observer.observe !== 'function' || !target) {
      throw new TypeError('Observer or target is invalid');
    }
    observer.observe(target, options);
    return this.add(() => {
      if (typeof observer.unobserve === 'function') observer.unobserve(target);
      else observer.disconnect();
    });
  }

  timeout(callback: Disposer, delay: number): Dispose {
    let cancel: Dispose | undefined;
    const id = setTimeout(() => {
      this.timeouts.delete(id);
      cancel?.();
      if (!this.disposed) this.#run(callback);
    }, delay);
    this.timeouts.add(id);
    cancel = this.add(() => { clearTimeout(id); this.timeouts.delete(id); });
    return cancel;
  }

  #report(error: unknown): void {
    try { this.onError(error); } catch { /* Error reporting must never interrupt cleanup. */ }
  }

  #run(disposer: Disposer): void {
    try {
      const result = disposer();
      if (result && typeof result.then === 'function') {
        void Promise.resolve(result).catch(error => this.#report(error));
      }
    } catch (error) { this.#report(error); }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const disposer of this.disposers.splice(0).reverse()) disposer();
    for (const id of this.timeouts) clearTimeout(id);
    this.timeouts.clear();
  }

  get size(): number { return this.disposers.length; }
}
