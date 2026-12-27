class DisposableScope {
  onError;
  disposers = [];
  disposed = false;
  timeouts = /* @__PURE__ */ new Set();
  constructor({ onError = () => {
  } } = {}) {
    this.onError = onError;
  }
  add(disposer) {
    if (typeof disposer !== "function") throw new TypeError("Disposer must be a function");
    if (this.disposed) {
      this.#run(disposer);
      return () => {
      };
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
  listen(target, type, listener, options) {
    if (!target || typeof target.addEventListener !== "function") throw new TypeError("Event target is invalid");
    target.addEventListener(type, listener, options);
    return this.add(() => target.removeEventListener(type, listener, options));
  }
  observe(observer, target, options) {
    if (!observer || typeof observer.observe !== "function" || !target) {
      throw new TypeError("Observer or target is invalid");
    }
    observer.observe(target, options);
    return this.add(() => {
      if (typeof observer.unobserve === "function") observer.unobserve(target);
      else observer.disconnect();
    });
  }
  timeout(callback, delay) {
    let cancel;
    const id = setTimeout(() => {
      this.timeouts.delete(id);
      cancel?.();
      if (!this.disposed) this.#run(callback);
    }, delay);
    this.timeouts.add(id);
    cancel = this.add(() => {
      clearTimeout(id);
      this.timeouts.delete(id);
    });
    return cancel;
  }
  #report(error) {
    try {
      this.onError(error);
    } catch {
    }
  }
  #run(disposer) {
    try {
      const result = disposer();
      if (result && typeof result.then === "function") {
        void Promise.resolve(result).catch((error) => this.#report(error));
      }
    } catch (error) {
      this.#report(error);
    }
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const disposer of this.disposers.splice(0).reverse()) disposer();
    for (const id of this.timeouts) clearTimeout(id);
    this.timeouts.clear();
  }
  get size() {
    return this.disposers.length;
  }
}
export {
  DisposableScope
};
