import { Err, Ok } from '../core/result.js';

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
    logger = null
  } = {}) {
    this.client = client;
    this.document = documentRef;
    this.window = windowRef;
    this.notify = notify;
    this.onBeforeSignOut = onBeforeSignOut;
    this.onAfterSignOut = onAfterSignOut;
    this.logger = logger;
    this.inFlight = false;
  }

  #warn(event, detail) {
    try { this.logger?.warn?.(event, detail); } catch { /* diagnostics must never interrupt session cleanup */ }
  }

  async signOut() {
    if (this.inFlight) return Err(new Error('Выход уже выполняется.'));
    this.inFlight = true;
    try {
      try { await this.onBeforeSignOut(); } catch (error) {
        this.#warn('session.beforeSignOut.failed', { message: error?.message });
      }

      // Best-effort legacy channel cleanup if globals still exist.
      try {
        const db = this.client;
        if (this.window?.realtimeChannel) {
          await db.removeChannel?.(this.window.realtimeChannel);
          this.window.realtimeChannel = null;
        }
        if (this.window?.reactionChannel) {
          await db.removeChannel?.(this.window.reactionChannel);
          this.window.reactionChannel = null;
        }
      } catch { /* ignore */ }

      // A normal device logout must not invalidate sessions on other devices.
      // Supabase JS defaults to the global scope, so local scope is explicit.
      let revokeError = null;
      try {
        const { error } = await this.client.auth.signOut({ scope: 'local' });
        revokeError = error || null;
      } catch (error) {
        revokeError = error;
      }

      // Supabase's local scope clears local auth storage before its best-effort
      // server revocation request. If the server request fails, distinguish a
      // locally cleared session from a still-authenticated client before wiping UI.
      if (revokeError) {
        let localSessionStillActive = true;
        try {
          const current = await this.client.auth.getSession?.();
          localSessionStillActive = !current || Boolean(current.error) || Boolean(current.data?.session);
        } catch {
          localSessionStillActive = true;
        }
        if (localSessionStillActive) throw revokeError;
      }

      // Clear the lexical legacy user as well as the public window mirror.
      // Repositories may read through __RIM_LEGACY_CONTEXT.getUser(), so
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

      const app = this.document.getElementById('app');
      const auth = this.document.getElementById('authScreen');
      if (app) app.classList.add('hidden');
      if (auth) auth.classList.remove('hidden');
      const status = this.document.getElementById('authStatus');
      if (status) {
        status.textContent = revokeError
          ? 'Вы вышли на этом устройстве. Серверный отзыв сессии не подтверждён.'
          : 'Вы вышли из аккаунта.';
      }

      try { await this.onAfterSignOut(); } catch (error) {
        this.#warn('session.afterSignOut.failed', { message: error?.message });
      }
      if (revokeError) {
        try { this.notify('Локальный выход выполнен, но сервер не подтвердил отзыв сессии. Проверьте соединение.'); } catch { /* notification must not undo local logout */ }
        return Err(revokeError);
      }
      return Ok(true);
    } catch (error) {
      this.#warn('session.signOut.failed', { message: error?.message });
      try { this.notify(`Не удалось завершить сеанс: ${error?.message || 'неизвестная ошибка'}`); } catch { /* notification must not mask the auth error */ }
      return Err(error);
    } finally {
      this.inFlight = false;
    }
  }
}
