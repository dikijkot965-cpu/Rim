function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") return error.message;
  return String(error);
}
class ImperialSessionController {
  client;
  getUser;
  window;
  logger;
  state = { admin: false, role: null, memberNumber: null, notificationCount: 0 };
  disposed = false;
  roleRequestSequence = 0;
  notificationRequestSequence = 0;
  activeUserId = null;
  constructor({
    client,
    getUser,
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.window = windowRef;
    this.logger = logger;
  }
  get features() {
    return { ...this.state };
  }
  isAdmin() {
    return this.state.admin === true;
  }
  isImperator() {
    return this.isAdmin();
  }
  #syncGlobals() {
    if (!this.window) return;
    const target = this.window.IMPERIAL_FEATURES || (this.window.IMPERIAL_FEATURES = {
      admin: false,
      memberNumber: null,
      unreadCount: 0,
      notificationCount: 0,
      channelWallpaperUrl: null,
      personalWallpaperUrl: null,
      bulletinRows: [],
      achievementRows: []
    });
    target.admin = this.state.admin;
    if (this.state.memberNumber != null) target.memberNumber = this.state.memberNumber;
    target.notificationCount = this.state.notificationCount;
  }
  #activateUser(userId) {
    if (this.activeUserId === userId) return;
    this.activeUserId = userId;
    this.state.admin = false;
    this.state.role = null;
    this.state.notificationCount = 0;
    this.#syncGlobals();
  }
  #isCurrentRequest(sequence, userId, kind) {
    const currentSequence = kind === "role" ? this.roleRequestSequence : this.notificationRequestSequence;
    return !this.disposed && sequence === currentSequence && this.activeUserId === userId && this.getUser?.()?.id === userId;
  }
  #warn(event, error) {
    try {
      this.logger?.warn?.(event, { message: errorMessage(error) });
    } catch {
    }
  }
  async loadRole() {
    if (this.disposed) return this.state;
    const sequence = ++this.roleRequestSequence;
    const user = this.getUser?.();
    this.#activateUser(user?.id || null);
    if (!user?.id) return this.state;
    try {
      if (!this.client) throw new Error("Supabase client is unavailable.");
      const { data, error } = await this.client.from("app_user_roles").select("role").eq("user_id", user.id).maybeSingle();
      if (error) throw error;
      if (!this.#isCurrentRequest(sequence, user.id, "role")) return this.state;
      const row = typeof data === "object" && data !== null ? data : null;
      const role = typeof row?.role === "string" ? row.role : null;
      this.state.role = role;
      this.state.admin = role === "superadmin";
      this.#syncGlobals();
      return this.state;
    } catch (error) {
      if (this.#isCurrentRequest(sequence, user.id, "role")) this.#warn("imperial.role.load.failed", error);
      return this.state;
    }
  }
  async loadNotificationBadge() {
    if (this.disposed) return 0;
    const sequence = ++this.notificationRequestSequence;
    const user = this.getUser?.();
    this.#activateUser(user?.id || null);
    if (!user?.id) return 0;
    try {
      if (!this.client) throw new Error("Supabase client is unavailable.");
      const { count, error } = await this.client.from("app_notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("is_read", false);
      if (error) throw error;
      if (!this.#isCurrentRequest(sequence, user.id, "notification")) return this.state.notificationCount;
      this.state.notificationCount = Number.isFinite(Number(count)) ? Math.max(0, Number(count)) : 0;
      this.#syncGlobals();
      return this.state.notificationCount;
    } catch (error) {
      if (this.#isCurrentRequest(sequence, user.id, "notification")) this.#warn("imperial.notifications.count.failed", error);
      return this.state.notificationCount;
    }
  }
  dispose() {
    this.disposed = true;
    this.roleRequestSequence += 1;
    this.notificationRequestSequence += 1;
  }
}
export {
  ImperialSessionController
};
