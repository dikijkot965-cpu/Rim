/**
 * Typed application boundary for message mutations.
 *
 * The service still integrates with legacy browser, Supabase and Signal adapters.
 * Those adapters are isolated behind explicit ports; their wire payloads remain
 * runtime-validated by the existing fail-closed E2E and repository checks.
 */
import { Err, Ok, type Result } from '../core/result.js';
import { encryptE2EMedia } from '../security/e2e/media-crypto.js';
import {
  MESSAGE_BODY_MAX_LENGTH,
  MESSAGE_IMAGE_MAX_BYTES,
  MESSAGE_IMAGE_EXTENSIONS,
  normalizeMessageBody,
  validateImageAttachment,
  createClientMessageId,
  normalizeClientMessageId
} from '../domain/message.ts';
import { evaluateSendAllowed, recordSendTimestamp } from '../domain/send-policy.ts';
import { prepareChatImage } from './avatar-image-processor.js';

export type MessageCommandUser = Readonly<{ id: string | number; [key: string]: unknown }>;
export type MessageCommandConversation = Readonly<{
  id: string | number;
  type: 'direct' | 'group' | string;
  is_private?: boolean;
  [key: string]: unknown;
}>;
export interface MessageCommandMessage {
  readonly id: unknown;
  readonly conversation_id: unknown;
  readonly sender_id?: unknown;
  readonly _rimLocalOnly?: boolean;
  readonly _rimE2E?: boolean;
  readonly [key: string]: any;
}
export interface MessageCommandContext {
  readonly user: MessageCommandUser;
  readonly conversation: MessageCommandConversation;
}

/** Explicitly typed result contract for persistence operations. */
export type MessageCommandResult<T> = Result<T, Error>;
/** Runtime adapter boundary for legacy Supabase/Signal values not yet migrated. */
export type MessageCommandRuntimeValue = any;
export interface MessageCommandRepositoryPort {
  insert(payload: Record<string, unknown>): Promise<MessageCommandResult<MessageCommandMessage>>;
  getByClientMessageId?(clientMessageId: string, senderId: string, conversationId: string): Promise<MessageCommandResult<MessageCommandMessage | null>>;
  update(messageId: unknown, userId: unknown, body: string, conversationId: unknown): Promise<MessageCommandResult<unknown>>;
  remove(messageId: unknown, userId: unknown, conversationId: unknown): Promise<MessageCommandResult<unknown>>;
  react(payload: Record<string, unknown>): Promise<MessageCommandResult<unknown>>;
}
export interface MessageCommandStoragePort {
  from(bucket: string): {
    upload(path: string, file: Blob, options: { readonly contentType: string; readonly upsert: boolean }): Promise<{ readonly error: Error | null }>;
    remove(paths: readonly string[]): Promise<{ readonly error: Error | null }>;
  };
}
export interface MessageCommandSendOptions {
  readonly clientMessageId?: string;
  readonly conversationId?: string;
  readonly conversationIsPrivate?: boolean;
  readonly conversationType?: 'direct' | 'group' | string;
  readonly expectedE2E?: boolean;
  readonly expectedScopeEpoch?: number;
  readonly expectedUserId?: string;
  readonly fromOutbox?: boolean;
  readonly optimisticId?: string;
  readonly outboxId?: string;
  readonly replyToMessageId?: string | null;
  readonly topicId?: string | null;
  readonly [key: string]: any;
}
export interface MessageCommandServiceOptions {
  readonly repository: MessageCommandRepositoryPort;
  readonly storage?: MessageCommandStoragePort | null;
  readonly getUser: () => MessageCommandUser | null;
  readonly getConversation: () => MessageCommandConversation | null;
  readonly getReplyTarget?: () => MessageCommandMessage | null;
  readonly getTopicId?: () => string | null;
  readonly getMessages?: () => readonly MessageCommandMessage[];
  readonly setMessages?: MessageCommandRuntimeValue;
  readonly canSend?: (context: MessageCommandContext) => boolean | Error | Promise<boolean | Error>;
  readonly e2eScopeRepository?: MessageCommandRuntimeValue;
  readonly e2eRuntime?: MessageCommandRuntimeValue;
  readonly e2eEncryptedMediaStorageEnabled?: boolean;
  readonly prepareImage?: (file: Blob) => Promise<Blob>;
  readonly notify?: (...args: unknown[]) => void;
  readonly reload?: () => Promise<void>;
  readonly refreshReactions?: ((conversationId: MessageCommandRuntimeValue) => Promise<void>) | null;
  readonly applyLocal?: ((message: MessageCommandRuntimeValue, conversationId: MessageCommandRuntimeValue) => Promise<void>) | null;
  readonly clearReply?: () => void;
  readonly onSent?: ((message: MessageCommandRuntimeValue, conversationId: MessageCommandRuntimeValue) => Promise<void>) | null;
  readonly notifyPush?: ((message: MessageCommandRuntimeValue) => Promise<void> | void) | null;
}
const MAX_BODY_LENGTH = MESSAGE_BODY_MAX_LENGTH;
const MAX_IMAGE_BYTES = MESSAGE_IMAGE_MAX_BYTES;
const IMAGE_EXTENSIONS = MESSAGE_IMAGE_EXTENSIONS;
export class MessageCommandService {
  [key: string]: any;
  private readonly repository: MessageCommandRepositoryPort;
  private readonly storage: MessageCommandStoragePort | null | undefined;
  private readonly getUser: () => MessageCommandUser | null;
  private readonly getConversation: () => MessageCommandConversation | null;
  private readonly getReplyTarget: () => MessageCommandMessage | null;
  private readonly getTopicId: () => string | null;
  private readonly getMessages: () => readonly MessageCommandMessage[];
  private readonly canSend: (context: MessageCommandContext) => boolean | Error | Promise<boolean | Error>;
  private readonly prepareImage: (file: Blob) => Promise<Blob>;
  private readonly preparedImageFiles = new WeakMap<Blob, Promise<Blob>>();
  private readonly pendingImageUploads = new WeakMap<Blob, { clientMessageId: string; userId: string; conversationId: string; path: string; uploaded: boolean; uploadAttempted: boolean }>();
  constructor({ repository, storage, getUser, getConversation, getReplyTarget = () => null, getTopicId = () => null, getMessages = () => [], setMessages = null, canSend = async () => true, e2eScopeRepository = null, e2eRuntime = null, e2eEncryptedMediaStorageEnabled = false, prepareImage = prepareChatImage, notify = () => {}, reload = async () => {}, refreshReactions = null, applyLocal = null, clearReply = () => {}, onSent = null, notifyPush = null }: MessageCommandServiceOptions) {
    this.repository = repository;
    this.storage = storage;
    this.getUser = getUser;
    this.getConversation = getConversation;
    this.getReplyTarget = getReplyTarget;
    this.getTopicId = getTopicId;
    this.getMessages = getMessages;
    this.setMessages = setMessages;
    this.canSend = canSend;
    this.prepareImage = prepareImage;
    this.e2eScopeRepository = e2eScopeRepository;
    this.e2eRuntime = e2eRuntime;
    this.e2eMessageStore = e2eRuntime?.messageStore || null;
    this.lastKnownE2EScopes = new Map();
    this.e2eEncryptedMediaStorageEnabled = e2eEncryptedMediaStorageEnabled === true;
    this.notify = notify;
    this.reload = reload;
    this.refreshReactions = refreshReactions;
    this.applyLocal = applyLocal;
    this.clearReply = clearReply;
    this.onSent = onSent;
    this.notifyPush = notifyPush;
    this.inFlight = new Set();
    /** @type {Map<string, number[]>} */
    this.sendTimestampsByConversation = new Map();
  }

