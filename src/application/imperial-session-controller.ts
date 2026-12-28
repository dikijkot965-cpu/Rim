/**
 * Owns imperial role / session feature flags used across admin and UI gates.
 * Does not own the full admin panel DOM — only the authorization projection.
 */
export interface ImperialSessionState {
  admin: boolean;
  role: string | null;
  memberNumber: string | number | null;
  notificationCount: number;
}
export interface ImperialSessionUser { readonly id: string; }
interface ImperialQueryResult { readonly data?: unknown; readonly count?: number | null; readonly error: unknown | null; }
interface ImperialQueryBuilder {
  select(columns: string, options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }): ImperialQueryBuilder;
  eq(column: string, value: string | boolean): ImperialQueryBuilder & PromiseLike<ImperialQueryResult>;
  maybeSingle(): PromiseLike<ImperialQueryResult>;
}
export interface ImperialSessionClient {
  from(table: 'app_user_roles' | 'app_notifications'): ImperialQueryBuilder;
}
export interface ImperialFeatureGlobals {
  admin: boolean; memberNumber: string | number | null; unreadCount: number; notificationCount: number;
  channelWallpaperUrl: string | null; personalWallpaperUrl: string | null;
  bulletinRows: unknown[]; achievementRows: unknown[];
}
export interface ImperialSessionWindow { IMPERIAL_FEATURES?: ImperialFeatureGlobals; }
export interface ImperialSessionLogger { warn?(event: string, details?: Record<string, unknown>): void; }
export interface ImperialSessionControllerOptions {
  readonly client?: ImperialSessionClient | null;
  readonly getUser?: () => ImperialSessionUser | null | undefined;
  readonly windowRef?: ImperialSessionWindow | null;
  readonly logger?: ImperialSessionLogger | null;
}
function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') return error.message;
  return String(error);
}
/** Owns the current user's imperial authorization projection and badge count. */
export class ImperialSessionController {
  private readonly client: ImperialSessionClient | null | undefined;
  private readonly getUser: ImperialSessionControllerOptions['getUser'];
  private readonly window: ImperialSessionWindow | null | undefined;
  private readonly logger: ImperialSessionLogger | null | undefined;
  private state: ImperialSessionState = { admin: false, role: null, memberNumber: null, notificationCount: 0 };
  private disposed = false;
  private roleRequestSequence = 0;
  private notificationRequestSequence = 0;
  private activeUserId: string | null = null;
  constructor({
    client, getUser,
    windowRef = globalThis.window as unknown as ImperialSessionWindow | undefined,
    logger = null
  }: ImperialSessionControllerOptions = {}) {
    this.client = client; this.getUser = getUser; this.window = windowRef; this.logger = logger;
  }
  get features(): ImperialSessionState { return { ...this.state }; }
  isAdmin(): boolean { return this.state.admin === true; }
  isImperator(): boolean { return this.isAdmin(); }
  #syncGlobals(): void {
    if (!this.window) return;
    const target = this.window.IMPERIAL_FEATURES || (this.window.IMPERIAL_FEATURES = {
      admin: false, memberNumber: null, unreadCount: 0, notificationCount: 0,
      channelWallpaperUrl: null, personalWallpaperUrl: null, bulletinRows: [], achievementRows: []
    });
    target.admin = this.state.admin;
    target.memberNumber = this.state.memberNumber;
    target.notificationCount = this.state.notificationCount;
  }
  #activateUser(userId: string | null): void {
    if (this.activeUserId === userId) return;
    this.activeUserId = userId;
    this.state.admin = false;
    this.state.role = null;
    this.state.memberNumber = null;
    this.state.notificationCount = 0;
    this.#syncGlobals();
  }
  #isCurrentRequest(sequence: number, userId: string, kind: 'role' | 'notification'): boolean {
    const currentSequence = kind === 'role' ? this.roleRequestSequence : this.notificationRequestSequence;
    return !this.disposed && sequence === currentSequence && this.activeUserId === userId && this.getUser?.()?.id === userId;
  }
  #warn(event: string, error: unknown): void {
    try { this.logger?.warn?.(event, { message: errorMessage(error) }); }
    catch { /* Diagnostics must not change authorization or badge state. */ }
  }
  async loadRole(): Promise<ImperialSessionState> {
    if (this.disposed) return this.state;
    const sequence = ++this.roleRequestSequence;
    const user = this.getUser?.();
    this.#activateUser(user?.id || null);
    if (!user?.id) return this.state;
    try {
      if (!this.client) throw new Error('Supabase client is unavailable.');
      const { data, error } = await this.client.from('app_user_roles').select('role').eq('user_id', user.id).maybeSingle();
      if (error) throw error;
      if (!this.#isCurrentRequest(sequence, user.id, 'role')) return this.state;
      const row = typeof data === 'object' && data !== null ? data as Record<string, unknown> : null;
      const role = typeof row?.role === 'string' ? row.role : null;
      this.state.role = role; this.state.admin = role === 'superadmin'; this.#syncGlobals(); return this.state;
    } catch (error) {
      if (this.#isCurrentRequest(sequence, user.id, 'role')) this.#warn('imperial.role.load.failed', error);
      return this.state;
    }
  }
  async loadNotificationBadge(): Promise<number> {
    if (this.disposed) return 0;
    const sequence = ++this.notificationRequestSequence;
    const user = this.getUser?.();
    this.#activateUser(user?.id || null);
    if (!user?.id) return 0;
    try {
      if (!this.client) throw new Error('Supabase client is unavailable.');
      const { count, error } = await this.client.from('app_notifications')
        .select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('is_read', false);
      if (error) throw error;
      if (!this.#isCurrentRequest(sequence, user.id, 'notification')) return this.state.notificationCount;
      this.state.notificationCount = Number.isFinite(Number(count)) ? Math.max(0, Number(count)) : 0;
      this.#syncGlobals(); return this.state.notificationCount;
    } catch (error) {
      if (this.#isCurrentRequest(sequence, user.id, 'notification')) this.#warn('imperial.notifications.count.failed', error);
      return this.state.notificationCount;
    }
  }
  dispose(): void {
    this.disposed = true; this.roleRequestSequence += 1; this.notificationRequestSequence += 1;
  }
}
