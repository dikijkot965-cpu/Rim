import { Err, Ok } from '../core/result.js';

function errorMessage(error) {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = error.message;
    if (message) return String(message);
  }
  return String(error);
}

/**
 * Explicit sign-out boundary: auth revoke + local state wipe + screen swap.
 * Realtime channel teardown is delegated via onBeforeSignOut hooks.
 */
export class SessionLifecycleService {
  constructor({
    client,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    notify = () => {},
    onBeforeSignOut = async () => {},
    onAfterSignOut = async () => {},
    logger = null,
    channelCleanupTimeoutMs = 3000,
    lifecycleHookTimeoutMs = 5000
  } = {}) {
    this.client = client;
    this.document = documentRef;
    this.window = windowRef;
    this.notify = notify;
    this.onBeforeSignOut = onBeforeSignOut;
    this.onAfterSignOut = onAfterSignOut;
    this.logger = logger;
    this.channelCleanupTimeoutMs = Number.isFinite(channelCleanupTimeoutMs) && channelCleanupTimeoutMs >= 0
      ? channelCleanupTimeoutMs
      : 3000;
    this.lifecycleHookTimeoutMs = Number.isFinite(lifecycleHookTimeoutMs) && lifecycleHookTimeoutMs >= 0
      ? lifecycleHookTimeoutMs
      : 5000;
    this.inFlight = false;
  }

  async #runHook(hook) {
    let timeoutId;
    try {
      const timeout = new Promise((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('Lifecycle hook timed out.')), this.lifecycleHookTimeoutMs);
      });
      await Promise.race([Promise.resolve().then(hook), timeout]);
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    }
  }

  #warn(event, detail) {
    try { this.logger?.warn?.(event, detail); } catch { /* diagnostics must never interrupt session cleanup */ }
  }

  async signOut() {
    if (this.inFlight) return Err(new Error('Выход уже выполняется.'));
    this.inFlight = true;
    try {
      try { await this.#runHook(() => this.onBeforeSignOut()); } catch (error) {
        this.#warn('session.beforeSignOut.failed', { message: errorMessage(error) });
      }

      // Tear down legacy channels independently: one failed unsubscribe must
      // not prevent the remaining channel from being released. Keep a channel
      // reference when the SDK reports a timeout/error so it remains diagnosable.
      const db = this.client;
      for (const key of ['realtimeChannel', 'reactionChannel']) {
        const win = this.window;
        const channel = win?.[key];
        if (!win || !channel) continue;
        if (typeof db?.removeChannel !== 'function') {
          this.#warn('session.channel_cleanup.unavailable', { channel: key });
          continue;
        }
        let timeoutId;
        try {
          const timeout = new Promise(resolve => {
            timeoutId = setTimeout(() => resolve('timeout'), this.channelCleanupTimeoutMs);
          });
          const status = await Promise.race([db.removeChannel(channel), timeout]);
          if (status === 'ok') {
            win[key] = null;
          } else {
            this.#warn('session.channel_cleanup.incomplete', { channel: key, status });
          }
        } catch (error) {
          this.#warn('session.channel_cleanup.failed', {
            channel: key,
            message: errorMessage(error)
          });
        } finally {
          if (timeoutId !== undefined) clearTimeout(timeoutId);
        }
      }

      // A normal device logout must not invalidate sessions on other devices.
      // Supabase JS defaults to the global scope, so local scope is explicit.
      let revokeError = null;
      try {
        const { error } = await this.client.auth.signOut({ scope: 'local' });
        revokeError = error || null;
      } catch (error) {
        revokeError = error;
      }

      // SDK versions differ in how they order local storage cleanup and the
      // remote revoke request. Inspect the actual persisted session instead of
      // assuming that an error means either logout did or did not complete.
      if (revokeError) {
        let localSessionStillActive = true;
        try {
          const current = await this.client.auth.getSession?.();
          // Only an explicit, error-free { data: { session: null } } proves
          // that local storage is cleared. Missing/malformed response fields
          // are unknown state and must preserve the signed-in UI.
          localSessionStillActive = !current
            || Boolean(current.error)
            || !current.data
            || current.data.session !== null;
        } catch {
          localSessionStillActive = true;
        }
        if (localSessionStillActive) throw revokeError;
      }

      // Clear the lexical legacy user as well as the public window mirror.
      // Repositories read through the injected runtime state adapter, so
      // clearing window.currentUser alone can leave the signed-out account active.
      try { this.window.__RIM_SET_CURRENT_USER?.(null); } catch (error) {
        this.#warn('session.current_user_bridge_clear.failed', {
          message: error?.message || String(error)
        });
      }
      try { this.window.currentUser = null; } catch { /* ignore */ }
      try { this.window.currentProfile = null; } catch { /* ignore */ }
      try { this.window.conversations = []; } catch { /* ignore */ }
      try { this.window.activeConversation = null; } catch { /* ignore */ }
      try { this.window.messagesCache = []; } catch { /* ignore */ }
      try { this.window.replyTarget = null; } catch { /* ignore */ }

      // Session revocation is authoritative; DOM rendering is optional.
      // This service is also exercised in workers, tests, and partial app shells.
      const getElement = id => {
        try { return this.document?.getElementById?.(id) ?? null; } catch { return null; }
      };
      const app = getElement('app');
      const auth = getElement('authScreen');
      try { app?.classList?.add?.('hidden'); } catch { /* UI failure must not undo logout */ }
      try { auth?.classList?.remove?.('hidden'); } catch { /* UI failure must not undo logout */ }
      const status = getElement('authStatus');
      try {
        if (status) {
          status.textContent = revokeError
            ? 'Вы вышли на этом устройстве. Серверный отзыв сессии не подтверждён.'
            : 'Вы вышли из аккаунта.';
        }
      } catch { /* status rendering must not undo a completed logout */ }

      try { await this.#runHook(() => this.onAfterSignOut()); } catch (error) {
        this.#warn('session.afterSignOut.failed', { message: error?.message });
      }
      if (revokeError) {
        try { this.notify('Локальный выход выполнен, но сервер не подтвердил отзыв сессии. Проверьте соединение.'); } catch { /* notification must not undo local logout */ }
        return Err(revokeError);
      }
      return Ok(true);
    } catch (error) {
      this.#warn('session.signOut.failed', { message: error?.message });
      try { this.notify(`Не удалось завершить сеанс: ${errorMessage(error) || 'неизвестная ошибка'}`); } catch { /* notification must not mask the auth error */ }
      return Err(error);
    } finally {
      this.inFlight = false;
    }
  }
}