  async exclusive(key: string, operation: () => Promise<any>) {
    if (this.inFlight.has(key)) return Err(new Error('Операция уже выполняется.'));
    this.inFlight.add(key);
    try { return await operation(); }
    catch (error: any) { return Err(error); }
    finally { this.inFlight.delete(key); }
  }

  context(): Result<MessageCommandContext> {
    const user = this.getUser();
    const conversation = this.getConversation();
    if (!user?.id) return Err(new Error('Необходимо войти в аккаунт.'));
    if (!conversation?.id) return Err(new Error('Сначала выбери переписку.'));
    return Ok({ user, conversation });
  }

  clearReplyIfUnchanged(conversationId: any, replyId: any): void {
    if (replyId && String(this.getConversation()?.id) === String(conversationId) && String(this.getReplyTarget()?.id) === String(replyId)) this.clearReply();
  }

  async refreshIfCurrent(conversationId: any, sentMessage: any = null): Promise<void> {
    if (String(this.getConversation()?.id) !== String(conversationId)) return;
    try {
      if (sentMessage && typeof this.applyLocal === 'function') {
        await this.applyLocal(sentMessage, conversationId);
        try { await this.onSent?.(sentMessage, conversationId); } catch { /* ignore */ }
        return;
      }
      await this.reload();
    } catch (error: any) {
      this.notify(`Сообщение сохранено, но обновить переписку не удалось: ${error?.message || error}`);
    }
  }

  messageInCurrentConversation(messageId: unknown, conversationId: unknown): boolean {
    return (this.getMessages() || []).some((row: MessageCommandMessage) => String(row.id) === String(messageId) && String(row.conversation_id) === String(conversationId));
  }

  isLocalE2EMessage(messageId: unknown): boolean {
    return (this.getMessages() || []).some((row: MessageCommandMessage) => String(row.id) === String(messageId) && (row._rimLocalOnly === true || row._rimE2E === true));
  }

  e2eScopeInput(conversation: any): any {
    if (!conversation?.id) return null;
    if (conversation.type === 'direct') return { type: 'direct', id: conversation.id };
    if (conversation.type === 'group') {
      if (typeof conversation.is_private !== 'boolean') {
        throw new Error('Не удалось подтвердить приватность групповой переписки; отправка открытого текста остановлена.');
      }
      return { type: 'group', id: conversation.id, is_private: conversation.is_private };
    }
    return null;
  }

  async inspectE2EScope(conversation: any, user: any): Promise<any> {
    if (typeof this.e2eScopeRepository?.getScope !== 'function') {
      return Err(new Error('Защищённая проверка режима переписки недоступна; открытый текст не отправлен.'));
    }
    let input;
    try { input = this.e2eScopeInput(conversation); }
    catch (error: any) { return Err(error); }
    if (!input) return Err(new Error('Не удалось подтвердить тип переписки; открытый текст не отправлен.'));
    try {
      const result = await this.e2eScopeRepository.getScope(input, user?.id);
      if (!result?.ok) return Err(result?.error || new Error('Не удалось проверить режим E2E.'));
      if (typeof result.value?.enabled !== 'boolean') {
        return Err(new Error('Не удалось подтвердить режим E2E; открытый текст не отправлен.'));
      }
      this.lastKnownE2EScopes.set(String(conversation.id), { userId: String(user?.id || ''), value: result.value });
      if (result.value.enabled === true && typeof this.e2eMessageStore?.putScopeMetadata === 'function') {
        const scopeType = conversation.type === 'direct' ? 'direct' : (conversation.type === 'group' && conversation.is_private === true ? 'group' : null);
        const scopeEpoch = Number(result.value.scope?.e2e_epoch ?? 0);
        if (scopeType && Number.isSafeInteger(scopeEpoch) && scopeEpoch >= 0) {
          try { await this.e2eMessageStore.putScopeMetadata({ conversationId: String(conversation.id), scopeType, scopeEpoch }, { expectedUserId: String(user?.id || '') }); }
          catch (error: any) { this.logger?.warn?.('e2e.scope_metadata.persist_failed', { conversationId: String(conversation.id), message: error?.message || String(error) }); }
        }
      }
      if (result.value.pendingActivation === true && result.value.enabled !== true) {
        return Err(new Error('Состояние ожидания E2E противоречиво; открытый текст не отправлен.'));
      }
      return result;
    } catch (error: any) {
      return Err(error instanceof Error ? error : new Error(String(error || 'Не удалось проверить режим E2E.')));
    }
  }

