/**
 * JavaScript compatibility implementation for direct source-serving clients.
 * The TypeScript module is authoritative; npm check/test/build hooks regenerate
 * this ESM file from the typed source before validation and production bundling.
 */
import { Err, Ok } from '../core/result.js';
import {
  createOutboxItem,
  markOutboxSending,
  markOutboxSent,
  markOutboxFailed,
  listRetryable,
  isNetworkLikeError
} from '../domain/outbox.js';

const STORAGE_PREFIX = 'rim.outbox.v2.';

/**
 * Local outbox for text messages when the network fails or the device is offline.
 * Flush is idempotent per item id; successful items are dropped from storage.
 */
export class MessageOutboxService {
  constructor({
    storage = globalThis.localStorage,
    sendText = null,
    notify = () => {},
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
    this.flushing = false;
    this.authSource = null;
    this._onOnline = () => { void this.flush(); };
  }

  #ownerId() {
    const value = this.getUserId?.();
    return value == null ? '' : String(value).trim();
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
      if (!Array.isArray(parsed)) throw new Error('Некорректный формат очереди сообщений.');
      // A tab may have closed while an item was in flight. Requeue it safely;
      // the server-side client_message_id makes retries idempotent.
      return parsed
        .filter(item => item && item.userId === ownerId && item.id && item.conversationId && item.body)
        .map(item => item.status === 'sending' ? { ...item, status: 'pending' } : item);
    } catch (error) {
      this.logger?.warn?.('outbox.read.failed', { ownerId, message: error?.message || String(error) });
      return [];
    }
  }

  #write(items, ownerId = this.#ownerId()) {
    const key = this.#storageKey(ownerId);
    if (!key) return false;
    try {
      const live = (items || []).filter(item => item && item.userId === ownerId && item.status !== 'sent');
      if (!this.storage?.setItem) throw new Error('Локальное хранилище недоступно.');
      this.storage.setItem(key, JSON.stringify(live));
      return true;
    } catch (error) {
      this.logger?.warn?.('outbox.persist.failed', { ownerId, message: error?.message || String(error) });
      return false;
    }
  }

  list() {
    return this.#read();
  }

  listForConversation(conversationId) {
    const id = String(conversationId || '');
    return this.#read().filter(i => i && String(i.conversationId) === id && i.status !== 'sent');
  }

  toLocalMessages(conversationId, userId) {
    return this.listForConversation(conversationId).map(item => ({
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

  enqueueText({ userId = this.#ownerId(), conversationId, conversationType = '', conversationIsPrivate = null, body, replyToMessageId = null, topicId = null, clientMessageId = null }) {
    if (!userId || String(userId) !== this.#ownerId()) return Err(new Error('Очередь доступна только текущему аккаунту.'));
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
    if (!created.ok) return Err(new Error(created.error));
    const items = this.#read();
    items.push(created.value);
    if (!this.#write(items, String(userId))) return Err(new Error('Не удалось сохранить сообщение на устройстве. Освободите место и повторите отправку.'));
    this.logger?.info?.('outbox.enqueued', { id: created.value.id, conversationId });
    return Ok(created.value);
  }

  async flush() {
    if (this.flushing) return Ok({ skipped: true });
    if (!this.sendText) return Err(new Error('sendText не привязан к outbox.'));
    const ownerId = this.#ownerId();
    if (!ownerId) return Err(new Error('Для отправки очереди необходимо войти в аккаунт.'));
    if (this.window?.navigator && this.window.navigator.onLine === false) {
      return Ok({ offline: true });
    }

    this.flushing = true;
    try {
      // Web Locks coordinate independent tabs/windows that share this account's
      // localStorage queue. Waiting (rather than ifAvailable) ensures a second
      // tab re-reads the queue after the first tab has finished.
      const locks = this.window?.navigator?.locks;
      if (typeof locks?.request === 'function') {
        return await locks.request(
          `rim-message-outbox:${encodeURIComponent(ownerId)}`,
          { mode: 'exclusive' },
          () => this.#flushOwner(ownerId)
        );
      }
      // Older browsers retain the original per-instance protection. The
      // server-side client_message_id remains the final idempotency boundary.
      return await this.#flushOwner(ownerId);
    } catch (error) {
      this.logger?.warn?.('outbox.flush.lock.failed', {
        ownerId,
        message: error?.message || String(error)
      });
      return Err(new Error('Не удалось безопасно синхронизировать очередь между вкладками. Повторите попытку.'));
    } finally {
      this.flushing = false;
    }
  }

  async #flushOwner(ownerId) {
    let items = this.#read(ownerId);
    const retryable = listRetryable(items);
    let sent = 0;
    for (const item of retryable) {
      if (this.#ownerId() !== ownerId) break;
      const sending = markOutboxSending(item);
      if (!sending.ok) continue;
      items = items.map(i => (i.id === item.id ? sending.value : i));
      if (!this.#write(items, ownerId)) return Err(new Error('Не удалось обновить локальную очередь. Отправка остановлена.'));
      try {
        const result = await this.sendText(item.body, {
          conversationId: item.conversationId,
          conversationType: item.conversationType,
          conversationIsPrivate: item.conversationIsPrivate,
          replyToMessageId: item.replyToMessageId,
          topicId: item.topicId,
          fromOutbox: true,
          outboxId: item.id,
          skipPolicy: true,
          expectedUserId: ownerId
        });
        if (result && result.ok === false) {
          throw result.error || new Error('Не удалось отправить из outbox.');
        }
        markOutboxSent(sending.value);
        items = items.filter(i => i.id !== item.id);
        if (!this.#write(items, ownerId)) return Err(new Error('Сообщение отправлено, но локальную очередь не удалось обновить.'));
        sent += 1;
        this.logger?.info?.('outbox.sent', { id: item.id });
      } catch (error) {
        const failed = markOutboxFailed(sending.value, error?.message || error);
        items = items.map(i => (i.id === item.id ? failed.value : i));
        this.#write(items, ownerId);
        this.logger?.warn?.('outbox.item.failed', { id: item.id, message: error?.message });
        if (!isNetworkLikeError(error)) {
          // permanent-ish failure: keep failed for manual retry, continue others
          continue;
        }
        // network: stop flush to avoid tight loop
        break;
      }
    }
    return Ok({ sent, remaining: listRetryable(this.#read(ownerId)).length });
  }

  bindOnlineListener() {
    try {
      this.window?.addEventListener?.('online', this._onOnline);
    } catch { /* ignore */ }
  }

  bindAuthListener(auth) {
    if (!auth?.onAuthStateChange || this.authSource === auth) return false;

    // A runtime may rebind after auth-client replacement. Release the previous
    // subscription first so only one listener can schedule queue flushes.
    try { this.authSubscription?.unsubscribe?.(); } catch (error) {
      this.logger?.warn?.('outbox.auth.unsubscribe.failed', { message: error?.message || String(error) });
    }
    this.authSubscription = null;
    this.authSource = null;

    let registration;
    try {
      registration = auth.onAuthStateChange((event, session) => {
        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user?.id) {
          queueMicrotask(() => { void this.flush(); });
        }
      });
    } catch (error) {
      this.logger?.warn?.('outbox.auth.subscribe.failed', { message: error?.message || String(error) });
      return false;
    }

    this.authSource = auth;
    this.authSubscription = registration?.data?.subscription || null;
    if (this.#ownerId()) queueMicrotask(() => { void this.flush(); });
    return true;
  }

  dispose() {
    try { this.authSubscription?.unsubscribe?.(); } catch { /* best effort */ }
    this.authSubscription = null;
    this.authSource = null;
    try {
      this.window?.removeEventListener?.('online', this._onOnline);
    } catch { /* ignore */ }
  }
}

export { isNetworkLikeError };
