import {
  createOutboxItem,
  markOutboxSending,
  markOutboxSent,
  markOutboxFailed,
  listRetryable,
  isNetworkLikeError,
  OUTBOX_STATUSES,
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

type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;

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
type AuthRegistration = { readonly data?: { readonly subscription?: { unsubscribe?: () => void } | null } | null };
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

/** Normalize persisted JSON instead of trusting localStorage's runtime shape. */
function normalizeStoredItem(value: unknown, ownerId: string): OutboxItem | null {
  if (!isRecord(value)) return null;
  if (value.userId !== ownerId || typeof value.id !== 'string' || typeof value.conversationId !== 'string' || typeof value.body !== 'string') return null;
  if (!value.id || !value.conversationId || !value.body) return null;
  if (!OUTBOX_STATUSES.includes(value.status as OutboxItem['status'])) return null;

  const status: OutboxItem['status'] = value.status === 'sending' ? 'pending' : value.status as OutboxItem['status'];
  return {
    id: value.id as OutboxItem['id'],
    userId: ownerId,
    conversationId: value.conversationId,
    conversationType: String(value.conversationType || ''),
    conversationIsPrivate: typeof value.conversationIsPrivate === 'boolean' ? value.conversationIsPrivate : null,
    body: value.body,
    replyToMessageId: value.replyToMessageId ? String(value.replyToMessageId) : null,
    topicId: value.topicId ? String(value.topicId) : null,
    clientCreatedAt: Number(value.clientCreatedAt) || Date.now(),
    status,
    attempts: Number(value.attempts) || 0,
    lastError: value.lastError == null ? null : String(value.lastError),
    ...(Number.isFinite(Number(value.sentAt)) ? { sentAt: Number(value.sentAt) } : {}),
    ...(Number.isFinite(Number(value.nextAttemptAt)) ? { nextAttemptAt: Number(value.nextAttemptAt) } : {})
  };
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
  private authSubscription: AuthRegistration['data'] extends infer _T ? { unsubscribe?: () => void } | null : never = null;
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

  #read(ownerId = this.#ownerId()): OutboxItem[] {
    const key = this.#storageKey(ownerId);
    if (!key) return [];
    try {
      const raw = this.storage?.getItem?.(key);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error('Некорректный формат очереди сообщений.');
      return parsed
        .map(item => normalizeStoredItem(item, ownerId))
        .filter((item): item is OutboxItem => item !== null);
    } catch (error: unknown) {
      this.logger?.warn?.('outbox.read.failed', { ownerId, message: error instanceof Error ? error.message : String(error) });
      return [];
    }
  }

  #write(items: readonly OutboxItem[], ownerId = this.#ownerId()): boolean {
    const key = this.#storageKey(ownerId);
    if (!key) return false;
    try {
      const live = items.filter(item => item.userId === ownerId && item.status !== 'sent');
      if (!this.storage?.setItem) throw new Error('Локальное хранилище недоступно.');
      this.storage.setItem(key, JSON.stringify(live));
      return true;
    } catch (error: unknown) {
      this.logger?.warn?.('outbox.persist.failed', { ownerId, message: error instanceof Error ? error.message : String(error) });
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
    clientMessageId = null
  }: EnqueueOutboxInput): ServiceResult<OutboxItem> {
    if (!userId || String(userId) !== this.#ownerId()) return err(new Error('Очередь доступна только текущему аккаунту.'));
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
    if (!this.#write(items, String(userId))) return err(new Error('Не удалось сохранить сообщение на устройстве. Освободите место и повторите отправку.'));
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
    let items = this.#read(ownerId);
    const retryable = listRetryable(items);
    let sent = 0;
    for (const item of retryable) {
      if (this.#ownerId() !== ownerId) break;
      const sending = markOutboxSending(item);
      if (!sending.ok) continue;
      items = items.map(candidate => candidate.id === item.id ? sending.value : candidate);
      if (!this.#write(items, ownerId)) return err(new Error('Не удалось обновить локальную очередь. Отправка остановлена.'));
      try {
        const result = await this.sendText!(item.body, {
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
        if (result && result.ok === false) throw result.error || new Error('Не удалось отправить из outbox.');
        markOutboxSent(sending.value);
        items = items.filter(candidate => candidate.id !== item.id);
        if (!this.#write(items, ownerId)) return err(new Error('Сообщение отправлено, но локальную очередь не удалось обновить.'));
        sent += 1;
        this.logger?.info?.('outbox.sent', { id: item.id });
      } catch (error: unknown) {
        const failed = markOutboxFailed(sending.value, error instanceof Error ? error.message : error);
        if (!failed.ok) continue;
        items = items.map(candidate => candidate.id === item.id ? failed.value : candidate);
        this.#write(items, ownerId);
        this.logger?.warn?.('outbox.item.failed', { id: item.id, message: error instanceof Error ? error.message : String(error) });
        if (!isNetworkLikeError(error)) continue;
        break;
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