  async canQueueE2EOutbox(conversation: any = this.getConversation?.(), user: any = this.getUser?.()): Promise<any> {
    if (!conversation?.id || !user?.id) return Err(new Error('Нельзя сохранить E2E-сообщение без текущего аккаунта и переписки.'));
    const scopeType = conversation.type === 'direct'
      ? 'direct'
      : (conversation.type === 'group' && conversation.is_private === true ? 'group' : null);
    if (!scopeType) return Err(new Error('Зашифрованная офлайн-очередь доступна только для секретных личных чатов и приватных E2E-групп.'));
    if (typeof this.e2eMessageStore?.putPendingOutgoing !== 'function') {
      return Err(new Error('Зашифрованное локальное хранилище E2E недоступно.'));
    }
    const cached = this.lastKnownE2EScopes.get(String(conversation.id));
    if (cached?.userId === String(user.id) && cached.value?.enabled === true) {
      const scopeEpoch = Number(cached.value.scope?.e2e_epoch ?? 0);
      if (Number.isSafeInteger(scopeEpoch) && scopeEpoch >= 0) return Ok({ scopeType, scopeEpoch });
    }
    try {
      const metadata = await this.e2eMessageStore.getScopeMetadata?.(String(conversation.id), { expectedUserId: String(user.id) });
      if (metadata?.scopeType === scopeType && Number.isSafeInteger(Number(metadata.scopeEpoch)) && Number(metadata.scopeEpoch) >= 0) {
        return Ok({ scopeType, scopeEpoch: Number(metadata.scopeEpoch) });
      }
      const rows = await this.e2eMessageStore.getConversation(String(conversation.id), { limit: 500, expectedUserId: String(user.id) });
      const previous = [...(rows || [])].reverse().find(row =>
        row.scopeType === scopeType && row.scopeEpoch != null && Number.isSafeInteger(Number(row.scopeEpoch))
      );
      if (previous) return Ok({ scopeType, scopeEpoch: Number(previous.scopeEpoch) });
    } catch { /* an unavailable local cache is handled by the fail-closed result below */ }
    const refreshed = await this.inspectE2EScope(conversation, user);
    if (refreshed.ok && refreshed.value?.enabled === true) {
      const scopeEpoch = Number(refreshed.value.scope?.e2e_epoch ?? 0);
      if (Number.isSafeInteger(scopeEpoch) && scopeEpoch >= 0) return Ok({ scopeType, scopeEpoch });
    }
    return Err(new Error('Для офлайн-очереди требуется ранее подтверждённая E2E-переписка. Открытый текст не сохранён.'));
  }

  async canQueuePlaintextOutbox(conversation: any = this.getConversation?.(), user: any = this.getUser?.()): Promise<any> {
    if (!conversation?.id || !user?.id) return Err(new Error('Нельзя сохранить сообщение в очереди без текущего аккаунта и переписки.'));
    if (!['direct', 'group'].includes(conversation.type)) return Err(new Error('Не удалось подтвердить тип переписки; открытый текст не сохранён в очереди.'));
    // Outbox v2 stores plaintext in localStorage. It must never be used for a
    // scope that requires E2E, nor when scope lookup/privacy cannot be verified.
    if (!this.e2eScopeRepository) return Err(new Error('Защищённая проверка режима переписки недоступна; открытый текст не сохранён в очереди.'));
    const scope = await this.inspectE2EScope(conversation, user);
    if (!scope.ok) return Err(scope.error);
    if (scope.value?.enabled) return Err(new Error('Эта переписка требует E2E. Открытый текст не сохранён в офлайн-очереди.'));
    return Ok(true);
  }

  async assertLegacyPayloadAllowed(conversation: any, user: any): Promise<any> {
    if (!['direct', 'group'].includes(conversation?.type)) return Err(new Error('Не удалось подтвердить тип переписки; вложение не отправлено.'));
    const scopeResult = await this.inspectE2EScope(conversation, user);
    if (!scopeResult.ok) return Err(scopeResult.error);
    if (scopeResult.value?.enabled) return Err(new Error(scopeResult.value.readiness?.reason || 'Эта переписка требует E2E. Вложение не отправлено открытым способом.'));
    return Ok(true);
  }

  assertSendPolicy(conversationId: unknown): Result<true> {
    const key = String(conversationId || '');
    const recent = this.sendTimestampsByConversation.get(key) || [];
    const decision = evaluateSendAllowed(recent, Date.now());
    if (!decision.ok) return Err(new Error(decision.error));
    return Ok(true);
  }

  noteSuccessfulSend(conversationId: unknown): void {
    const key = String(conversationId || '');
    const recent = this.sendTimestampsByConversation.get(key) || [];
    this.sendTimestampsByConversation.set(key, recordSendTimestamp(recent, Date.now()));
  }

  async prepareSend(): Promise<Result<MessageCommandContext>> {
    const context = this.context();
    if (!context.ok) return context;
    const allowed = await this.canSend(context.value);
    if (allowed !== true) return Err(allowed instanceof Error ? allowed : new Error('Отправка сообщений в эту переписку сейчас недоступна.'));
    return context;
  }

  async sendTextToConversation(rawBody: unknown, targetConversation: MessageCommandConversation, {
    expectedUserId = null,
    clientMessageId = null,
    replyToMessageId = null,
    topicId = null,
    optimisticId = null
  }: {
    expectedUserId?: string | null;
    clientMessageId?: string | null;
    replyToMessageId?: string | null;
    topicId?: string | null;
    optimisticId?: string | null;
  } = {}): Promise<any> {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    if (!targetConversation?.id || !['direct', 'group'].includes(targetConversation.type)) {
      return Err(new Error('Можно отправлять сообщения только в личные чаты и группы.'));
    }
    if (expectedUserId && String(user.id) !== String(expectedUserId)) {
      return Err(new Error('Аккаунт изменился. Отправка остановлена.'));
    }
    if (targetConversation.type === 'group' && typeof targetConversation.is_private !== 'boolean') {
      return Err(new Error('Не удалось подтвердить тип приватности целевой группы; сообщение не отправлено.'));
    }
    const policy = this.assertSendPolicy(targetConversation.id);
    if (!policy.ok) return policy;
    let stableClientMessageId: string;
    try { stableClientMessageId = normalizeClientMessageId(clientMessageId || createClientMessageId(), 90); }
    catch (error: any) { return Err(error instanceof Error ? error : new Error(String(error))); }
    const result = await this.sendText(rawBody, {
      fromOutbox: true,
      conversationId: String(targetConversation.id),
      conversationType: targetConversation.type,
      ...(targetConversation.type === 'group' ? { conversationIsPrivate: targetConversation.is_private } : {}),
      outboxId: stableClientMessageId,
      clientMessageId: stableClientMessageId,
      expectedUserId: String(user.id),
      replyToMessageId: replyToMessageId || undefined,
      topicId: topicId || undefined,
      optimisticId: optimisticId || undefined
    });
    if (result?.ok) this.noteSuccessfulSend(targetConversation.id);
    return result;
  }

