/**
 * Post-auth application bootstrap: hide auth screen, hydrate profile/settings/lists.
 * The classic startup trampoline delegates here after the module-ready barrier.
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
    mirrorState = () => {},
    firstPaintTimeoutMs = 6000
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
    this.firstPaintTimeoutMs = Math.max(0, Number(firstPaintTimeoutMs) || 6000);
    this.initializing = false;
    this.disposed = false;
    this.initializationPromise = null;
    this.initializationUserId = null;
  }

  initialize() {
    if (this.disposed) return Promise.resolve({ ok: false, reason: 'disposed' });
    const user = this.getUser?.();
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

      const criticalWork = Promise.allSettled([
        this.loadProfile(),
        this.loadConversations()
      ]);
      const reportCriticalFailures = results => {
        results.forEach((result, index) => {
          if (result.status === 'rejected') {
            this.logger?.warn?.('app.bootstrap.critical_section.failed', {
              index,
              message: result.reason?.message || String(result.reason)
            });
          }
        });
      };
      let firstPaintTimer = null;
      const firstPaint = await Promise.race([
        criticalWork.then(results => ({ results })),
        new Promise(resolve => {
          firstPaintTimer = globalThis.setTimeout(
            () => resolve({ timedOut: true }),
            this.firstPaintTimeoutMs
          );
        })
      ]);
      if (firstPaintTimer !== null) globalThis.clearTimeout(firstPaintTimer);
      if (firstPaint.timedOut) {
        this.logger?.warn?.('app.bootstrap.first_paint_timeout', {
          timeoutMs: this.firstPaintTimeoutMs
        });
        void criticalWork.then(results => {
          if (this.isCurrentUser(userId)) reportCriticalFailures(results);
        });
      } else {
        reportCriticalFailures(firstPaint.results);
      }

      // If the account changed during hydration, do not reveal data belonging
      // to the previous account.
      if (this.disposed) return { ok: false, reason: 'disposed' };
      if (!this.isCurrentUser(userId)) return;

      app?.classList?.remove?.('hidden');
      this.document?.body?.classList?.add?.('rim-app-ready');
      loading?.classList?.add?.('hidden');
      loading?.removeAttribute?.('aria-busy');

      // Settings and channel directory are secondary for first paint. They
      // hydrate after the chat shell is ready instead of blocking it.
      const background = Promise.allSettled([
        this.loadSettings(),
        this.loadChannels()
      ]);
      void background.then(results => {
        if (!this.isCurrentUser(userId)) return;
        results.forEach((result, index) => {
          if (result.status === 'rejected') {
            this.logger?.warn?.('app.bootstrap.background_section.failed', {
              index,
              message: result.reason?.message || String(result.reason)
            });
          }
        });
      });
      const status = this.document?.getElementById?.('chatHeadStatus');
      if (status) status.textContent = 'На связи';
      return { ok: true, userId, partial: firstPaint.timedOut === true };
    } catch (error) {
      this.logger?.error?.('app.bootstrap.failed', error);
      this.notify?.(`Ошибка запуска приложения: ${error?.message || error}`);
      if (!userId || this.isCurrentUser(userId)) {
        app?.classList?.remove?.('hidden');
        this.document?.body?.classList?.add?.('rim-app-ready');
        loading?.classList?.add?.('hidden');
        loading?.removeAttribute?.('aria-busy');
      }
      throw error;
    } finally {
      if (this.isCurrentUser(userId)) {
        try { this.mirrorState?.(); } catch { /* ignore */ }
        try { this.window?.__rimMirrorLegacyState?.(); } catch { /* ignore */ }
      }
    }
  }

  isCurrentUser(userId) {
    if (this.disposed) return false;
    const activeUser = this.getUser?.();
    return Boolean(activeUser) && String(activeUser.id || activeUser.user_id || '') === userId;
  }

  bindGlobals() {
    if (!this.window) return;
    this.window.initializeApp = () => this.initialize();
  }

  dispose() {
    this.disposed = true;
    this.initializationPromise = null;
    this.initializationUserId = null;
    this.initializing = false;
  }
}
