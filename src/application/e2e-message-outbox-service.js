import { Err, Ok } from '../core/result.js';
import { isNetworkLikeError } from './message-outbox-service.js';

function createClientMessageId(cryptoRef) {
  if (typeof cryptoRef?.randomUUID === 'function') return cryptoRef.randomUUID();
  if (typeof cryptoRef?.getRandomValues !== 'function') throw new Error('Secure random generation is unavailable for the E2E outbox.');
  const bytes = cryptoRef.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * E2E-only offline queue. Message bodies are written only through the
 * encrypted IndexedDB local-message store; this service never uses localStorage.
 */
export class E2EMessageOutboxService {
  constructor({ store, sendText, getUser, windowRef = globalThis.window, logger = console } = {}) {
    this.store = store;
    this.sendText = sendText;
    this.getUser = getUser;
    this.windowRef = windowRef;
    this.logger = logger;
    this.crypto = windowRef?.crypto || globalThis.crypto;
    this.flushPromise = null;
    this.disposed = false;
    this.onlineHandler = () => { void this.flush(); };
    this.authSource = null;
    this.authSubscription = null;
    this.onlineBound = false;
    this.relaySource = null;
    this.relayUnsubscribe = null;
  }

  #userId() {
    return String(this.getUser?.()?.id || '');
  }

  #online() {
    return this.windowRef?.navigator?.onLine !== false;
  }

  async enqueueText({ conversationId, body, scopeType, scopeEpoch, replyToMessageId = null, clientMessageId: requestedClientMessageId = null } = {}) {
    const userId = this.#userId();
    const id = String(conversationId || '');
    const type = String(scopeType || '');
    let epoch;
    try { epoch = Number(scopeEpoch); }
    catch (error) { return Err(error instanceof Error ? error : new Error(String(error))); }
    const text = String(body ?? '');
    if (!userId || !id || !['direct', 'group'].includes(type) || scopeEpoch == null || !Number.isSafeInteger(epoch) || epoch < 0 || !text.trim() || text.length > 10000) {
      return Err(new Error('Недостаточно проверенных данных для зашифрованной офлайн-очереди.'));
    }
    if (typeof this.store?.putPendingOutgoing !== 'function') return Err(new Error('Зашифрованное локальное хранилище E2E недоступно.'));
    try {
      let clientMessageId;
      try { clientMessageId = String(requestedClientMessageId || createClientMessageId(this.crypto)); }
      catch (error) { return Err(error instanceof Error ? error : new Error(String(error))); }
      if (!/^[A-Za-z0-9_-]{1,90}$/.test(clientMessageId)) return Err(new Error('Некорректный ID E2E-сообщения.'));
      const messageId = `${userId}:${clientMessageId}`;
      const queued = await this.store.putPendingOutgoing({
        messageId, clientMessageId, conversationId: id, body: text,
        senderId: userId, recipientId: '', direction: 'outgoing',
        scopeType: type, scopeEpoch: epoch, replyTo: replyToMessageId,
        timestamp: Date.now()
      }, { expectedUserId: userId });
      if (this.#userId() !== userId) return Err(new Error('Аккаунт изменился; E2E-сообщение не добавлено в очередь нового аккаунта.'));
      return Ok(queued);
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async flush() {
    if (this.disposed) return Err(new Error('E2E outbox is disposed.'));
    if (!this.store) return Err(new Error('Зашифрованное локальное хранилище E2E недоступно.'));
    if (this.flushPromise) return this.flushPromise;
    const userId = this.#userId();
    if (!userId) return Err(new Error('Требуется вход в РИМ для отправки E2E-очереди.'));
    if (!this.#online()) return Ok({ sent: 0, offline: true });
    const run = async () => {
      if (this.#userId() !== userId) return Err(new Error('Аккаунт изменился перед отправкой E2E-очереди.'));
      const pending = await this.store.listPendingOutgoing({ expectedUserId: userId, limit: 100 });
      let sent = 0;
      let failed = 0;
      for (const item of pending) {
        if (this.disposed || this.#userId() !== userId) break;
        if (!this.#online()) break;
        const conversationType = item.scopeType === 'direct' ? 'direct' : 'group';
        const result = await this.sendText?.(item.body, {
          fromOutbox: true,
          outboxId: item.clientMessageId,
          conversationId: item.conversationId,
          conversationType,
          conversationIsPrivate: conversationType === 'group',
          expectedUserId: userId,
          expectedE2E: true,
          expectedScopeEpoch: item.scopeEpoch,
          replyToMessageId: item.replyTo || null
        });
        if (!result?.ok) {
          failed += 1;
          const error = result?.error || new Error('E2E outbox send failed.');
          this.logger?.warn?.('e2e.outbox.delivery_failed', { conversationId: item.conversationId, messageId: item.messageId, message: error.message || String(error) });
          if (isNetworkLikeError(error) || !this.#online()) break;
          try {
            await this.store.updateOutgoingDeliveryState(item.messageId, 'failed', {
              expectedUserId: userId, expectedCurrentState: 'pending', lastError: error.message || String(error)
            });
          } catch (stateError) {
            this.logger?.warn?.('e2e.outbox.mark_failed_failed', { messageId: item.messageId, message: stateError?.message || String(stateError) });
          }
          continue;
        }
        if (this.#userId() !== userId) break;
        try {
          await this.store.updateOutgoingDeliveryState(item.messageId, 'sent', { expectedUserId: userId });
        } catch (error) {
          this.logger?.warn?.('e2e.outbox.mark_sent_failed', { messageId: item.messageId, message: error?.message || String(error) });
        }
        sent += 1;
      }
      if (this.#userId() !== userId) return Err(new Error('Аккаунт изменился во время отправки E2E-очереди.'));
      const remaining = await this.store.listPendingOutgoing({ expectedUserId: userId, limit: 100 });
      return Ok({ sent, failed, remaining: remaining.length });
    };
    this.flushPromise = (async () => {
      try {
        const locks = this.windowRef?.navigator?.locks;
        return locks?.request
          ? await locks.request(`rim-e2e-outbox:${userId}`, { mode: 'exclusive' }, run)
          : await run();
      } catch (error) {
        return Err(error instanceof Error ? error : new Error(String(error)));
      } finally {
        this.flushPromise = null;
      }
    })();
    return this.flushPromise;
  }

  bindRelayListener(relay) {
    if (!relay?.subscribeRelayConnectionState || this.relaySource === relay) return false;
    try { this.relayUnsubscribe?.(); } catch { /* best effort */ }
    this.relayUnsubscribe = null;
    this.relaySource = relay;
    try {
      this.relayUnsubscribe = relay.subscribeRelayConnectionState(state => {
        if (state?.state === 'connected' && this.#online() && this.#userId()) {
          queueMicrotask(() => { void this.flush(); });
        }
      }) || null;
      return Boolean(this.relayUnsubscribe);
    } catch (error) {
      this.relaySource = null;
      this.logger?.warn?.('e2e.outbox.relay.subscribe.failed', { message: error?.message || String(error) });
      return false;
    }
  }

  async retry(messageId) {
    const userId = this.#userId();
    if (!userId || !messageId) return Err(new Error('Требуется активный аккаунт и сообщение для повтора.'));
    if (!this.store) return Err(new Error('Зашифрованное локальное хранилище E2E недоступно.'));
    if (!this.#online()) return Ok({ sent: 0, offline: true });
    try {
      const restored = await this.store.updateOutgoingDeliveryState(String(messageId), 'pending', {
        expectedUserId: userId, expectedCurrentState: 'failed'
      });
      if (!restored) return Err(new Error('Сообщение не найдено или уже не ожидает ручного повтора.'));
      return this.flush();
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  bindOnlineListener() {
    if (this.onlineBound) return false;
    this.windowRef?.addEventListener?.('online', this.onlineHandler);
    this.onlineBound = true;
    return true;
  }

  bindAuthListener(auth) {
    if (!auth?.onAuthStateChange || this.authSource === auth) return false;
    try { this.authSubscription?.unsubscribe?.(); } catch { /* best effort */ }
    this.authSubscription = null;
    this.authSource = null;
    let registration;
    try {
      registration = auth.onAuthStateChange((event, session) => {
        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user?.id && String(session.user.id) === this.#userId()) {
          queueMicrotask(() => { void this.flush(); });
        }
      });
    } catch (error) {
      this.logger?.warn?.('e2e.outbox.auth.subscribe.failed', { message: error?.message || String(error) });
      return false;
    }
    this.authSource = auth;
    this.authSubscription = registration?.data?.subscription || null;
    if (this.#userId()) queueMicrotask(() => { void this.flush(); });
    return true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.onlineBound) this.windowRef?.removeEventListener?.('online', this.onlineHandler);
    this.onlineBound = false;
    try { this.authSubscription?.unsubscribe?.(); } catch { /* best effort */ }
    this.authSubscription = null;
    this.authSource = null;
    try { this.relayUnsubscribe?.(); } catch { /* best effort */ }
    this.relayUnsubscribe = null;
    this.relaySource = null;
  }
}