  async sendText(rawBody: unknown, options: MessageCommandSendOptions = {}): Promise<any> {
    const normalized = normalizeMessageBody(rawBody);
    if (!normalized.ok) return Err(new Error(normalized.error));
    const body = normalized.body;
    if (Array.from(body).length > MAX_BODY_LENGTH) return Err(new Error(`Сообщение не должно превышать ${MAX_BODY_LENGTH} символов.`));
    let clientMessageId;
    try { clientMessageId = normalizeClientMessageId(options.clientMessageId || options.outboxId || createClientMessageId(), 90); }
    catch (error: any) { return Err(error instanceof Error ? error : new Error(String(error))); }
    const fromOutbox = Boolean(options.fromOutbox);
    const reply = fromOutbox
      ? (options.replyToMessageId ? { id: options.replyToMessageId } : null)
      : this.getReplyTarget();
    const topicId = fromOutbox ? (options.topicId || null) : this.getTopicId();
    const activeConversationId = String(options.conversationId || this.getConversation?.()?.id || 'unknown');
    const exclusiveKey = fromOutbox ? `send-outbox:${options.outboxId || body.slice(0, 24)}` : `send:${activeConversationId}`;
    return this.exclusive(exclusiveKey, async () => {
      let user;
      let conversationId;
      let currentConversation;
      if (fromOutbox && options.conversationId) {
        user = this.getUser?.();
        if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
        if (options.expectedUserId && String(user.id) !== String(options.expectedUserId)) return Err(new Error('Аккаунт изменился. Очередь другого пользователя не будет отправлена.'));
        conversationId = String(options.conversationId);
        currentConversation = {
          id: conversationId,
          type: options.conversationType || 'unknown',
          ...(typeof options.conversationIsPrivate === 'boolean' ? { is_private: options.conversationIsPrivate } : {})
        };
      } else {
        const context = this.context();
        if (!context.ok) return context;
        user = context.value.user;
        currentConversation = context.value.conversation;
        conversationId = currentConversation.id;
        const policy = this.assertSendPolicy(conversationId);
        if (!policy.ok) return policy;
      }

      // Every direct/group send must verify the server-side scope before selecting plaintext.
      // Permission/block checks and the mandatory E2E scope check are independent
      // reads. Run them concurrently so a normal send pays one network round trip,
      // not two, without weakening the fail-closed encryption boundary.
      if (!['direct', 'group'].includes(currentConversation?.type)) {
        return Err(new Error('Не удалось подтвердить тип переписки; открытый текст не отправлен.'));
      }
      const [allowed, scopeResult] = await Promise.all([
        Promise.resolve().then(() => this.canSend({ user, conversation: currentConversation })),
        this.inspectE2EScope(currentConversation, user)
      ]);
      if (allowed !== true) {
        return Err(allowed instanceof Error ? allowed : new Error('Отправка сообщений в эту переписку сейчас недоступна.'));
      }
      if (options.expectedUserId && String(this.getUser?.()?.id) !== String(options.expectedUserId)) {
        return Err(new Error('Аккаунт изменился во время проверки. Повторная отправка остановлена.'));
      }
      if (!scopeResult.ok) return Err(scopeResult.error || new Error('Не удалось проверить режим E2E этой переписки.'));
      if (options.expectedE2E === true && scopeResult.value?.enabled !== true) {
        return Err(new Error('Эта очередь создана для E2E. Отправка открытым текстом запрещена.'));
      }
      if (scopeResult.value?.enabled) {
          let protectedScope = scopeResult.value;
          let readiness = protectedScope.readiness;
          // A registered compatible device can receive a Signal prekey message
          // while offline. Do not require a live challenge/ACK before delivery:
          // that would make the first message impossible unless both people are
          // online simultaneously. Identity verification remains a separate,
          // explicit action in chat information.
          if (!readiness?.transportReady && Array.isArray(readiness?.missingUserIds)
            && readiness.missingUserIds.length === 0 && typeof this.e2eRuntime?.startIncoming === 'function') {
            try {
              await this.e2eRuntime.startIncoming();
              if (typeof this.e2eRuntime.isTransportReady === 'function' && !this.e2eRuntime.isTransportReady()) {
                throw new Error('Производственный Signal Relay пока не подключён.');
              }
              const refreshed = await this.inspectE2EScope(currentConversation, user);
              if (!refreshed.ok) return Err(refreshed.error);
              protectedScope = refreshed.value;
              readiness = protectedScope.readiness;
            } catch (error: any) {
              return Err(new Error(`Не удалось подготовить защищённую доставку Signal: ${error?.message || error}. Открытый текст не отправлен.`));
            }
          }
          const currentScopeEpoch = Number(protectedScope.scope?.e2e_epoch ?? 0);
          if (options.expectedScopeEpoch != null && currentScopeEpoch !== Number(options.expectedScopeEpoch)) {
            return Err(new Error('Версия E2E-переписки изменилась после постановки сообщения в очередь. Открой переписку и отправь сообщение заново.'));
          }
          if (!readiness?.ready) {
            return Err(new Error(readiness?.reason || 'Эта переписка требует E2E, но нет активных устройств участников или подключения Signal Relay. Открытый текст не отправлен.'));
          }
          if (typeof this.e2eRuntime?.isTransportReady === 'function' && !this.e2eRuntime.isTransportReady()) {
            return Err(new Error('Signal Relay отключён. Зашифрованное сообщение не отправлено, открытый текст не использовался.'));
          }
          const isDirect = currentConversation.type === 'direct';
          if (isDirect && (!protectedScope.peerUserId || !this.e2eRuntime?.sendDirect)) {
            return Err(new Error('Для этой E2E-переписки не готов защищённый маршрут доставки. Открытый текст не отправлен.'));
          }
          if (!isDirect && (currentConversation.type !== 'group' || !this.e2eRuntime?.sendGroup || !Array.isArray(protectedScope.memberUserIds))) {
            return Err(new Error('Для этой E2E-группы не готов защищённый маршрут доставки. Открытый текст не отправлен.'));
          }
          if (fromOutbox && options.expectedUserId && String(this.getUser?.()?.id) !== String(options.expectedUserId)) {
            return Err(new Error('Аккаунт изменился во время проверки E2E. Отправка из очереди остановлена.'));
          }
          if (String(this.getUser?.()?.id || '') !== String(user.id)) {
            return Err(new Error('Аккаунт изменился во время подготовки E2E-отправки. Сообщение не отправлено.'));
          }
          const encryptedOptions = {
            conversationId,
            scopeType: isDirect ? 'direct' : 'group',
            scopeEpoch: Number(protectedScope.scope?.e2e_epoch ?? 0),
            replyTo: reply?.id || null,
            clientMessageId
          };
          const encryptedResult = isDirect
            ? await this.e2eRuntime.sendDirect(protectedScope.peerUserId, body, encryptedOptions)
            : await this.e2eRuntime.sendGroup(protectedScope.memberUserIds, body, encryptedOptions);
          const messageId = String(encryptedResult?.messageId || encryptedResult?.id || '');
          if (!messageId) return Err(new Error('SDK не вернул идентификатор защищённого сообщения.'));
          const failedRecipientCount = Math.max(0, Number(encryptedResult?.failedRecipientCount ?? encryptedResult?.failedRecipients?.length ?? 0) || 0);
          const acceptedRecipientCount = Math.max(0, Number(encryptedResult?.acceptedRecipientCount ?? (isDirect ? 1 : 0)) || 0);
          if (!isDirect && failedRecipientCount > 0) {
            this.notify(`E2E-сообщение доставлено не всем участникам: успешно — ${acceptedRecipientCount}, с ошибкой — ${failedRecipientCount}. Не отправляй его повторно: часть участников уже могла получить сообщение.`);
          }
          if (String(this.getUser?.()?.id || '') !== String(user.id)) {
            this.notify('E2E-сообщение было принято транспортом, но аккаунт сменился до сохранения локальной копии. Оно не добавлено в историю нового аккаунта; не отправляй его повторно.');
            return Ok({ id: messageId, conversation_id: conversationId, _rimE2E: true, _rimLocalOnly: true, _rimAcceptedBeforeAccountSwitch: true });
          }
          let local = encryptedResult.localMessage || null;
          try {
            const localRows = await this.e2eRuntime.getLocalConversation(conversationId, { limit: 500 });
            local = (localRows || []).find((row: any) => String(row.messageId) === messageId) || local;
          } catch { /* relay acceptance must not be reported as an unsent message */ }
          if (!local) return Err(new Error('SDK подтвердил отправку, но не вернул локальную копию. Не повторяй отправку автоматически; проверь состояние переписки.'));
          if (encryptedResult.localPersisted === false) this.notify('Сообщение принято E2E-доставкой, но локальная история не сохранилась на этом устройстве. Не отправляй его повторно.');
          const sentMessage = {
            id: messageId, conversation_id: conversationId, sender_id: String(user.id),
            body: String(local.body || body), created_at: new Date(Number(local.timestamp || Date.now())).toISOString(),
            reply_to_message_id: local.replyTo || null, _rimE2E: true, _rimLocalOnly: true, _rimEncrypted: true,
            ...(options.optimisticId ? { _rimOptimisticId: String(options.optimisticId) } : {}),
            ...(failedRecipientCount > 0 ? { _rimE2EPartialDelivery: true, _rimE2EAcceptedRecipientCount: acceptedRecipientCount, _rimE2EFailedRecipientCount: failedRecipientCount } : {})
          };
          // E2E notifications carry only an opaque message reference and scope
          // ID. The push dispatcher must never receive the decrypted local body.
          try { void this.notifyPush?.(sentMessage); } catch { /* push is best-effort */ }
          this.clearReplyIfUnchanged(conversationId, reply?.id);
          if (!fromOutbox) this.noteSuccessfulSend(conversationId);
          await this.refreshIfCurrent(conversationId, sentMessage);
          return Ok(sentMessage);
      }

      if (String(this.getUser?.()?.id || '') !== String(user.id)) {
        return Err(new Error('Аккаунт изменился во время подготовки отправки. Сообщение не отправлено.'));
      }
      const result = await this.repository.insert({
        conversation_id: conversationId,
        sender_id: user.id,
        body,
        client_message_id: clientMessageId,
        reply_to_message_id: reply?.id || null,
        ...(topicId ? { topic_id: topicId } : {})
      });
      if (!result.ok) return result;
      try { void this.notifyPush?.(result.value); } catch { /* push is best-effort and never blocks message delivery */ }
      if (!fromOutbox) this.noteSuccessfulSend(conversationId);
      this.clearReplyIfUnchanged(conversationId, reply?.id);
      const timelineMessage = options.optimisticId
        ? { ...result.value, _rimOptimisticId: String(options.optimisticId) }
        : result.value;
      await this.refreshIfCurrent(conversationId, timelineMessage);
      return result;
    });
  }

