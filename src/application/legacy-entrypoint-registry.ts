/**
 * Typed compatibility boundary for classic-script entry points.
 * Wrappers are registered once and restored only while this registry owns them.
 */
export type LegacyFunction = (this: unknown, ...args: any[]) => any;
export type LegacyWrapperFactory = (original: LegacyFunction) => LegacyFunction;
export interface LegacyEntrypointTarget {
  [name: string]: unknown;
}
interface LegacyEntrypoint {
  readonly original: LegacyFunction;
  readonly wrapped: LegacyFunction;
}

export class LegacyEntrypointRegistry {
  private readonly target: LegacyEntrypointTarget;
  private readonly entries = new Map<string, LegacyEntrypoint>();

  constructor(target: LegacyEntrypointTarget = globalThis.window as unknown as LegacyEntrypointTarget) {
    if (!target) throw new Error('Legacy entrypoint target is unavailable');
    this.target = target;
  }

  wrap(name: string, factory: LegacyWrapperFactory): LegacyFunction | null {
    const registered = this.entries.get(name);
    if (registered) return registered.wrapped;
    const original = this.target[name];
    if (typeof original !== 'function') return null;
    const wrapped = factory(original as LegacyFunction);
    if (typeof wrapped !== 'function') throw new TypeError(`Wrapper for ${name} must be a function`);
    Object.defineProperty(wrapped, '__rimOriginal', { value: original });
    this.target[name] = wrapped;
    this.entries.set(name, { original: original as LegacyFunction, wrapped });
    return wrapped;
  }

  dispose(): void {
    for (const [name, entry] of [...this.entries].reverse()) {
      if (this.target[name] === entry.wrapped) this.target[name] = entry.original;
    }
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
