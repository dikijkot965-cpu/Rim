class AppBootstrapController {
  document;
  window;
  getUser;
  loadProfile;
  loadSettings;
  loadConversations;
  loadChannels;
  notify;
  logger;
  mirrorState;
  firstPaintTimeoutMs;
  initializing;
  disposed;
  initializationPromise;
  initializationUserId;
  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    getUser = () => null,
    loadProfile = async () => void 0,
    loadSettings = async () => void 0,
    loadConversations = async () => void 0,
    loadChannels = async () => void 0,
    notify = () => void 0,
    logger = null,
    mirrorState = () => void 0,
    firstPaintTimeoutMs = 6e3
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
    this.firstPaintTimeoutMs = Math.max(0, Number(firstPaintTimeoutMs) || 6e3);
    this.initializing = false;
    this.disposed = false;
    this.initializationPromise = null;
    this.initializationUserId = null;
  }
  initialize() {
    if (this.disposed) return Promise.resolve({ ok: false, reason: "disposed" });
    const user = this.getUser?.();
    if (!user) return Promise.resolve({ ok: false, reason: "no-user" });
    const userId = String(user.id || user.user_id || "");
    if (this.initializationPromise) {
      if (this.initializationUserId === userId) return this.initializationPromise;
      return this.initializationPromise.catch(() => void 0).then(() => this.initialize());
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
    const app = this.document?.getElementById("app");
    const authScreen = this.document?.getElementById("authScreen");
    const loading = this.document?.getElementById("rimAppLoading");
    try {
      this.document?.body?.classList?.remove("rim-app-ready");
      app?.classList?.add("hidden");
      loading?.classList?.remove("hidden");
      loading?.setAttribute("aria-busy", "true");
      authScreen?.classList?.add("hidden");
      const criticalWork = Promise.allSettled([
        this.loadProfile(),
        this.loadConversations()
      ]);
      const reportCriticalFailures = (results) => {
        results.forEach((result, index) => {
          if (result.status === "rejected") {
            const reason = result.reason;
            this.logger?.warn?.("app.bootstrap.critical_section.failed", {
              index,
              message: reason instanceof Error ? reason.message : String(reason)
            });
          }
        });
      };
      let firstPaintTimer = null;
      const firstPaint = await Promise.race([
        criticalWork.then((results) => ({ timedOut: false, results })),
        new Promise((resolve) => {
          firstPaintTimer = globalThis.setTimeout(
            () => resolve({ timedOut: true }),
            this.firstPaintTimeoutMs
          );
        })
      ]);
      if (firstPaintTimer !== null) globalThis.clearTimeout(firstPaintTimer);
      if (firstPaint.timedOut) {
        this.logger?.warn?.("app.bootstrap.first_paint_timeout", {
          timeoutMs: this.firstPaintTimeoutMs
        });
        void criticalWork.then((results) => {
          if (this.isCurrentUser(userId)) reportCriticalFailures(results);
        });
      } else {
        reportCriticalFailures(firstPaint.results);
      }
      if (this.disposed) return { ok: false, reason: "disposed" };
      if (!this.isCurrentUser(userId)) return void 0;
      app?.classList?.remove("hidden");
      this.document?.body?.classList?.add("rim-app-ready");
      loading?.classList?.add("hidden");
      loading?.removeAttribute("aria-busy");
      const background = Promise.allSettled([
        this.loadSettings(),
        this.loadChannels()
      ]);
      void background.then((results) => {
        if (!this.isCurrentUser(userId)) return;
        results.forEach((result, index) => {
          if (result.status === "rejected") {
            const reason = result.reason;
            this.logger?.warn?.("app.bootstrap.background_section.failed", {
              index,
              message: reason instanceof Error ? reason.message : String(reason)
            });
          }
        });
      });
      const status = this.document?.getElementById("chatHeadStatus");
      if (status) status.textContent = "\u041D\u0430 \u0441\u0432\u044F\u0437\u0438";
      return { ok: true, userId, partial: firstPaint.timedOut };
    } catch (error) {
      this.logger?.error?.("app.bootstrap.failed", error);
      this.notify(`\u041E\u0448\u0438\u0431\u043A\u0430 \u0437\u0430\u043F\u0443\u0441\u043A\u0430 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u044F: ${error instanceof Error ? error.message : String(error)}`);
      if (!userId || this.isCurrentUser(userId)) {
        app?.classList?.remove("hidden");
        this.document?.body?.classList?.add("rim-app-ready");
        loading?.classList?.add("hidden");
        loading?.removeAttribute("aria-busy");
      }
      throw error;
    } finally {
      if (this.isCurrentUser(userId)) {
        try {
          this.mirrorState();
        } catch {
        }
        try {
          this.window?.__rimMirrorLegacyState?.();
        } catch {
        }
      }
    }
  }
  isCurrentUser(userId) {
    if (this.disposed) return false;
    const activeUser = this.getUser?.();
    if (!activeUser) return false;
    return String(activeUser.id || activeUser.user_id || "") === userId;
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
export {
  AppBootstrapController
};