  async sendSticker(sticker: any, options: MessageCommandSendOptions = {}): Promise<any> {
    const value = String(sticker ?? '').trim();
    if (!value || value.length > 64) return Err(new Error('Некорректный стикер.'));
    let clientMessageId: string;
    try { clientMessageId = normalizeClientMessageId(options.clientMessageId || createClientMessageId(), 90); }
    catch (error: any) { return Err(error instanceof Error ? error : new Error(String(error))); }
    const initial = this.context();
    if (!initial.ok) return initial;
    const userId = String(initial.value.user.id);
    const conversationId = String(options.conversationId || initial.value.conversation.id);
    if (conversationId !== String(initial.value.conversation.id) ||
        (options.expectedUserId && String(options.expectedUserId) !== userId)) {
      return Err(new Error('Аккаунт или переписка изменились до отправки стикера.'));
    }
    const replyToMessageId = options.replyToMessageId !== undefined
      ? options.replyToMessageId
      : (this.getReplyTarget()?.id || null);
    const topicId = options.topicId !== undefined ? options.topicId : this.getTopicId();
    return this.exclusive(`send:${conversationId}`, async () => {
      const context = await this.prepareSend();
      if (!context.ok) return context;
      const { user, conversation } = context.value;
      if (String(user.id) !== userId || String(conversation.id) !== conversationId) {
        return Err(new Error('Аккаунт изменился во время подготовки отправки или переписка изменилась. Стикер не отправлен.'));
      }
      const policy = this.assertSendPolicy(conversation.id);
      if (!policy.ok) return policy;
      const e2ePolicy = await this.assertLegacyPayloadAllowed(conversation, user);
      if (!e2ePolicy.ok) return e2ePolicy;
      if (String(this.getUser?.()?.id || '') !== userId || String(this.getConversation?.()?.id || '') !== conversationId) {
        return Err(new Error('Аккаунт изменился во время подготовки отправки или переписка изменилась. Стикер не отправлен.'));
      }
      const result = await this.repository.insert({
        conversation_id: conversation.id,
        sender_id: user.id,
        body: '',
        sticker_id: value,
        client_message_id: clientMessageId,
        reply_to_message_id: replyToMessageId,
        ...(topicId ? { topic_id: topicId } : {})
      });
      if (!result.ok) return result;
      try { void this.notifyPush?.(result.value); } catch { /* best effort */ }
      this.noteSuccessfulSend(conversation.id);
      this.clearReplyIfUnchanged(conversation.id, replyToMessageId);
      await this.refreshIfCurrent(conversation.id, result.value);
      return result;
    });
  }

