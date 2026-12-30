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
  #read(ownerId = this.#ownerId()) {
    const key = this.#storageKey(ownerId);
    if (!key) return [];
    try {
      const raw = this.storage?.getItem?.(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0444\u043E\u0440\u043C\u0430\u0442 \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439.");
      return parsed.filter(
        (item) => isRecord(item) && item.userId === ownerId && Boolean(item.id) && Boolean(item.conversationId) && Boolean(item.body)
      ).map((item) => item.status === "sending" ? { ...item, status: "pending" } : item);
    } catch (error) {
      this.logger?.warn?.("outbox.read.failed", { ownerId, message: error instanceof Error ? error.message : String(error) });
      return [];
    }
  }
  #write(items, ownerId = this.#ownerId()) {
    const key = this.#storageKey(ownerId);
    if (!key) return false;
    try {
      const live = items.filter((item) => item.userId === ownerId && item.status !== "sent");
      if (!this.storage?.setItem) throw new Error("\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0435 \u0445\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E.");
      this.storage.setItem(key, JSON.stringify(live));
      return true;
    } catch (error) {
      this.logger?.warn?.("outbox.persist.failed", { ownerId, message: error instanceof Error ? error.message : String(error) });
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
    clientMessageId = null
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
      clientMessageId
    });
    if (!created.ok) return err(new Error(created.error));
    const items = this.#read();
    items.push(created.value);
    if (!this.#write(items, String(userId))) return err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0430 \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435. \u041E\u0441\u0432\u043E\u0431\u043E\u0434\u0438\u0442\u0435 \u043C\u0435\u0441\u0442\u043E \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0443."));
    this.logger?.info?.("outbox.enqueued", { id: created.value.id, conversationId });
    return ok(created.value);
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
      const latestBeforeSend = this.#read(ownerId);
      const sendingIndex = latestBeforeSend.findIndex((item) => item.id === id);
      if (sendingIndex < 0) continue;
      latestBeforeSend[sendingIndex] = sending.value;
      if (!this.#write(latestBeforeSend, ownerId)) return err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u0443\u044E \u043E\u0447\u0435\u0440\u0435\u0434\u044C. \u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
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
        const latest = this.#read(ownerId).filter((candidate) => candidate.id !== id);
        if (!this.#write(latest, ownerId)) return err(new Error("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E, \u043D\u043E \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u0443\u044E \u043E\u0447\u0435\u0440\u0435\u0434\u044C \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C."));
        sent += 1;
        this.logger?.info?.("outbox.sent", { id });
      } catch (error) {
        const latest = this.#read(ownerId);
        const index = latest.findIndex((candidate) => candidate.id === id);
        if (index >= 0) {
          const failed = markOutboxFailed(latest[index], error instanceof Error ? error.message : error);
          if (failed.ok) {
            latest[index] = failed.value;
            this.#write(latest, ownerId);
          }
        }
        this.logger?.warn?.("outbox.item.failed", { id, message: error instanceof Error ? error.message : String(error) });
        if (isNetworkLikeError(error)) break;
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
