import {
  createOutboxItem,
  markOutboxSending,
  markOutboxFailed,
  listRetryable,
  isNetworkLikeError
} from "../domain/outbox.js";
const STORAGE_PREFIX = "rim.outbox.v2.";
function ok(value) {
  return Object.freeze({ ok: true, value });
}
function err(error) {
  return Object.freeze({ ok: false, error });
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
class MessageOutboxService {
  storage;
  sendText;
  notify;
  logger;
  window;
  getUserId;
  flushing = false;
  retryTimer = null;
  authSource = null;
  authSubscription = null;
  _onOnline;
  constructor({
    storage = globalThis.localStorage,
    sendText = null,
    notify = () => {
    },
    logger = null,
    windowRef = globalThis.window,
    getUserId = () => null
  } = {}) {
    this.storage = storage;
    this.sendText = sendText;
    this.notify = notify;
    this.logger = logger;
    this.window = windowRef;
    this.getUserId = getUserId;
    this._onOnline = () => {
      this.#clearRetryTimer();
      void this.flush();
    };
  }
  #ownerId() {
    const value = this.getUserId?.();
    return value == null ? "" : String(value).trim();
  }
  #storageKey(ownerId = this.#ownerId()) {
    return ownerId ? `${STORAGE_PREFIX}${encodeURIComponent(ownerId)}` : null;
  }
  #itemStoragePrefix(ownerId) {
    return `${this.#storageKey(ownerId)}.item.`;
  }
  #itemStorageKey(ownerId, itemId) {
    return `${this.#itemStoragePrefix(ownerId)}${encodeURIComponent(itemId)}`;
  }
  #supportsItemStorage() {
    try {
      return typeof this.storage?.key === "function" && typeof this.storage?.removeItem === "function" && Number.isFinite(Number(this.storage?.length));
    } catch {
      return false;
    }
  }
  #normalizeStoredItem(value, ownerId) {
    if (!isRecord(value) || value.userId !== ownerId || !value.id || !value.conversationId || !value.body) return null;
    if (value.status === "sent") return null;
    return value.status === "sending" ? { ...value, status: "pending" } : value;
  }
  #readLegacy(ownerId) {
    const key = this.#storageKey(ownerId);
    if (!key) return [];
    try {
      const raw = this.storage?.getItem?.(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0444\u043E\u0440\u043C\u0430\u0442 \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439.");
      return parsed.map((item) => this.#normalizeStoredItem(item, ownerId)).filter((item) => item !== null);
    } catch (error) {
      this.logger?.warn?.("outbox.read.failed", { ownerId, message: error instanceof Error ? error.message : String(error) });
      return [];
    }
  }
  #read(ownerId = this.#ownerId()) {
    if (!ownerId) return [];
    if (!this.#supportsItemStorage()) return this.#readLegacy(ownerId);
    const items = /* @__PURE__ */ new Map();
    const legacy = this.#readLegacy(ownerId);
    let migrated = true;
    for (const item of legacy) {
      try {
        this.storage.setItem(this.#itemStorageKey(ownerId, item.id), JSON.stringify(item));
        items.set(item.id, item);
      } catch (error) {
        migrated = false;
        this.logger?.warn?.("outbox.migrate.item.failed", { ownerId, id: item.id, message: error instanceof Error ? error.message : String(error) });
      }
    }
    const legacyKey = this.#storageKey(ownerId);
    if (migrated && legacyKey && legacy.length) {
      try {
        this.storage.removeItem(legacyKey);
      } catch {
      }
    }
    const prefix = this.#itemStoragePrefix(ownerId);
    const length = Number(this.storage?.length || 0);
    for (let index = 0; index < length; index += 1) {
      let key;
      try {
        key = this.storage?.key?.(index);
      } catch (error) {
        this.logger?.warn?.("outbox.keys.read.failed", { ownerId, message: error instanceof Error ? error.message : String(error) });
        break;
      }
      if (!key?.startsWith(prefix)) continue;
      try {
        const raw = this.storage?.getItem?.(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (isRecord(parsed) && parsed.userId === ownerId && parsed.id && parsed.status === "sent") {
          items.delete(String(parsed.id));
          continue;
        }
        const item = this.#normalizeStoredItem(parsed, ownerId);
        if (item) items.set(item.id, item);
      } catch (error) {
        this.logger?.warn?.("outbox.item.read.failed", { ownerId, key, message: error instanceof Error ? error.message : String(error) });
      }
    }
    return [...items.values()].sort((left, right) => left.clientCreatedAt - right.clientCreatedAt || left.id.localeCompare(right.id));
  }
  #writeItem(item, ownerId = this.#ownerId()) {
    if (!ownerId || item.userId !== ownerId) return false;
    try {
      if (!this.storage?.setItem) throw new Error("\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0435 \u0445\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E.");
      if (this.#supportsItemStorage()) {
        this.storage.setItem(this.#itemStorageKey(ownerId, item.id), JSON.stringify(item));
      } else {
        const items = this.#readLegacy(ownerId).filter((candidate) => candidate.id !== item.id);
        if (item.status !== "sent") items.push(item);
        const key = this.#storageKey(ownerId);
        if (!key) return false;
        this.storage.setItem(key, JSON.stringify(items));
      }
      return true;
    } catch (error) {
      this.logger?.warn?.("outbox.persist.failed", { ownerId, id: item.id, message: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }
  #removeItem(itemId, ownerId = this.#ownerId()) {
    if (!ownerId) return false;
    try {
      if (this.#supportsItemStorage()) {
        const legacyKey = this.#storageKey(ownerId);
        const hasLegacyCopy = Boolean(legacyKey && this.storage?.getItem?.(legacyKey));
        if (hasLegacyCopy) {
          this.storage.setItem(this.#itemStorageKey(ownerId, itemId), JSON.stringify({
            id: itemId,
            userId: ownerId,
            status: "sent"
          }));
        } else {
          this.storage.removeItem(this.#itemStorageKey(ownerId, itemId));
        }
      } else {
        const key = this.#storageKey(ownerId);
        if (!key || !this.storage?.setItem) return false;
        const items = this.#readLegacy(ownerId).filter((item) => item.id !== itemId);
        this.storage.setItem(key, JSON.stringify(items));
      }
      return true;
    } catch (error) {
      this.logger?.warn?.("outbox.remove.failed", { ownerId, id: itemId, message: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }
  list() {
    return this.#read();
  }
  listForConversation(conversationId) {
    const id = String(conversationId || "");
    return this.#read().filter((item) => String(item.conversationId) === id && item.status !== "sent");
  }
  toLocalMessages(conversationId, userId) {
    return this.listForConversation(conversationId).map((item) => ({
      id: `outbox:${item.id}`,
      conversation_id: item.conversationId,
      sender_id: userId,
      body: item.body,
      created_at: new Date(item.clientCreatedAt || Date.now()).toISOString(),
      clientCreatedAt: item.clientCreatedAt,
      _rimOutboxPending: true,
      _rimOutboxId: item.id,
      _rimOutboxStatus: item.status
    }));
  }
  enqueueText({
    userId = this.#ownerId(),
    conversationId,
    conversationType = "",
    conversationIsPrivate = null,
    body,
    replyToMessageId = null,
    topicId = null,
    clientMessageId = null,
    clientCreatedAt
  }) {
    if (!userId || String(userId) !== this.#ownerId()) return err(new Error("\u041E\u0447\u0435\u0440\u0435\u0434\u044C \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430 \u0442\u043E\u043B\u044C\u043A\u043E \u0442\u0435\u043A\u0443\u0449\u0435\u043C\u0443 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0443."));
    const created = createOutboxItem({
      userId,
      conversationId,
      conversationType,
      conversationIsPrivate,
      body,
      replyToMessageId,
      topicId,
      clientMessageId,
      clientCreatedAt
    });
    if (!created.ok) return err(new Error(created.error));
    if (!this.#writeItem(created.value, String(userId))) return err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0430 \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435. \u041E\u0441\u0432\u043E\u0431\u043E\u0434\u0438\u0442\u0435 \u043C\u0435\u0441\u0442\u043E \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0443."));
    this.logger?.info?.("outbox.enqueued", { id: created.value.id, conversationId });
    return ok(created.value);
  }
  #clearRetryTimer() {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }
  #scheduleRetry(ownerId) {
    this.#clearRetryTimer();
    if (!ownerId || this.#ownerId() !== ownerId || this.window?.navigator?.onLine === false) return;
    const now = Date.now();
    const nextAttemptAt = this.#read(ownerId)
      .filter(item => item.status === "failed" && Number(item.nextAttemptAt) > now)
      .reduce((earliest, item) => Math.min(earliest, Number(item.nextAttemptAt)), Number.POSITIVE_INFINITY);
    if (!Number.isFinite(nextAttemptAt)) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.#ownerId() === ownerId) void this.flush();
    }, Math.max(0, nextAttemptAt - Date.now()));
  }
  async flush() {
    if (this.flushing) return ok({ skipped: true });
    if (!this.sendText) return err(new Error("sendText \u043D\u0435 \u043F\u0440\u0438\u0432\u044F\u0437\u0430\u043D \u043A outbox."));
    const ownerId = this.#ownerId();
    if (!ownerId) return err(new Error("\u0414\u043B\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u043D\u0435\u043E\u0431\u0445\u043E\u0434\u0438\u043C\u043E \u0432\u043E\u0439\u0442\u0438 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442."));
    if (this.window?.navigator && this.window.navigator.onLine === false) return ok({ offline: true });
    this.flushing = true;
    try {
      const locks = this.window?.navigator?.locks;
      if (typeof locks?.request === "function") {
        return await locks.request(
          `rim-message-outbox:${encodeURIComponent(ownerId)}`,
          { mode: "exclusive" },
          () => this.#flushOwner(ownerId)
        );
      }
      return await this.#flushOwner(ownerId);
    } catch (error) {
      this.logger?.warn?.("outbox.flush.lock.failed", { ownerId, message: error instanceof Error ? error.message : String(error) });
      return err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E \u0441\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043E\u0447\u0435\u0440\u0435\u0434\u044C \u043C\u0435\u0436\u0434\u0443 \u0432\u043A\u043B\u0430\u0434\u043A\u0430\u043C\u0438. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443."));
    } finally {
      this.flushing = false;
      this.#scheduleRetry(ownerId);
    }
  }
  async #flushOwner(ownerId) {
    const retryableIds = listRetryable(this.#read(ownerId)).map((item) => item.id);
    let sent = 0;
    for (const id of retryableIds) {
      if (this.#ownerId() !== ownerId) break;
      const current = this.#read(ownerId).find((item) => item.id === id);
      if (!current || !listRetryable([current]).length) continue;
      const sending = markOutboxSending(current);
      if (!sending.ok) continue;
      if (!this.#writeItem(sending.value, ownerId)) return err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u0443\u044E \u043E\u0447\u0435\u0440\u0435\u0434\u044C. \u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
      try {
        const result = await this.sendText(current.body, {
          conversationId: current.conversationId,
          conversationType: current.conversationType,
          conversationIsPrivate: current.conversationIsPrivate,
          replyToMessageId: current.replyToMessageId,
          topicId: current.topicId,
          fromOutbox: true,
          outboxId: current.id,
          skipPolicy: true,
          expectedUserId: ownerId
        });
        if (result && result.ok === false) throw result.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u0438\u0437 outbox.");
        if (!this.#removeItem(id, ownerId)) return err(new Error("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E, \u043D\u043E \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u0443\u044E \u043E\u0447\u0435\u0440\u0435\u0434\u044C \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C."));
        sent += 1;
        this.logger?.info?.("outbox.sent", { id });
      } catch (error) {
        const latest = this.#read(ownerId).find((candidate) => candidate.id === id);
        if (latest) {
          const failed = markOutboxFailed(latest, error instanceof Error ? error.message : error);
          if (failed.ok) this.#writeItem(failed.value, ownerId);
        }
        this.logger?.warn?.("outbox.item.failed", { id, message: error instanceof Error ? error.message : String(error) });
        // Strict FIFO: a failed head item blocks later messages until it is retried or removed.
        break;
      }
    }
    return ok({ sent, remaining: listRetryable(this.#read(ownerId)).length });
  }
  bindOnlineListener() {
    try {
      this.window?.addEventListener?.("online", this._onOnline);
    } catch {
    }
  }
  bindAuthListener(auth) {
    if (!auth?.onAuthStateChange || this.authSource === auth) return false;
    try {
      this.authSubscription?.unsubscribe?.();
    } catch (error) {
      this.logger?.warn?.("outbox.auth.unsubscribe.failed", { message: error instanceof Error ? error.message : String(error) });
    }
    this.authSubscription = null;
    this.authSource = null;
    let registration;
    try {
      registration = auth.onAuthStateChange((event, session) => {
        if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED") && session?.user?.id) {
          queueMicrotask(() => {
            void this.flush();
          });
        }
      });
    } catch (error) {
      this.logger?.warn?.("outbox.auth.subscribe.failed", { message: error instanceof Error ? error.message : String(error) });
      return false;
    }
    this.authSource = auth;
    this.authSubscription = registration?.data?.subscription || null;
    if (this.#ownerId()) queueMicrotask(() => {
      void this.flush();
    });
    return true;
  }
  dispose() {
    this.#clearRetryTimer();
    try {
      this.authSubscription?.unsubscribe?.();
    } catch {
    }
    this.authSubscription = null;
    this.authSource = null;
    try {
      this.window?.removeEventListener?.("online", this._onOnline);
    } catch {
    }
  }
}
export {
  MessageOutboxService,
  isNetworkLikeError
};
