import {
  createOutboxItem,
  markOutboxSending,
  markOutboxFailed,
  listRetryable,
  isNetworkLikeError,
  type OutboxItem,
  type CreateOutboxItemInput
} from '../domain/outbox.ts';

const STORAGE_PREFIX = 'rim.outbox.v2.';

type ServiceResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: Error };

type LoggerPort = {
  info?: (event: string, context?: Record<string, unknown>) => void;
  warn?: (event: string, context?: Record<string, unknown>) => void;
};

export interface OutboxSendOptions {
  readonly conversationId: string;
  readonly conversationType: string;
  readonly conversationIsPrivate: boolean | null;
  readonly replyToMessageId: string | null;
  readonly topicId: string | null;
  readonly fromOutbox: true;
  readonly outboxId: string;
  readonly skipPolicy: true;
  readonly expectedUserId: string;
}

export interface OutboxSendResult {
  readonly ok?: boolean;
  readonly error?: unknown;
  readonly value?: unknown;
}

type SendTextPort = (
  body: string,
  options: OutboxSendOptions
) => Promise<OutboxSendResult | null | undefined>;

type StoragePort = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem' | 'key'>> & { readonly length?: number };

type LockPort = {
  request<T>(
    name: string,
    options: { readonly mode: 'exclusive' },
    callback: () => Promise<T>
  ): Promise<T>;
};

type WindowPort = {
  readonly navigator?: {
    readonly onLine?: boolean;
    readonly locks?: LockPort;
  };
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
};

type AuthSession = { readonly user?: { readonly id?: string | null } | null } | null;
type AuthSubscription = { unsubscribe?: () => void };
type AuthRegistration = { readonly data?: { readonly subscription?: AuthSubscription | null } | null };
type AuthClient = {
  onAuthStateChange?: (callback: (event: string, session: AuthSession) => void) => AuthRegistration;
};

export interface EnqueueOutboxInput extends Omit<CreateOutboxItemInput, 'userId'> {
  readonly userId?: unknown;
}

export interface LocalOutboxMessage {
  readonly id: string;
  readonly conversation_id: string;
  readonly sender_id: unknown;
  readonly body: string;
  readonly created_at: string;
  readonly clientCreatedAt: number;
  readonly _rimOutboxPending: true;
  readonly _rimOutboxId: string;
  readonly _rimOutboxStatus: OutboxItem['status'];
}

function ok<T>(value: T): ServiceResult<T> {
  return Object.freeze({ ok: true, value });
}

