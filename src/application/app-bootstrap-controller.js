/**
 * Post-auth application bootstrap: hide auth screen, hydrate profile/settings/lists.
 * Classic bootstrap keeps a dual-bind shim until this controller owns initializeApp.
 */
export class AppBootstrapController {
  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    getUser = () => null,
    loadProfile = async () => {},
    loadSettings = async () => {},
    loadConversations = async () => {},
    loadChannels = async () => {},
    notify = () => {},
    logger = null,
    mirrorState = () => {}
  } = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.getUser = getUser;
    this.loadProfile = loadProfile;
    this.loadSettings = loadSettings;
    this.loadConversations = loadConversations;
    this.loadChannels = loadChannels;
    this.notify = notify;
    this.logger = logger;
    this.mirrorState = mirrorState;
    this.initializing = false;
    this.initializationPromise = null;
    this.initializationUserId = null;
  }

  initialize() {
    const user = this.getUser?.() || this.window?.currentUser;
    if (!user) return Promise.resolve({ ok: false, reason: 'no-user' });
    const userId = String(user.id || user.user_id || '');
    if (this.initializationPromise) {
      if (this.initializationUserId === userId) return this.initializationPromise;
      return this.initializationPromise.catch(() => {}).then(() => this.initialize());
    }
    this.initializing = true;
    this.initializationUserId = userId;
    const pending = this.#initializeUser(user, userId);
    this.initializationPromise = pending;
    return pending.finally(() => {
      if (this.initializationPromise === pending) {
        this.initializationPromise = null;
        this.initializationUserId = null;
        this.initializing = false;
      }
    });
  }

  async #initializeUser(user, userId) {
    const app = this.document?.getElementById?.('app');
    const authScreen = this.document?.getElementById?.('authScreen');
    const loading = this.document?.getElementById?.('rimAppLoading');
    try {
      // Keep the static compatibility shell hidden until the modular profile
      // and conversation read models have hydrated. This prevents the old UI
      // from flashing and then being replaced by the current implementation.
      this.document?.body?.classList?.remove?.('rim-app-ready');
      app?.classList?.add?.('hidden');
      loading?.classList?.remove?.('hidden');
      loading?.setAttribute?.('aria-busy', 'true');
      authScreen?.classList?.add?.('hidden');

      const critical = await Promise.allSettled([
        this.loadProfile(),
        this.loadConversations()
      ]);
      critical.forEach((result, index) => {
        if (result.status === 'rejected') {
          this.logger?.warn?.('app.bootstrap.critical_section.failed', {
            index,
            message: result.reason?.message || String(result.reason)
          });
        }
      });

      // If the account changed during hydration, do not reveal data belonging
      // to the previous account.
      const activeUser = this.getUser?.() || this.window?.currentUser;
      const activeUserId = String(activeUser?.id || activeUser?.user_id || '');
      if (userId && activeUserId !== userId) return;

      app?.classList?.remove?.('hidden');
      this.document?.body?.classList?.add?.('rim-app-ready');
      loading?.classList?.add?.('hidden');
      loading?.removeAttribute?.('aria-busy');

      // Settings and channel directory are secondary for first paint. They
      // hydrate after the chat shell is ready instead of blocking it.
      const background = await Promise.allSettled([
        this.loadSettings(),
        this.loadChannels()
      ]);
      background.forEach((result, index) => {
        if (result.status === 'rejected') {
          this.logger?.warn?.('app.bootstrap.background_section.failed', {
            index,
            message: result.reason?.message || String(result.reason)
          });
        }
      });
      const status = this.document?.getElementById?.('chatHeadStatus');
      if (status) status.textContent = 'На связи';
      return { ok: true, userId };
    } catch (error) {
      this.logger?.error?.('app.bootstrap.failed', error);
      this.notify?.(`Ошибка запуска приложения: ${error?.message || error}`);
      const activeUser = this.getUser?.() || this.window?.currentUser;
      const activeUserId = String(activeUser?.id || activeUser?.user_id || '');
      if (!userId || activeUserId === userId) {
        app?.classList?.remove?.('hidden');
        this.document?.body?.classList?.add?.('rim-app-ready');
        loading?.classList?.add?.('hidden');
        loading?.removeAttribute?.('aria-busy');
      }
      throw error;
    } finally {
      try { this.mirrorState?.(); } catch { /* ignore */ }
      try { this.window.__rimMirrorLegacyState?.(); } catch { /* ignore */ }
    }
  }

  bindGlobals() {
    const win = this.window;
    win.__RIM_APP_BOOTSTRAP_OWNED = true;
    win.initializeApp = () => this.initialize();
  }

  dispose() {
    try { this.window.__RIM_APP_BOOTSTRAP_OWNED = false; } catch { /* ignore */ }
  }
}