  async sendE2EImageFile(file: any, { user, conversation, reply, topicId, contextIsCurrent, protectedScope }: any): Promise<any> {
    const userId = String(user?.id || '');
    const conversationId = String(conversation?.id || '');
    if (!userId || !conversationId || !contextIsCurrent()) return Err(new Error('Аккаунт или переписка изменились. E2E-вложение не отправлено.'));
    if (!this.e2eEncryptedMediaStorageEnabled) return Err(new Error('E2E-медиа временно отключено до развёртывания Storage RLS-защиты. Файл не загружен.'));
    if (Number(file?.size) > MAX_IMAGE_BYTES - 16) return Err(new Error('Для E2E-изображений лимит немного ниже из-за тега аутентификации AES-GCM.'));
    const isDirect = conversation.type === 'direct';
    if (!this.storage?.from || (isDirect ? !this.e2eRuntime?.sendDirect : !this.e2eRuntime?.sendGroup) ||
        typeof this.e2eRuntime.isTransportReady !== 'function' || !this.e2eRuntime.isTransportReady()) {
      return Err(new Error('Защищённая отправка вложений пока недоступна: Signal Relay не готов.'));
    }
    let readiness = protectedScope?.readiness;
    if (!readiness?.transportReady && Array.isArray(readiness?.missingUserIds) &&
        readiness.missingUserIds.length === 0 && typeof this.e2eRuntime.startIncoming === 'function') {
      try {
        await this.e2eRuntime.startIncoming();
        if (typeof this.e2eRuntime.isTransportReady === 'function' && !this.e2eRuntime.isTransportReady()) {
          throw new Error('Производственный Signal Relay пока не подключён.');
        }
        const refreshed = await this.inspectE2EScope(conversation, user);
        if (!refreshed.ok) return Err(refreshed.error);
        protectedScope = refreshed.value;
        if (!protectedScope?.enabled) return Err(new Error('E2E-режим изменился во время подготовки вложения.'));
        readiness = protectedScope.readiness;
      } catch (error: any) {
        return Err(new Error(`Не удалось подготовить Signal для E2E-вложения: ${error?.message || error}`));
      }
    }
    if (!readiness?.ready && !readiness?.transportReady) {
      return Err(new Error(readiness?.reason || 'Участники или Signal Relay пока не готовы к защищённой отправке.'));
    }
    if (typeof this.e2eRuntime.isTransportReady === 'function' && !this.e2eRuntime.isTransportReady()) {
      return Err(new Error('Signal Relay отключён. Вложение не отправлено.'));
    }
    if (isDirect && !protectedScope?.peerUserId) return Err(new Error('Не найден защищённый маршрут к собеседнику.'));
    if (!isDirect && (conversation.type !== 'group' || !Array.isArray(protectedScope?.memberUserIds))) {
      return Err(new Error('Не подтверждён состав защищённой группы.'));
    }
    const messageId = globalThis.crypto?.randomUUID?.();
    if (!messageId) return Err(new Error('Безопасный генератор идентификаторов недоступен.'));
    const context = { userId, conversationId, messageId };
    let plaintextBytes = null;
    let ciphertextBlob = null;
    let uploaded = false;
    let accepted = false;
    const path = `${userId}/${conversationId}/e2e/${messageId}.bin`;
    try {
      plaintextBytes = new Uint8Array(await file.arrayBuffer());
      const encrypted = await encryptE2EMedia(plaintextBytes, {
        ...context,
        mimeType: file.type,
        maxBytes: MAX_IMAGE_BYTES - 16
      });
      plaintextBytes.fill(0);
      plaintextBytes = null;
      const media = { ...encrypted.descriptor, messageId, senderId: userId, path };
      ciphertextBlob = new Blob([encrypted.ciphertext.slice().buffer as ArrayBuffer], { type: 'application/octet-stream' });
      encrypted.ciphertext.fill(0);
      this.notify('Загружаю зашифрованное изображение…');
      const upload = await this.storage.from('chat-files').upload(path, ciphertextBlob, {
        contentType: 'application/octet-stream',
        upsert: false
      });
      if (upload.error) throw upload.error;
      uploaded = true;
      if (!contextIsCurrent()) throw new Error('Аккаунт или переписка изменились во время загрузки. Вложение не отправлено.');
      const encryptedOptions = {
        conversationId,
        scopeType: isDirect ? 'direct' : 'group',
        scopeEpoch: Number(protectedScope.scope?.e2e_epoch ?? 0),
        replyTo: reply?.id || null,
        clientMessageId: messageId,
        media
      };
      const result = isDirect
        ? await this.e2eRuntime.sendDirect(protectedScope.peerUserId, '', encryptedOptions)
        : await this.e2eRuntime.sendGroup(protectedScope.memberUserIds, '', { ...encryptedOptions, scopeType: 'group' });
      accepted = true;
      const stableId = String(result?.messageId || result?.localMessage?.messageId || `${userId}:${messageId}`);
      if (!stableId) throw new Error('Signal не вернул идентификатор E2E-вложения.');
      if (!contextIsCurrent()) {
        this.notify('E2E-вложение принято защищённой доставкой, но текущий аккаунт изменился. Не отправляй его повторно.');
        return Ok({
          id: stableId, conversation_id: conversationId, sender_id: userId, body: '',
          created_at: new Date(Date.now()).toISOString(), _rimE2E: true, _rimLocalOnly: true,
          _rimEncrypted: true, _rimE2EMedia: media, _rimAcceptedBeforeAccountSwitch: true
        });
      }
      const localRows = await this.e2eRuntime.getLocalConversation(conversationId, { limit: 500 }).catch(() => []);
      const local = (localRows || []).find((row: any) => String(row.messageId) === stableId) || result.localMessage || null;
      const sentMessage = {
        id: stableId,
        conversation_id: conversationId,
        sender_id: userId,
        body: '',
        created_at: new Date(Number(local?.timestamp || Date.now())).toISOString(),
        reply_to_message_id: local?.replyTo || reply?.id || null,
        _rimE2E: true,
        _rimLocalOnly: true,
        _rimEncrypted: true,
        _rimE2EMedia: local?.media || media
      };
      if (result?.localPersisted === false) {
        this.notify('Вложение отправлено, но локальная E2E-история не сохранилась. Не отправляй его повторно.');
      }
      const failed = Math.max(0, Number(result?.failedRecipientCount || 0) || 0);
      if (!isDirect && failed > 0) {
        this.notify(`E2E-вложение доставлено не всем участникам: ошибок — ${failed}. Не отправляй его повторно.`);
      }
      this.clearReplyIfUnchanged(conversationId, reply?.id);
      this.noteSuccessfulSend(conversationId);
      await this.refreshIfCurrent(conversationId, sentMessage);
      return Ok(sentMessage);
    } catch (error: any) {
      if (uploaded && !accepted) {
        try {
          const cleanup = await this.storage.from('chat-files').remove([path]);
          if (cleanup.error) this.logger?.warn?.('e2e.media.upload_cleanup_failed', { message: cleanup.error.message, path });
        } catch (cleanupError: any) {
          this.logger?.warn?.('e2e.media.upload_cleanup_failed', { message: cleanupError?.message || String(cleanupError), path });
        }
      }
      return Err(error instanceof Error ? error : new Error(String(error || 'E2E media send failed.')));
    } finally {
      plaintextBytes?.fill?.(0);
      ciphertextBlob = null;
    }
  }

