export interface OwnPresenceUser { readonly id: string | number }
export interface OwnPresenceLogger {
  warn?(event: string, context?: Record<string, unknown>): void;
}
export interface OwnPresenceRpcClient {
  rpc(name: 'rim_touch_own_presence'): PromiseLike<{ readonly data: unknown; readonly error: unknown | null }>;
  from(table: 'profiles'): {
    update(values: { readonly last_seen_at: string }): {
      eq(column: 'id', value: string): PromiseLike<{ readonly error: unknown | null }>;
    };
  };
}
export interface OwnPresenceDocument {
  readonly visibilityState?: DocumentVisibilityState;
  addEventListener?(type: 'visibilitychange', listener: EventListener): void;
  removeEventListener?(type: 'visibilitychange', listener: EventListener): void;
}
export interface OwnPresenceWindow {
  readonly navigator?: Pick<Navigator, 'onLine'>;
  addEventListener?(type: 'online', listener: EventListener): void;
  removeEventListener?(type: 'online', listener: EventListener): void;
}
export interface OwnPresenceOptions {
  readonly client?: OwnPresenceRpcClient | null;
  readonly getUser?: () => OwnPresenceUser | null | undefined;
  readonly logger?: OwnPresenceLogger | null;
  readonly intervalMs?: number;
  readonly documentRef?: OwnPresenceDocument | null;
  readonly windowRef?: OwnPresenceWindow | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
function hasIdentifier(value: unknown): value is string | number {
  return (typeof value === 'string' || typeof value === 'number') && String(value).trim() !== '';
}
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function isMissingPresenceRpc(error: unknown): boolean {
  const code = String(isRecord(error) ? error.code || '' : '').toUpperCase();
  const message = String(isRecord(error) ? error.message || '' : error || '');
  return code === 'PGRST202' || code === '42883'
    || /could not find the function|function .* does not exist|schema cache.*rim_touch_own_presence/i.test(message);
}

/**
 * Owns the authenticated user's last_seen_at heartbeat.
 * Independent of peer presence / typing (TypingPresenceController).
 */
export class OwnPresenceController {
  declare client: OwnPresenceRpcClient | null | undefined;
  declare getUser: OwnPresenceOptions['getUser'];
  declare logger: OwnPresenceLogger | null | undefined;
  declare intervalMs: number;
  declare document: OwnPresenceDocument | null | undefined;
  declare window: OwnPresenceWindow | null | undefined;
  declare timer: ReturnType<typeof setInterval> | null;
  declare busy: boolean;
  declare pendingTouch: boolean;
  declare networkBound: boolean;
  declare disposed: boolean;
  declare visibilityHandler: EventListener | null;
  declare networkHandler: EventListener;
  declare legacyFallbackWarned: boolean;
  declare presenceRpcUnavailable: boolean;
  declare lifecycleSequence: number;

  constructor({
    client, getUser, logger = null, intervalMs = 60000,
    documentRef = globalThis.document, windowRef = globalThis.window
  }: OwnPresenceOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.logger = logger;
    this.intervalMs = Number.isFinite(intervalMs) && intervalMs > 0 ? Math.max(1000, Math.floor(intervalMs)) : 60000;
    this.document = documentRef;
    this.window = windowRef;
    this.timer = null;
    this.busy = false;
    this.pendingTouch = false;
    this.networkBound = false;
    this.disposed = false;
    this.visibilityHandler = null;
    this.networkHandler = () => { void this.touch(); };
    this.legacyFallbackWarned = false;
    this.presenceRpcUnavailable = false;
    this.lifecycleSequence = 0;
  }

  #warn(event: string, context: Record<string, unknown>): void {
    try { this.logger?.warn?.(event, context); } catch { /* logging must not reject heartbeat */ }
  }