function err(error: Error): ServiceResult<never> {
  return Object.freeze({ ok: false, error });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Local outbox for text messages when the network fails or the device is offline.
 * Flush is idempotent per item id; successful items are dropped from storage.
 */
export class MessageOutboxService {
  private readonly storage: StoragePort | null | undefined;
  private readonly sendText: SendTextPort | null;
  private readonly notify: (...args: unknown[]) => void;
  private readonly logger: LoggerPort | null;
  private readonly window: WindowPort | undefined;
  private readonly getUserId: () => unknown;
  private flushing = false;
  private authSource: AuthClient | null = null;
  private authSubscription: AuthSubscription | null = null;
  private readonly _onOnline: () => void;

  constructor({
    storage = globalThis.localStorage,
    sendText = null,
    notify = () => {},
    logger = null,
    windowRef = globalThis.window,
    getUserId = () => null
  }: {
    storage?: StoragePort | null;
    sendText?: SendTextPort | null;
    notify?: (...args: unknown[]) => void;
    logger?: LoggerPort | null;
    windowRef?: WindowPort;
    getUserId?: () => unknown;
  } = {}) {
    this.storage = storage;
    this.sendText = sendText;
    this.notify = notify;
    this.logger = logger;
    this.window = windowRef;
    this.getUserId = getUserId;
    this._onOnline = () => { void this.flush(); };
  }

  #ownerId(): string {
    const value = this.getUserId?.();
    return value == null ? '' : String(value).trim();
  }

  #storageKey(ownerId = this.#ownerId()): string | null {
    return ownerId ? `${STORAGE_PREFIX}${encodeURIComponent(ownerId)}` : null;
  }

  #itemStoragePrefix(ownerId: string): string {
    return `${this.#storageKey(ownerId)}.item.`;
  }

  #itemStorageKey(ownerId: string, itemId: string): string {
    return `${this.#itemStoragePrefix(ownerId)}${encodeURIComponent(itemId)}`;
  }

  #supportsItemStorage(): boolean {
    try {
      return typeof this.storage?.key === 'function'
        && typeof this.storage?.removeItem === 'function'
        && Number.isFinite(Number(this.storage?.length));
    } catch {
      return false;
    }
  }

  #normalizeStoredItem(value: unknown, ownerId: string): OutboxItem | null {
    if (!isRecord(value) || value.userId !== ownerId || !value.id || !value.conversationId || !value.body) return null;
    if (value.status === 'sent') return null;
    return (value.status === 'sending' ? { ...value, status: 'pending' } : value) as unknown as OutboxItem;
  }

  #readLegacy(ownerId: string): OutboxItem[] {
    const key = this.#storageKey(ownerId);
    if (!key) return [];
    try {
      const raw = this.storage?.getItem?.(key);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error('Некорректный формат очереди сообщений.');
      return parsed.map(item => this.#normalizeStoredItem(item, ownerId)).filter((item): item is OutboxItem => item !== null);
    } catch (error: unknown) {
      this.logger?.warn?.('outbox.read.failed', { ownerId, message: error instanceof Error ? error.message : String(error) });
      return [];
    }
  }

  #read(ownerId = this.#ownerId()): OutboxItem[] {
    if (!ownerId) return [];
    if (!this.#supportsItemStorage()) return this.#readLegacy(ownerId);
    const items = new Map<string, OutboxItem>();
    const legacy = this.#readLegacy(ownerId);
    let migrated = true;
    for (const item of legacy) {
      try {
        this.storage!.setItem(this.#itemStorageKey(ownerId, item.id), JSON.stringify(item));
        items.set(item.id, item);
      } catch (error: unknown) {
        migrated = false;
        this.logger?.warn?.('outbox.migrate.item.failed', { ownerId, id: item.id, message: error instanceof Error ? error.message : String(error) });
      }
    }
    const legacyKey = this.#storageKey(ownerId);
    if (migrated && legacyKey && legacy.length) {
      try { this.storage!.removeItem!(legacyKey); } catch { /* legacy copy remains recoverable */ }
    }
    const prefix = this.#itemStoragePrefix(ownerId);
    const length = Number(this.storage?.length || 0);
    for (let index = 0; index < length; index += 1) {
      let key: string | null | undefined;
      try { key = this.storage?.key?.(index); } catch (error: unknown) {
        this.logger?.warn?.('outbox.keys.read.failed', { ownerId, message: error instanceof Error ? error.message : String(error) });
        break;
      }
      if (!key?.startsWith(prefix)) continue;
      try {
        const raw = this.storage?.getItem?.(key);
        if (!raw) continue;
        const parsed: unknown = JSON.parse(raw);
        if (isRecord(parsed) && parsed.userId === ownerId && parsed.id && parsed.status === 'sent') {
          items.delete(String(parsed.id));
          continue;
        }
        const item = this.#normalizeStoredItem(parsed, ownerId);
        if (item) items.set(item.id, item);
      } catch (error: unknown) {
        this.logger?.warn?.('outbox.item.read.failed', { ownerId, key, message: error instanceof Error ? error.message : String(error) });
      }
    }
    // Array#sort is stable: for legacy entries sharing a millisecond timestamp,
    // preserve their persisted insertion order instead of reordering by random IDs.
    return [...items.values()].sort((left, right) => left.clientCreatedAt - right.clientCreatedAt);
  }

  #writeItem(item: OutboxItem, ownerId = this.#ownerId()): boolean {
    if (!ownerId || item.userId !== ownerId) return false;
    try {
      if (!this.storage?.setItem) throw new Error('Локальное хранилище недоступно.');
      if (this.#supportsItemStorage()) {
        this.storage.setItem(this.#itemStorageKey(ownerId, item.id), JSON.stringify(item));
      } else {
        const items = this.#readLegacy(ownerId).filter(candidate => candidate.id !== item.id);
        if (item.status !== 'sent') items.push(item);
        const key = this.#storageKey(ownerId);
        if (!key) return false;
        this.storage.setItem(key, JSON.stringify(items));
      }
      return true;
    } catch (error: unknown) {
      this.logger?.warn?.('outbox.persist.failed', { ownerId, id: item.id, message: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }

  #removeItem(itemId: string, ownerId = this.#ownerId()): boolean {
    if (!ownerId) return false;
    try {
      if (this.#supportsItemStorage()) {
        const legacyKey = this.#storageKey(ownerId);
        const hasLegacyCopy = Boolean(legacyKey && this.storage?.getItem?.(legacyKey));
        if (hasLegacyCopy) {
          this.storage!.setItem(this.#itemStorageKey(ownerId, itemId), JSON.stringify({
            id: itemId, userId: ownerId, status: 'sent'
          }));
        } else {
          this.storage!.removeItem!(this.#itemStorageKey(ownerId, itemId));
        }
      } else {
        const key = this.#storageKey(ownerId);
        if (!key || !this.storage?.setItem) return false;
        const items = this.#readLegacy(ownerId).filter(item => item.id !== itemId);
        this.storage.setItem(key, JSON.stringify(items));
      }
      return true;
    } catch (error: unknown) {
      this.logger?.warn?.('outbox.remove.failed', { ownerId, id: itemId, message: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }

  list(): OutboxItem[] {
    return this.#read();
  }

  listForConversation(conversationId: unknown): OutboxItem[] {
    const id = String(conversationId || '');
    return this.#read().filter(item => String(item.conversationId) === id && item.status !== 'sent');
  }

  toLocalMessages(conversationId: unknown, userId: unknown): LocalOutboxMessage[] {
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

  enqueueText({
    userId = this.#ownerId(),
    conversationId,
    conversationType = '',
    conversationIsPrivate = null,
    body,
    replyToMessageId = null,
    topicId = null,
    clientMessageId = null,
    clientCreatedAt
  }: EnqueueOutboxInput): ServiceResult<OutboxItem> {
    if (!userId || String(userId) !== this.#ownerId()) return err(new Error('Очередь доступна только текущему аккаунту.'));
    const ownerId = String(userId);
    const latestQueuedAt = this.#read(ownerId).reduce(
      (latest, item) => Math.max(latest, Number(item.clientCreatedAt) || 0),
      0
    );
    // Multiple sends can occur in one millisecond. Use a monotonic per-account
    // timestamp so the persisted FIFO order never depends on a random message ID.
    const orderedClientCreatedAt = Math.max(Number(clientCreatedAt) || Date.now(), latestQueuedAt + 1);
    const created = createOutboxItem({
      userId,
      conversationId,
      conversationType,
      conversationIsPrivate,
      body,
      replyToMessageId,
      topicId,
      clientMessageId,
      clientCreatedAt: orderedClientCreatedAt
    });
    if (!created.ok) return err(new Error(created.error));
    if (!this.#writeItem(created.value, ownerId)) return err(new Error('Не удалось сохранить сообщение на устройстве. Освободите место и повторите отправку.'));
    this.logger?.info?.('outbox.enqueued', { id: created.value.id, conversationId });
    return ok(created.value);
  }

  async flush(): Promise<ServiceResult<{ readonly skipped?: boolean; readonly offline?: boolean; readonly sent?: number; readonly remaining?: number }>> {
    if (this.flushing) return ok({ skipped: true });
    if (!this.sendText) return err(new Error('sendText не привязан к outbox.'));
    const ownerId = this.#ownerId();
    if (!ownerId) return err(new Error('Для отправки очереди необходимо войти в аккаунт.'));
    if (this.window?.navigator && this.window.navigator.onLine === false) return ok({ offline: true });

    this.flushing = true;
    try {
      const locks = this.window?.navigator?.locks;
      if (typeof locks?.request === 'function') {
        return await locks.request(
          `rim-message-outbox:${encodeURIComponent(ownerId)}`,
          { mode: 'exclusive' },
          () => this.#flushOwner(ownerId)
        );
      }
      return await this.#flushOwner(ownerId);
    } catch (error: unknown) {
      this.logger?.warn?.('outbox.flush.lock.failed', { ownerId, message: error instanceof Error ? error.message : String(error) });
      return err(new Error('Не удалось безопасно синхронизировать очередь между вкладками. Повторите попытку.'));
    } finally {
      this.flushing = false;
    }
  }

  async #flushOwner(ownerId: string): Promise<ServiceResult<{ readonly sent: number; readonly remaining: number }>> {
    // Re-read after every await: enqueueText may append while sendText is in flight.
    const retryableIds = listRetryable(this.#read(ownerId)).map(item => item.id);
    let sent = 0;
    for (const id of retryableIds) {
      if (this.#ownerId() !== ownerId) break;
      const current = this.#read(ownerId).find(item => item.id === id);
      if (!current || !listRetryable([current]).length) continue;
      const sending = markOutboxSending(current);
      if (!sending.ok) continue;
      if (!this.#writeItem(sending.value, ownerId)) return err(new Error('Не удалось обновить локальную очередь. Отправка остановлена.'));
      try {
        const result = await this.sendText!(current.body, {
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
        if (result && result.ok === false) throw result.error || new Error('Не удалось отправить из outbox.');
        if (!this.#removeItem(id, ownerId)) return err(new Error('Сообщение отправлено, но локальную очередь не удалось обновить.'));
        sent += 1;
        this.logger?.info?.('outbox.sent', { id });
      } catch (error: unknown) {
        const latest = this.#read(ownerId).find(candidate => candidate.id === id);
        if (latest) {
          const failed = markOutboxFailed(latest, error instanceof Error ? error.message : error);
          if (failed.ok) this.#writeItem(failed.value, ownerId);
        }
        this.logger?.warn?.('outbox.item.failed', { id, message: error instanceof Error ? error.message : String(error) });
        if (isNetworkLikeError(error)) break;
      }
    }
    return ok({ sent, remaining: listRetryable(this.#read(ownerId)).length });
  }

  bindOnlineListener(): void {
    try { this.window?.addEventListener?.('online', this._onOnline); } catch { /* ignore */ }
  }

  bindAuthListener(auth: AuthClient | null | undefined): boolean {
    if (!auth?.onAuthStateChange || this.authSource === auth) return false;
    try { this.authSubscription?.unsubscribe?.(); } catch (error: unknown) {
      this.logger?.warn?.('outbox.auth.unsubscribe.failed', { message: error instanceof Error ? error.message : String(error) });
    }
    this.authSubscription = null;
    this.authSource = null;

    let registration: AuthRegistration;
    try {
      registration = auth.onAuthStateChange((event, session) => {
        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user?.id) {
          queueMicrotask(() => { void this.flush(); });
        }
      });
    } catch (error: unknown) {
      this.logger?.warn?.('outbox.auth.subscribe.failed', { message: error instanceof Error ? error.message : String(error) });
      return false;
    }

    this.authSource = auth;
    this.authSubscription = registration?.data?.subscription || null;
    if (this.#ownerId()) queueMicrotask(() => { void this.flush(); });
    return true;
  }

  dispose(): void {
    try { this.authSubscription?.unsubscribe?.(); } catch { /* best effort */ }
    this.authSubscription = null;
    this.authSource = null;
    try { this.window?.removeEventListener?.('online', this._onOnline); } catch { /* ignore */ }
  }
}

export { isNetworkLikeError };
