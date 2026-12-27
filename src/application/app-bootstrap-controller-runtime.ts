export interface AppBootstrapUser {
  id?: string | number | null;
  user_id?: string | number | null;
}

export interface AppBootstrapWindow extends Window {
  initializeApp?: () => Promise<AppBootstrapResult | undefined>;
  __rimMirrorLegacyState?: () => void;
}

export interface AppBootstrapLogger {
  warn?: (event: string, context?: Record<string, unknown>) => void;
  error?: (event: string, error?: unknown) => void;
}

export interface AppBootstrapRuntimeOptions {
  documentRef?: Document | null;
  windowRef?: AppBootstrapWindow | null;
  getUser?: () => AppBootstrapUser | null | undefined;
  loadProfile?: () => Promise<unknown>;
  loadSettings?: () => Promise<unknown>;
  loadConversations?: () => Promise<unknown>;
  loadChannels?: () => Promise<unknown>;
  notify?: (message: string) => void;
  logger?: AppBootstrapLogger | null;
  mirrorState?: () => void;
  firstPaintTimeoutMs?: number;
}

export type AppBootstrapResult =
  | Readonly<{ ok: false; reason: 'disposed' | 'no-user' }>
  | Readonly<{ ok: true; userId: string; partial: boolean }>;

type FirstPaintState =
  | { timedOut: true }
  | { timedOut: false; results: PromiseSettledResult<unknown>[] };

/**
 * Post-auth application bootstrap: reveal the app after critical profile and
 * conversation hydration, then run secondary settings/channel hydration
 * without holding the account-switch lifecycle open.
 */
export class AppBootstrapController {
  private document: Document | null | undefined;
  private window: AppBootstrapWindow | null | undefined;
  private getUser: () => AppBootstrapUser | null | undefined;
  private loadProfile: () => Promise<unknown>;
  private loadSettings: () => Promise<unknown>;
  private loadConversations: () => Promise<unknown>;
  private loadChannels: () => Promise<unknown>;
  private notify: (message: string) => void;
  private logger: AppBootstrapLogger | null;
  private mirrorState: () => void;
  private firstPaintTimeoutMs: number;
  private initializing: boolean;
  private disposed: boolean;
  private initializationPromise: Promise<AppBootstrapResult | undefined> | null;
  private initializationUserId: string | null;

  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    getUser = () => null,
    loadProfile = async () => undefined,
    loadSettings = async () => undefined,
    loadConversations = async () => undefined,
    loadChannels = async () => undefined,
    notify = () => undefined,
    logger = null,
    mirrorState = () => undefined,
    firstPaintTimeoutMs = 6000
  }: AppBootstrapRuntimeOptions = {}) {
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

  initialize(): Promise<AppBootstrapResult | undefined> {
    if (this.disposed) return Promise.resolve({ ok: false, reason: 'disposed' });
    const user = this.getUser?.();
    if (!user) return Promise.resolve({ ok: false, reason: 'no-user' });
    const userId = String(user.id || user.user_id || '');
    if (this.initializationPromise) {
      if (this.initializationUserId === userId) return this.initializationPromise;
      return this.initializationPromise.catch(() => undefined).then(() => this.initialize());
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

  async #initializeUser(user: AppBootstrapUser, userId: string): Promise<AppBootstrapResult | undefined> {
    const app = this.document?.getElementById('app');
    const authScreen = this.document?.getElementById('authScreen');
    const loading = this.document?.getElementById('rimAppLoading');
    try {
      this.document?.body?.classList?.remove('rim-app-ready');
      app?.classList?.add('hidden');
      loading?.classList?.remove('hidden');
      loading?.setAttribute('aria-busy', 'true');
      authScreen?.classList?.add('hidden');

      const criticalWork = Promise.allSettled([
        this.loadProfile(),
        this.loadConversations()
      ]);
      const reportCriticalFailures = (results: PromiseSettledResult<unknown>[]): void => {
        results.forEach((result, index) => {
          if (result.status === 'rejected') {
            const reason = result.reason;
            this.logger?.warn?.('app.bootstrap.critical_section.failed', {
              index,
              message: reason instanceof Error ? reason.message : String(reason)
            });
          }
        });
      };
      let firstPaintTimer: ReturnType<typeof setTimeout> | null = null;
      const firstPaint = await Promise.race<FirstPaintState>([
        criticalWork.then(results => ({ timedOut: false, results })),
        new Promise<FirstPaintState>(resolve => {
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

      if (this.disposed) return { ok: false, reason: 'disposed' };
      if (!this.isCurrentUser(userId)) return undefined;

      app?.classList?.remove('hidden');
      this.document?.body?.classList?.add('rim-app-ready');
      loading?.classList?.add('hidden');
      loading?.removeAttribute('aria-busy');

      const background = Promise.allSettled([
        this.loadSettings(),
        this.loadChannels()
      ]);
      void background.then(results => {
        if (!this.isCurrentUser(userId)) return;
        results.forEach((result, index) => {
          if (result.status === 'rejected') {
            const reason = result.reason;
            this.logger?.warn?.('app.bootstrap.background_section.failed', {
              index,
              message: reason instanceof Error ? reason.message : String(reason)
            });
          }
        });
      });
      const status = this.document?.getElementById('chatHeadStatus');
      if (status) status.textContent = 'На связи';
      return { ok: true, userId, partial: firstPaint.timedOut };
    } catch (error) {
      this.logger?.error?.('app.bootstrap.failed', error);
      this.notify(`Ошибка запуска приложения: ${error instanceof Error ? error.message : String(error)}`);
      if (!userId || this.isCurrentUser(userId)) {
        app?.classList?.remove('hidden');
        this.document?.body?.classList?.add('rim-app-ready');
        loading?.classList?.add('hidden');
        loading?.removeAttribute('aria-busy');
      }
      throw error;
    } finally {
      if (this.isCurrentUser(userId)) {
        try { this.mirrorState(); } catch { /* ignore */ }
        try { this.window?.__rimMirrorLegacyState?.(); } catch { /* ignore */ }
      }
    }
  }

  isCurrentUser(userId: string): boolean {
    if (this.disposed) return false;
    const activeUser = this.getUser?.();
    if (!activeUser) return false;
    return String(activeUser.id || activeUser.user_id || '') === userId;
  }

  bindGlobals(): void {
    if (!this.window) return;
    this.window.initializeApp = () => this.initialize();
  }

  dispose(): void {
    this.disposed = true;
    this.initializationPromise = null;
    this.initializationUserId = null;
    this.initializing = false;
  }
}
