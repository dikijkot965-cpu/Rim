function isMissingPresenceRpc(error) {
  const code = String(error?.code || '').toUpperCase();
  const message = String(error?.message || error || '');
  return code === 'PGRST202' || code === '42883'
    || /could not find the function|function .* does not exist|schema cache.*rim_touch_own_presence/i.test(message);
}

/**
 * Owns the authenticated user's last_seen_at heartbeat.
 * Independent of peer presence / typing (TypingPresenceController).
 */
export class OwnPresenceController {
  constructor({
    client,
    getUser,
    logger = null,
    intervalMs = 60000,
    documentRef = globalThis.document,
    windowRef = globalThis.window
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.logger = logger;
    this.intervalMs = intervalMs;
    this.document = documentRef;
    this.window = windowRef;
    this.timer = null;
    this.busy = false;
    this.pendingTouch = false;
    this.networkBound = false;
    this.disposed = false;
    this.visibilityHandler = null;
    this.networkHandler = () => {
      if (this.window?.navigator?.onLine !== false) void this.touch();
    };
    this.legacyFallbackWarned = false;
    this.presenceRpcUnavailable = false;
  }

  async touch() {
    if (this.disposed) return;
    if (this.busy) {
      // Coalesce overlapping triggers into one retry after the active request settles.
      this.pendingTouch = true;
      return;
    }
    const user = this.getUser?.();
    if (!this.client || !user?.id) return;
    if (this.document?.visibilityState === 'hidden') return;
    if (this.window?.navigator?.onLine === false) return;

    this.busy = true;
    try {
      if (this.presenceRpcUnavailable) {
        await this.#legacyHeartbeatFallback(user.id);
      } else {
        const { error } = await this.client.rpc('rim_touch_own_presence');
        if (error && isMissingPresenceRpc(error)) {
          this.presenceRpcUnavailable = true;
          await this.#legacyHeartbeatFallback(user.id, error);
        } else if (error) {
          this.logger?.warn?.('presence.own.touch.failed', { message: error.message });
        }
      }
    } catch (error) {
      if (isMissingPresenceRpc(error)) {
        this.presenceRpcUnavailable = true;
        await this.#legacyHeartbeatFallback(user.id, error);
      } else this.logger?.warn?.('presence.own.touch.failed', { message: error?.message });
    } finally {
      this.busy = false;
      if (this.pendingTouch) {
        this.pendingTouch = false;
        if (!this.disposed) queueMicrotask(() => { void this.touch(); });
      }
    }
  }

  async #legacyHeartbeatFallback(userId, rpcError) {
    try {
      const { error } = await this.client
        .from('profiles')
        .update({ last_seen_at: new Date().toISOString() })
        .eq('id', userId);
      if (error) {
        this.logger?.warn?.('presence.own.touch.failed', { message: error.message });
        return;
      }
      if (!this.legacyFallbackWarned) {
        this.legacyFallbackWarned = true;
        this.logger?.warn?.('presence.own.touch.legacy_fallback_active', {
          reason: 'server_rpc_not_installed',
          message: rpcError?.message || 'rim_touch_own_presence is not installed'
        });
      }
    } catch (error) {
      this.logger?.warn?.('presence.own.touch.failed', { message: error?.message });
    }
  }

  start() {
    if (this.disposed) return;
    this.stopTimerOnly();
    void this.touch();
    this.timer = setInterval(() => { void this.touch(); }, this.intervalMs);
    if (this.document && !this.visibilityHandler) {
      this.visibilityHandler = () => {
        if (this.document.visibilityState === 'visible') void this.touch();
      };
      this.document.addEventListener('visibilitychange', this.visibilityHandler);
    }
    if (this.window?.addEventListener && !this.networkBound) {
      this.window.addEventListener('online', this.networkHandler);
      this.networkBound = true;
    }
  }

  stopTimerOnly() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  stop() {
    // A sign-out or explicit stop must cancel any coalesced follow-up heartbeat.
    this.pendingTouch = false;
    this.stopTimerOnly();
    if (this.document && this.visibilityHandler) {
      this.document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.networkBound) {
      this.window?.removeEventListener?.('online', this.networkHandler);
      this.networkBound = false;
    }
  }

  dispose() {
    this.disposed = true;
    this.stop();
  }
}