  private async prepareImageOnce(file: Blob): Promise<Blob> {
    let pending = this.preparedImageFiles.get(file);
    if (!pending) {
      pending = this.prepareImage(file).catch(error => {
        this.preparedImageFiles.delete(file);
        throw error;
      });
      this.preparedImageFiles.set(file, pending);
    }
    return pending;
  }

  async sendImage(file: Blob, options: MessageCommandSendOptions = {}): Promise<any> {
    if (!file) return Ok(null);
    if (!IMAGE_EXTENSIONS[file.type]) return Err(new Error('Поддерживаются JPG, PNG, WEBP и GIF.'));
    if (file.size > MAX_IMAGE_BYTES) return Err(new Error('Максимальный размер фотографии — 5 МБ.'));
    const initial = this.context();
    if (!initial.ok) return initial;
    const { user: initialUser, conversation: initialConversation } = initial.value;
    const userId = String(initialUser.id);
    const conversationId = String(options.conversationId || initialConversation.id);
    if (conversationId !== String(initialConversation.id) ||
        (options.expectedUserId && String(options.expectedUserId) !== userId)) {
      return Err(new Error('Аккаунт или переписка изменились до отправки фотографии.'));
    }
    const replyToMessageId = options.replyToMessageId !== undefined
      ? options.replyToMessageId
      : (this.getReplyTarget()?.id || null);
    const topicId = options.topicId !== undefined ? options.topicId : this.getTopicId();
    return this.exclusive(`send:${conversationId}`, async () => {
      const context = await this.prepareSend();
      if (!context.ok) return context;
      if (!this.storage?.from) return Err(new Error('Хранилище файлов недоступно.'));
      const { user, conversation } = context.value;
      if (String(user.id) !== userId || String(conversation.id) !== conversationId) {
        return Err(new Error('Аккаунт или переписка изменились во время подготовки отправки. Фотография не отправлена.'));
      }
      const contextIsCurrent = () => String(this.getUser?.()?.id || '') === userId
        && String(this.getConversation?.()?.id || '') === conversationId;
      const scopeResult = await this.inspectE2EScope(conversation, user);
      if (!scopeResult.ok) return Err(scopeResult.error);
      let preparedFile: Blob;
      try {
        preparedFile = await this.prepareImageOnce(file);
      } catch (error) {
        return Err(error instanceof Error ? error : new Error('Не удалось безопасно обработать фото.'));
      }
      if (!preparedFile || preparedFile.type !== file.type) {
        return Err(new Error('Обработанное фото не сохранило исходный MIME-тип. Файл не загружен.'));
      }
      if (scopeResult.value?.enabled) {
        return this.sendE2EImageFile(preparedFile, {
          user, conversation,
          reply: replyToMessageId ? { id: replyToMessageId } : null,
          topicId, contextIsCurrent, protectedScope: scopeResult.value
        });
      }
      const e2ePolicy = await this.assertLegacyPayloadAllowed(conversation, user);
      if (!e2ePolicy.ok) return e2ePolicy;
      if (!contextIsCurrent()) return Err(new Error('Аккаунт или переписка изменились во время проверки E2E. Фотография не отправлена.'));

      const previous = this.pendingImageUploads.get(file);
      let clientMessageId: string;
      try {
        clientMessageId = normalizeClientMessageId(
          options.clientMessageId ||
            (previous?.userId === userId && previous?.conversationId === conversationId ? previous.clientMessageId : createClientMessageId()),
          90
        );
      } catch (error: any) {
        return Err(error instanceof Error ? error : new Error(String(error)));
      }
      let pending = previous;
      if (!pending || pending.userId !== userId || pending.conversationId !== conversationId || pending.clientMessageId !== clientMessageId) {
        pending = {
          clientMessageId,
          userId,
          conversationId,
          path: `${userId}/${conversationId}/${clientMessageId}.${IMAGE_EXTENSIONS[file.type]}`,
          uploaded: false,
          uploadAttempted: false
        };
        this.pendingImageUploads.set(file, pending);
      }

      this.notify('Загружаю фотографию...');
      if (!pending.uploaded) {
        const upsert = pending.uploadAttempted;
        pending.uploadAttempted = true;
        const upload = await this.storage.from('chat-files').upload(pending.path, preparedFile, {
          contentType: preparedFile.type,
          upsert
        });
        if (upload.error) return Err(upload.error);
        pending.uploaded = true;
      }
      if (!contextIsCurrent()) {
        try {
          const cleanup = await this.storage.from('chat-files').remove([pending.path]);
          if (!cleanup.error) {
            pending.uploaded = false;
            pending.uploadAttempted = false;
          }
        } catch { /* preserve upload state so a same-file retry does not overwrite blindly */ }
        return Err(new Error('Аккаунт или переписка изменились во время загрузки. Фотография не отправлена.'));
      }
      const result = await this.repository.insert({
        conversation_id: conversation.id,
        sender_id: user.id,
        body: '',
        image_path: pending.path,
        client_message_id: clientMessageId,
        reply_to_message_id: replyToMessageId,
        ...(topicId ? { topic_id: topicId } : {})
      });
      if (!result.ok) {
        const sendError = result.error as Error & { code?: string; cause?: { code?: string } };
        const ambiguousTimeout = sendError?.code === 'TIMEOUT' || sendError?.cause?.code === 'TIMEOUT';
        if (ambiguousTimeout) {
          if (typeof this.repository.getByClientMessageId !== 'function') {
            return Err(new Error('Сервер не подтвердил результат отправки из-за тайм-аута. Загруженный файл сохранён; повторная отправка с тем же client_message_id безопасна после восстановления соединения.', { cause: result.error }));
          }
          const lookup = await this.repository.getByClientMessageId(clientMessageId, userId, conversationId);
          if (!lookup.ok) {
            return Err(new Error('Результат отправки пока неизвестен. Файл сохранён, чтобы не потерять уже принятое сообщение. Повторите проверку соединения.', { cause: lookup.error }));
          }
          if (lookup.value) {
            if (String(lookup.value.image_path || '') !== pending.path) {
              return Err(new Error('Сервер принял client_message_id, но путь вложения не совпадает. Файл сохранён для безопасного восстановления.'));
            }
            this.pendingImageUploads.delete(file);
            try { void this.notifyPush?.(lookup.value); } catch { /* best effort */ }
            this.clearReplyIfUnchanged(conversation.id, replyToMessageId);
            await this.refreshIfCurrent(conversation.id, lookup.value);
            return Ok(lookup.value);
          }
          // An authoritative read found no accepted row, so normal cleanup is now safe.
        }
        try {
          const cleanup = await this.storage.from('chat-files').remove([pending.path]);
          if (cleanup.error) {
            return Err(new Error(`${(result.error as any)?.message || 'Не удалось создать сообщение.'}; файл остался в хранилище: ${pending.path}`, { cause: result.error }));
          }
          pending.uploaded = false;
          pending.uploadAttempted = false;
        } catch (cleanupError: any) {
          return Err(new Error(`${(result.error as any)?.message || 'Не удалось создать сообщение.'}; автоматическая очистка файла также завершилась ошибкой: ${cleanupError?.message || cleanupError}`, { cause: result.error }));
        }
        return result;
      }
      this.pendingImageUploads.delete(file);
      try { void this.notifyPush?.(result.value); } catch { /* best effort */ }
      this.clearReplyIfUnchanged(conversation.id, replyToMessageId);
      await this.refreshIfCurrent(conversation.id, result.value);
      return result;
    });
  }

