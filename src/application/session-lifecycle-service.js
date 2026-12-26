import { Err, Ok } from "../core/result.js";
function errorMessage(error) {
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = error.message;
    if (message) return String(message);
  }
  return String(error);
}
class SessionLifecycleService {
  constructor({
    client,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    notify = () => {
    },
    onBeforeSignOut = async () => {
    },
    onAfterSignOut = async () => {
    },
    logger = null,
    channelCleanupTimeoutMs = 3e3,
    lifecycleHookTimeoutMs = 5e3
  } = {}) {
    this.client = client;
    this.document = documentRef;
    this.window = windowRef;
    this.notify = notify;
    this.onBeforeSignOut = onBeforeSignOut;
    this.onAfterSignOut = onAfterSignOut;
    this.logger = logger;
    this.channelCleanupTimeoutMs = Number.isFinite(channelCleanupTimeoutMs) && channelCleanupTimeoutMs >= 0 ? channelCleanupTimeoutMs : 3e3;
    this.lifecycleHookTimeoutMs = Number.isFinite(lifecycleHookTimeoutMs) && lifecycleHookTimeoutMs >= 0 ? lifecycleHookTimeoutMs : 5e3;
    this.inFlight = false;
  }
  async #runHook(hook) {
    let timeoutId;
    try {
      const timeout = new Promise((_resolve, reject) => {
        timeoutId = setTimeout(() => reject(new Error("Lifecycle hook timed out.")), this.lifecycleHookTimeoutMs);
      });
      await Promise.race([Promise.resolve().then(hook), timeout]);
    } finally {
      if (timeoutId !== void 0) clearTimeout(timeoutId);
    }
  }
  #warn(event, detail) {
    try {
      this.logger?.warn?.(event, detail);
    } catch {
    }
  }
  async signOut() {
    if (this.inFlight) return Err(new Error("\u0412\u044B\u0445\u043E\u0434 \u0443\u0436\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F."));
    this.inFlight = true;
    try {
      try {
        await this.#runHook(() => this.onBeforeSignOut());
      } catch (error) {
        this.#warn("session.beforeSignOut.failed", { message: errorMessage(error) });
      }
      const db = this.client;
      for (const key of ["realtimeChannel", "reactionChannel"]) {
        const win = this.window;
        const channel = win?.[key];
        if (!win || !channel) continue;
        if (typeof db?.removeChannel !== "function") {
          this.#warn("session.channel_cleanup.unavailable", { channel: key });
          continue;
        }
        let timeoutId;
        try {
          const timeout = new Promise((resolve) => {
            timeoutId = setTimeout(() => resolve("timeout"), this.channelCleanupTimeoutMs);
          });
          const status2 = await Promise.race([db.removeChannel(channel), timeout]);
          if (status2 === "ok") {
            win[key] = null;
          } else {
            this.#warn("session.channel_cleanup.incomplete", { channel: key, status: status2 });
          }
        } catch (error) {
          this.#warn("session.channel_cleanup.failed", {
            channel: key,
            message: errorMessage(error)
          });
        } finally {
          if (timeoutId !== void 0) clearTimeout(timeoutId);
        }
      }
      let revokeError = null;
      try {
        const { error } = await this.client.auth.signOut({ scope: "local" });
        revokeError = error || null;
      } catch (error) {
        revokeError = error;
      }
      if (revokeError) {
        let localSessionStillActive = true;
        try {
          const current = await this.client.auth.getSession?.();
          localSessionStillActive = !current || Boolean(current.error) || !current.data || current.data.session !== null;
        } catch {
          localSessionStillActive = true;
        }
        if (localSessionStillActive) throw revokeError;
      }
      try {
        this.window?.__RIM_SET_CURRENT_USER?.(null);
      } catch (error) {
        this.#warn("session.current_user_bridge_clear.failed", {
          message: errorMessage(error)
        });
      }
      try {
        if (this.window) this.window.currentUser = null;
      } catch {
      }
      try {
        if (this.window) this.window.currentProfile = null;
      } catch {
      }
      try {
        if (this.window) this.window.conversations = [];
      } catch {
      }
      try {
        if (this.window) this.window.activeConversation = null;
      } catch {
      }
      try {
        if (this.window) this.window.messagesCache = [];
      } catch {
      }
      try {
        if (this.window) this.window.replyTarget = null;
      } catch {
      }
      const getElement = (id) => {
        try {
          return this.document?.getElementById?.(id) ?? null;
        } catch {
          return null;
        }
      };
      const app = getElement("app");
      const auth = getElement("authScreen");
      try {
        app?.classList?.add?.("hidden");
      } catch {
      }
      try {
        auth?.classList?.remove?.("hidden");
      } catch {
      }
      const status = getElement("authStatus");
      try {
        if (status) {
          status.textContent = revokeError ? "\u0412\u044B \u0432\u044B\u0448\u043B\u0438 \u043D\u0430 \u044D\u0442\u043E\u043C \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435. \u0421\u0435\u0440\u0432\u0435\u0440\u043D\u044B\u0439 \u043E\u0442\u0437\u044B\u0432 \u0441\u0435\u0441\u0441\u0438\u0438 \u043D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0451\u043D." : "\u0412\u044B \u0432\u044B\u0448\u043B\u0438 \u0438\u0437 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430.";
        }
      } catch {
      }
      try {
        await this.#runHook(() => this.onAfterSignOut());
      } catch (error) {
        this.#warn("session.afterSignOut.failed", { message: errorMessage(error) });
      }
      if (revokeError) {
        try {
          this.notify("\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0439 \u0432\u044B\u0445\u043E\u0434 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D, \u043D\u043E \u0441\u0435\u0440\u0432\u0435\u0440 \u043D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u043B \u043E\u0442\u0437\u044B\u0432 \u0441\u0435\u0441\u0441\u0438\u0438. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u0435.");
        } catch {
        }
        return Err(revokeError);
      }
      return Ok(true);
    } catch (error) {
      this.#warn("session.signOut.failed", { message: errorMessage(error) });
      try {
        this.notify(`\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0432\u0435\u0440\u0448\u0438\u0442\u044C \u0441\u0435\u0430\u043D\u0441: ${errorMessage(error) || "\u043D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430"}`);
      } catch {
      }
      return Err(error);
    } finally {
      this.inFlight = false;
    }
  }
}
export {
  SessionLifecycleService
};