  #isCurrentSession(client: OwnPresenceRpcClient, userId: string, generation: number): boolean {
    if (this.disposed || this.lifecycleSequence !== generation || this.client !== client) return false;
    try { return String(this.getUser?.()?.id ?? '') === userId; }
    catch { return false; }
  }

  async touch(): Promise<void> {
    if (this.disposed) return;
    if (this.busy) {
      this.pendingTouch = true;
      return;
    }

    const client = this.client;
    let user: OwnPresenceUser | null | undefined;
    try { user = this.getUser?.(); }
    catch (error) {
      this.#warn('presence.own.touch.failed', { message: errorMessage(error), stage: 'get_user' });
      return;
    }
    if (!client || !user || !hasIdentifier(user.id)) return;
    try {
      if (this.document?.visibilityState === 'hidden') return;
      if (this.window?.navigator?.onLine === false) return;
    } catch (error) {
      this.#warn('presence.own.touch.failed', { message: errorMessage(error), stage: 'environment' });
      return;
    }

    const userId = String(user.id);
    const generation = this.lifecycleSequence;
    this.busy = true;
    try {
      if (this.presenceRpcUnavailable) {
        await this.#legacyHeartbeatFallback(client, userId, undefined, generation);
      } else {
        const { error } = await client.rpc('rim_touch_own_presence');
        if (error && isMissingPresenceRpc(error)) {
          this.presenceRpcUnavailable = true;
          if (this.#isCurrentSession(client, userId, generation)) await this.#legacyHeartbeatFallback(client, userId, error, generation);
        } else if (error) {
          this.#warn('presence.own.touch.failed', { message: errorMessage(error) });
        }
      }
    } catch (error) {
      if (isMissingPresenceRpc(error)) {
        this.presenceRpcUnavailable = true;
        if (this.#isCurrentSession(client, userId, generation)) await this.#legacyHeartbeatFallback(client, userId, error, generation);
      } else this.#warn('presence.own.touch.failed', { message: errorMessage(error) });
    } finally {
      this.busy = false;
      if (this.pendingTouch) {
        this.pendingTouch = false;
        if (!this.disposed) queueMicrotask(() => { void this.touch(); });
      }
    }
  }

  async #legacyHeartbeatFallback(client: OwnPresenceRpcClient, userId: string, rpcError: unknown, generation: number): Promise<void> {
    try {
      if (!this.#isCurrentSession(client, userId, generation)) return;
      const { error } = await client.from('profiles')
        .update({ last_seen_at: new Date().toISOString() })
        .eq('id', userId);
      if (error) {
        this.#warn('presence.own.touch.failed', { message: errorMessage(error) });
        return;
      }
      if (!this.legacyFallbackWarned) {
        this.legacyFallbackWarned = true;
        this.#warn('presence.own.touch.legacy_fallback_active', {
          reason: 'server_rpc_not_installed',
          message: isRecord(rpcError) ? String(rpcError.message || 'rim_touch_own_presence is not installed') : (rpcError ? errorMessage(rpcError) : 'rim_touch_own_presence is not installed')
        });
      }
    } catch (error) {
      this.#warn('presence.own.touch.failed', { message: errorMessage(error), stage: 'legacy_fallback' });
    }
  }

  start(): void {
    if (this.disposed) return;
    this.lifecycleSequence += 1;
    this.stopTimerOnly();
    void this.touch();
    this.timer = setInterval(() => { void this.touch(); }, this.intervalMs);
    if (this.document && !this.visibilityHandler) {
      this.visibilityHandler = () => { void this.touch(); };
      this.document.addEventListener?.('visibilitychange', this.visibilityHandler);
    }
    if (this.window?.addEventListener && !this.networkBound) {
      this.window.addEventListener('online', this.networkHandler);
      this.networkBound = true;
    }
  }

  stopTimerOnly(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  stop(): void {
    this.lifecycleSequence += 1;
    this.pendingTouch = false;
    this.stopTimerOnly();
    if (this.document && this.visibilityHandler) {
      this.document.removeEventListener?.('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.networkBound) {
      this.window?.removeEventListener?.('online', this.networkHandler);
      this.networkBound = false;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
  }
}
