/** Small application container. Providers are lazy singletons by default. */
export type DependencyToken = PropertyKey | object;
type ExtensionDependencyToken = Exclude<DependencyToken, string>;

export class Container<Bindings extends object = Record<string, unknown>> {
  #providers = new Map<DependencyToken, (container: this) => unknown>();
  #instances = new Map<DependencyToken, unknown>();
  #resolving: DependencyToken[] = [];
  #disposed = false;

  #assertActive(): void {
    if (this.#disposed) throw new Error('Dependency container has been disposed');
  }

  value<K extends keyof Bindings>(token: K, value: Bindings[K]): this;
  value(token: ExtensionDependencyToken, value: unknown): this;
  value(token: DependencyToken, value: unknown): this {
    this.#assertActive();
    if (this.#providers.has(token)) {
      throw new Error(`Dependency already registered as factory: ${String(token)}`);
    }
    if (this.#instances.has(token)) {
      throw new Error(`Dependency already registered: ${String(token)}`);
    }
    this.#instances.set(token, value);
    return this;
  }

  factory<K extends keyof Bindings>(token: K, factory: (container: this) => Bindings[K]): this;
  factory(token: ExtensionDependencyToken, factory: (container: this) => unknown): this;
  factory(token: DependencyToken, factory: (container: this) => unknown): this {
    this.#assertActive();
    if (typeof factory !== 'function') throw new TypeError('Dependency factory must be a function');
    if (this.#instances.has(token) || this.#providers.has(token)) {
      throw new Error(`Dependency already registered: ${String(token)}`);
    }
    this.#providers.set(token, factory);
    return this;
  }

  has<K extends keyof Bindings>(token: K): boolean;
  has(token: ExtensionDependencyToken): boolean;
  has(token: DependencyToken): boolean {
    return this.#instances.has(token) || this.#providers.has(token);
  }

  get<K extends keyof Bindings>(token: K): Bindings[K];
  get(token: ExtensionDependencyToken): unknown;
  get(token: DependencyToken): unknown {
    this.#assertActive();
    if (this.#instances.has(token)) return this.#instances.get(token);
    const provider = this.#providers.get(token);
    if (!provider) throw new Error(`Dependency not registered: ${String(token)}`);
    const cycleAt = this.#resolving.indexOf(token);
    if (cycleAt !== -1) {
      const chain = [...this.#resolving.slice(cycleAt), token].map(String).join(' -> ');
      throw new Error(`Circular dependency detected: ${chain}`);
    }
    this.#resolving.push(token);
    try {
      const instance = provider(this);
      if (instance === undefined) throw new Error(`Dependency factory returned undefined: ${String(token)}`);
      this.#instances.set(token, instance);
      return instance;
    } finally {
      this.#resolving.pop();
    }
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    const instances = [...this.#instances.values()].reverse();
    this.#instances.clear();
    this.#providers.clear();
    const errors: unknown[] = [];
    for (const instance of instances) {
      const disposable = instance as { dispose?: () => unknown; close?: () => unknown } | null | undefined;
      try {
        if (typeof disposable?.dispose === 'function') await disposable.dispose();
        else if (typeof disposable?.close === 'function') await disposable.close();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, 'One or more dependencies failed to dispose');
  }
}