  async edit(messageId: unknown, rawBody: unknown): Promise<any> {
    const normalized = normalizeMessageBody(rawBody);
    if (!normalized.ok) return Err(new Error(normalized.error));
    const body = normalized.body;
    const context = this.context();
    if (!context.ok) return context;
    if (!this.messageInCurrentConversation(messageId, context.value.conversation.id)) return Err(new Error('Сообщение не найдено в открытой переписке.'));
    if (this.isLocalE2EMessage(messageId)) return Err(new Error('E2E-сообщение хранится локально; изменение через старый серверный API запрещено.'));
    return this.exclusive(`message-mutation:${messageId}`, async () => {
      const result = await this.repository.update(messageId, context.value.user.id, body, context.value.conversation.id);
      if (result.ok) await this.refreshIfCurrent(context.value.conversation.id);
      return result;
    });
  }

  async remove(messageId: unknown): Promise<any> {
    const context = this.context();
    if (!context.ok) return context;
    if (!this.messageInCurrentConversation(messageId, context.value.conversation.id)) return Err(new Error('Сообщение не найдено в открытой переписке.'));
    if (this.isLocalE2EMessage(messageId)) return Err(new Error('E2E-сообщение хранится локально; удаление через старый серверный API запрещено.'));
    return this.exclusive(`message-mutation:${messageId}`, async () => {
      const result = await this.repository.remove(messageId, context.value.user.id, context.value.conversation.id);
      if (result.ok) {
        const value = result.value;
        const cleanupPending = typeof value === 'object' && value !== null
          && 'storageCleanupPending' in value && value.storageCleanupPending === true;
        if (cleanupPending) this.notify('Сообщение удалено, но часть файлов не удалось удалить.');
        await this.refreshIfCurrent(context.value.conversation.id);
      }
      return result;
    });
  }

  async react(messageId: unknown, emoji: unknown): Promise<any> {
    const context = this.context();
    if (!context.ok) return context;
    if (!messageId) return Err(new Error('Не указано сообщение.'));
    const value = String(emoji ?? '').trim();
    if (!value || value.length > 16) return Err(new Error('Некорректная реакция.'));
    if (!this.messageInCurrentConversation(messageId, context.value.conversation.id)) {
      return Err(new Error('Сообщение не найдено в открытой переписке.'));
    }
    if (this.isLocalE2EMessage(messageId)) return Err(new Error('Реакции для локальных E2E-сообщений ещё не подключены.'));
    return this.exclusive(`message-react:${messageId}:${value}`, async () => {
      const result = await this.repository.react({
        messageId,
        userId: context.value.user.id,
        emoji: value
      });
      if (result.ok) {
        const conversationId = context.value.conversation.id;
        if (String(this.getConversation()?.id) !== String(conversationId)) return result;
        if (typeof this.refreshReactions === 'function') {
          try { await this.refreshReactions(conversationId); }
          catch { await this.refreshIfCurrent(conversationId); }
        } else {
          await this.refreshIfCurrent(conversationId);
        }
      }
      return result;
    });
  }
}
