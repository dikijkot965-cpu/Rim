import { isNetworkLikeError } from './message-outbox-service.js';
export type E2EScopeType = 'direct' | 'group';
export interface E2EQueuedMessage {
  readonly messageId: string; readonly clientMessageId: string; readonly conversationId: string;
  readonly body: string; readonly scopeType: E2EScopeType; readonly scopeEpoch: number; readonly replyTo?: string | null;
}
export interface E2EPendingOutgoingInput extends E2EQueuedMessage {
  readonly senderId: string; readonly recipientId: ''; readonly direction: 'outgoing'; readonly timestamp: number;
}
export interface E2EMessageStorePort {
  putPendingOutgoing(message: E2EPendingOutgoingInput, options: { readonly expectedUserId: string }): Promise<unknown>;
  listPendingOutgoing(options: { readonly expectedUserId: string; readonly limit: number }): Promise<readonly E2EQueuedMessage[]>;
  updateOutgoingDeliveryState(messageId: string, state: 'pending' | 'failed' | 'sent', options?: {
    readonly expectedUserId: string; readonly expectedCurrentState?: 'pending' | 'failed' | 'sent'; readonly lastError?: string;
  }): Promise<boolean>;
}
export interface E2ESendOptions {
  readonly fromOutbox: true; readonly outboxId: string; readonly conversationId: string;
  readonly conversationType: E2EScopeType; readonly conversationIsPrivate: boolean;
  readonly expectedUserId: string; readonly expectedE2E: true; readonly expectedScopeEpoch: number;
  readonly replyToMessageId: string | null;
}
export interface E2ESendResult { readonly ok?: boolean; readonly error?: unknown; readonly value?: unknown; }
export type E2ESendText = (body: string, options: E2ESendOptions) => Promise<E2ESendResult | null | undefined>;
export interface E2EOutboxUser { readonly id?: string | number | null; }
export interface E2EOutboxLogger { warn?(event: string, context?: Record<string, unknown>): void; }
interface CryptoPort { randomUUID?: () => string; getRandomValues?: (array: Uint8Array) => Uint8Array; }
interface LockPort { request<T>(name: string, options: { readonly mode: 'exclusive' }, callback: () => Promise<T>): Promise<T>; }
interface WindowPort {
  readonly crypto?: CryptoPort;
  readonly navigator?: { readonly onLine?: boolean; readonly locks?: LockPort };
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}
interface AuthSession { readonly user?: { readonly id?: string | null } | null; }
interface AuthSubscription { unsubscribe?(): void; }
interface AuthRegistration { readonly data?: { readonly subscription?: AuthSubscription | null } | null; }
interface AuthClient {
  onAuthStateChange?(callback: (event: string, session: AuthSession | null) => void): AuthRegistration;
}
interface RelayPort {
  subscribeRelayConnectionState?(callback: (state: { readonly state?: string }) => void): (() => void) | null | undefined;
}
export type E2EOutboxResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Error };
export type E2EFlushSummary = { readonly sent: number; readonly offline: true } | { readonly sent: number; readonly failed: number; readonly remaining: number };
function ok<T>(value: T): E2EOutboxResult<T> { return Object.freeze({ ok: true, value }); }
function err(error: unknown): E2EOutboxResult<never> {
  return Object.freeze({ ok: false, error: error instanceof Error ? error : new Error(String(error)) });
}
function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) return String((error as { message?: unknown }).message ?? error);
  return String(error);
}
function createClientMessageId(cryptoRef: CryptoPort | undefined): string {
  if (typeof cryptoRef?.randomUUID === 'function') return cryptoRef.randomUUID();
  if (typeof cryptoRef?.getRandomValues !== 'function') throw new Error('Secure random generation is unavailable for the E2E outbox.');
  const bytes = cryptoRef.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
/** E2E-only queue. Bodies are persisted only through the encrypted IndexedDB local-message store. */
export class E2EMessageOutboxService {
  private readonly store: E2EMessageStorePort | null | undefined;
  sendText: E2ESendText | null | undefined;
  private readonly getUser: () => E2EOutboxUser | null | undefined;
  private readonly windowRef: WindowPort | undefined;
  private readonly logger: E2EOutboxLogger | null | undefined;
  private readonly crypto: CryptoPort | undefined;
  private flushPromise: Promise<E2EOutboxResult<E2EFlushSummary>> | null = null;
  private disposed = false;
  private readonly onlineHandler: () => void;
  private authSource: AuthClient | null = null;
  private authSubscription: AuthSubscription | null = null;
  private onlineBound = false;
  private relaySource: RelayPort | null = null;
  private relayUnsubscribe: (() => void) | null = null;
  constructor({ store, sendText, getUser, windowRef = globalThis.window, logger = console }: {
    store: E2EMessageStorePort | null | undefined; sendText?: E2ESendText | null;
    getUser: () => E2EOutboxUser | null | undefined; windowRef?: WindowPort; logger?: E2EOutboxLogger | null;
  }) {
    this.store = store; this.sendText = sendText; this.getUser = getUser;
    this.windowRef = windowRef; this.logger = logger;
    this.crypto = windowRef?.crypto || globalThis.crypto;
    this.onlineHandler = () => { void this.flush(); };
  }
  #userId(): string { return String(this.getUser?.()?.id || ''); }
  #online(): boolean { return this.windowRef?.navigator?.onLine !== false; }
  async enqueueText({ conversationId, body, scopeType, scopeEpoch, replyToMessageId = null, clientMessageId: requestedClientMessageId = null, clientCreatedAt = null }: {
    conversationId?: unknown; body?: unknown; scopeType?: unknown; scopeEpoch?: unknown;
    replyToMessageId?: string | null; clientMessageId?: string | null; clientCreatedAt?: number | null;
  }): Promise<E2EOutboxResult<unknown>> {
    const userId = this.#userId();
    let id: string; let type: string; let epoch: number; let text: string;
    try { id = String(conversationId || ''); type = String(scopeType || ''); epoch = Number(scopeEpoch); text = String(body ?? ''); }
    catch (error) { return err(error); }
    if (!userId || !id || !['direct', 'group'].includes(type) || scopeEpoch == null ||
        !Number.isSafeInteger(epoch) || epoch < 0 || !text.trim() || text.length > 10000) {
      return err(new Error('Недостаточно проверенных данных для зашифрованной офлайн-очереди.'));
    }
    if (typeof this.store?.putPendingOutgoing !== 'function') return err(new Error('Зашифрованное локальное хранилище E2E недоступно.'));
    try {
      let clientMessageId: string;
      try { clientMessageId = String(requestedClientMessageId || createClientMessageId(this.crypto)); }
      catch (error) { return err(error); }
      if (!/^[A-Za-z0-9_-]{1,90}$/.test(clientMessageId)) return err(new Error('Некорректный ID E2E-сообщения.'));
      const messageId = `${userId}:${clientMessageId}`;
      const requestedTimestamp = Number(clientCreatedAt);
      const timestamp = Number.isSafeInteger(requestedTimestamp) && requestedTimestamp > 0 ? requestedTimestamp : Date.now();
      const queued = await this.store.putPendingOutgoing({
        messageId, clientMessageId, conversationId: id, body: text, senderId: userId, recipientId: '',
        direction: 'outgoing', scopeType: type as E2EScopeType, scopeEpoch: epoch,
        replyTo: replyToMessageId, timestamp
      }, { expectedUserId: userId });
      if (this.#userId() !== userId) return err(new Error('Аккаунт изменился; E2E-сообщение не добавлено в очередь нового аккаунта.'));
      return ok(queued);
    } catch (error) { return err(error); }
  }
  async flush(): Promise<E2EOutboxResult<E2EFlushSummary>> {
    if (this.disposed) return err(new Error('E2E outbox is disposed.'));
    const store = this.store;
    if (!store) return err(new Error('Зашифрованное локальное хранилище E2E недоступно.'));
    if (this.flushPromise) return this.flushPromise;
    const userId = this.#userId();
    if (!userId) return err(new Error('Требуется вход в РИМ для отправки E2E-очереди.'));
    if (!this.#online()) return ok({ sent: 0, offline: true });
    const run = async (): Promise<E2EOutboxResult<E2EFlushSummary>> => {
      if (this.#userId() !== userId) return err(new Error('Аккаунт изменился перед отправкой E2E-очереди.'));
      const pending = await store.listPendingOutgoing({ expectedUserId: userId, limit: 100 });
      let sent = 0; let failed = 0;
      for (const item of pending) {
        if (this.disposed || this.#userId() !== userId || !this.#online()) break;
        const conversationType: E2EScopeType = item.scopeType === 'direct' ? 'direct' : 'group';
        let result: E2ESendResult | null | undefined;
        try {
          result = await this.sendText?.(item.body, {
            fromOutbox: true, outboxId: item.clientMessageId, conversationId: item.conversationId,
            conversationType, conversationIsPrivate: conversationType === 'group',
            expectedUserId: userId, expectedE2E: true, expectedScopeEpoch: item.scopeEpoch,
            replyToMessageId: item.replyTo || null
          });
        } catch (error) { result = { ok: false, error }; }
        if (!result?.ok) {
          failed += 1; const error = result?.error || new Error('E2E outbox send failed.');
          this.logger?.warn?.('e2e.outbox.delivery_failed', { conversationId: item.conversationId, messageId: item.messageId, message: errorMessage(error) });
          if (isNetworkLikeError(error) || !this.#online()) break;
          try {
            await store.updateOutgoingDeliveryState(item.messageId, 'failed', {
              expectedUserId: userId, expectedCurrentState: 'pending', lastError: errorMessage(error)
            });
          } catch (stateError) {
            this.logger?.warn?.('e2e.outbox.mark_failed_failed', { messageId: item.messageId, message: errorMessage(stateError) });
          }
          continue;
        }
        if (this.#userId() !== userId) break;
        try { await store.updateOutgoingDeliveryState(item.messageId, 'sent', { expectedUserId: userId }); }
        catch (error) { this.logger?.warn?.('e2e.outbox.mark_sent_failed', { messageId: item.messageId, message: errorMessage(error) }); }
        sent += 1;
      }
      if (this.#userId() !== userId) return err(new Error('Аккаунт изменился во время отправки E2E-очереди.'));
      const remaining = await store.listPendingOutgoing({ expectedUserId: userId, limit: 100 });
      return ok({ sent, failed, remaining: remaining.length });
    };
    this.flushPromise = (async () => {
      try {
        const locks = this.windowRef?.navigator?.locks;
        return locks?.request ? await locks.request(`rim-e2e-outbox:${userId}`, { mode: 'exclusive' }, run) : await run();
      } catch (error) { return err(error); }
      finally { this.flushPromise = null; }
    })();
    return this.flushPromise;
  }
  bindRelayListener(relay: RelayPort | null | undefined): boolean {
    if (!relay?.subscribeRelayConnectionState || this.relaySource === relay) return false;
    try { this.relayUnsubscribe?.(); } catch { /* best effort */ }
    this.relayUnsubscribe = null; this.relaySource = relay;
    try {
      this.relayUnsubscribe = relay.subscribeRelayConnectionState(state => {
        if (state?.state === 'connected' && this.#online() && this.#userId()) queueMicrotask(() => { void this.flush(); });
      }) || null;
      return Boolean(this.relayUnsubscribe);
    } catch (error) {
      this.relaySource = null;
      this.logger?.warn?.('e2e.outbox.relay.subscribe.failed', { message: errorMessage(error) });
      return false;
    }
  }
  async retry(messageId: unknown): Promise<E2EOutboxResult<E2EFlushSummary>> {
    const userId = this.#userId();
    if (!userId || !messageId) return err(new Error('Требуется активный аккаунт и сообщение для повтора.'));
    if (!this.store) return err(new Error('Зашифрованное локальное хранилище E2E недоступно.'));
    if (!this.#online()) return ok({ sent: 0, offline: true });
    try {
      const restored = await this.store.updateOutgoingDeliveryState(String(messageId), 'pending', { expectedUserId: userId, expectedCurrentState: 'failed' });
      if (!restored) return err(new Error('Сообщение не найдено или уже не ожидает ручного повтора.'));
      return this.flush();
    } catch (error) { return err(error); }
  }
  bindOnlineListener(): boolean {
    if (this.onlineBound) return false;
    this.windowRef?.addEventListener?.('online', this.onlineHandler); this.onlineBound = true; return true;
  }
  bindAuthListener(auth: AuthClient | null | undefined): boolean {
    if (!auth?.onAuthStateChange || this.authSource === auth) return false;
    try { this.authSubscription?.unsubscribe?.(); } catch { /* best effort */ }
    this.authSubscription = null; this.authSource = null;
    let registration: AuthRegistration;
    try {
      registration = auth.onAuthStateChange((event, session) => {
        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user?.id &&
            String(session.user.id) === this.#userId()) queueMicrotask(() => { void this.flush(); });
      });
    } catch (error) {
      this.logger?.warn?.('e2e.outbox.auth.subscribe.failed', { message: errorMessage(error) }); return false;
    }
    this.authSource = auth; this.authSubscription = registration?.data?.subscription || null;
    if (this.#userId()) queueMicrotask(() => { void this.flush(); });
    return true;
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.onlineBound) this.windowRef?.removeEventListener?.('online', this.onlineHandler);
    this.onlineBound = false;
    try { this.authSubscription?.unsubscribe?.(); } catch { /* best effort */ }
    this.authSubscription = null; this.authSource = null;
    try { this.relayUnsubscribe?.(); } catch { /* best effort */ }
    this.relayUnsubscribe = null; this.relaySource = null;
  }
}
