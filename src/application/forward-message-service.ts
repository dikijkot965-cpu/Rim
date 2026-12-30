import { Err, Ok } from '../core/result.js';
import type { Result } from '../core/result.js';
import { createClientMessageId } from '../domain/message.ts';
import type { MessageRow } from '../infrastructure/supabase/message-repository.ts';
import type { ConversationSummary } from '../domain/conversation.ts';


export interface ForwardMessage extends MessageRow {
  readonly _rimLocalOnly?: boolean; readonly _rimE2E?: boolean; readonly _rimEncrypted?: boolean;
  readonly encryption_version?: unknown; readonly encrypted_payload?: unknown;
  readonly image_path?: unknown; readonly attachment_path?: unknown; readonly attachment_name?: unknown;
  readonly attachment_mime_type?: unknown; readonly attachment_size?: unknown; readonly attachment_kind?: unknown;
  readonly duration_seconds?: unknown; readonly width?: unknown; readonly height?: unknown; readonly sticker_id?: unknown;
  readonly forwarded_from_user_id?: unknown; readonly forwarded_from_message_id?: unknown;
}
export interface ForwardConversation extends ConversationSummary {
  readonly other_profile?: { readonly display_name?: string | null; readonly username?: string | null } | null;
  readonly peer_profile?: { readonly display_name?: string | null; readonly username?: string | null } | null;
  readonly is_private?: boolean | null; readonly is_secret?: boolean | null; readonly e2e_mode?: string | null;
  readonly last_message?: { readonly body?: unknown; readonly preview?: unknown; readonly created_at?: string | number | Date } | null;
  readonly last_message_preview?: unknown; readonly last_message_body?: unknown;
  readonly unread_count?: unknown; readonly unread?: unknown;
}
export interface ForwardUser { readonly id: string | number }
export interface ForwardCreatedMessage { readonly id: string | number; readonly conversation_id?: string | number; readonly created_at?: string }
export interface ForwardResponse { readonly data: unknown; readonly error: Error | null }
export interface ForwardQuery extends PromiseLike<ForwardResponse> {
  select(columns?: string): ForwardQuery; eq(column: string, value: unknown): ForwardQuery;
  maybeSingle(): ForwardQuery; insert(values: Record<string, unknown>): ForwardQuery;
  update(values: Record<string, unknown>): ForwardQuery;
  single(): ForwardQuery; delete(): ForwardQuery;
}
export interface ForwardStorageBucket {
  copy(sourcePath: string, targetPath: string): Promise<{ readonly error: Error | null }>;
  remove(paths: string[]): Promise<{ readonly error: Error | null }>;
}
export interface ForwardClient {
  from(table: string): ForwardQuery;
  readonly storage: { from(bucket: string): ForwardStorageBucket };
}
export type ForwardScopeInput =
  | { readonly type: 'direct'; readonly id: string }
  | { readonly type: 'group'; readonly id: string; readonly is_private: boolean };
export type ForwardScopeResult =
  | { readonly ok: true; readonly value: { readonly enabled?: boolean; readonly pendingActivation?: boolean } }
  | { readonly ok: false; readonly error?: Error };
export interface ForwardE2EScopeRepository {
  getScope(input: ForwardScopeInput, userId: string | number): Promise<ForwardScopeResult>;
}
export interface ForwardLogger { error?: (event: string, context?: Record<string, unknown>) => void }
export interface ForwardWindow {
  closeModal?: () => void; showModal?: (html: string) => void;
  rimForwardMessage?: (messageId: string, conversationId: string, hideSender: boolean, caption: string) => void;
}
export interface ForwardMessageServiceOptions {
  readonly client?: ForwardClient; readonly e2eScopeRepository?: ForwardE2EScopeRepository | null;
  readonly getUser?: () => ForwardUser | null | undefined;
  readonly getMessages?: () => ForwardMessage[]; readonly getConversations?: () => ForwardConversation[];
  readonly getActiveConversation?: () => ForwardConversation | null | undefined;
  readonly notify?: (message: string) => void; readonly closeModal?: (() => void) | null;
  readonly showModal?: ((html: string) => void) | null; readonly reloadMessages?: () => Promise<void>;
  readonly windowRef?: Window | ForwardWindow; readonly documentRef?: Document; readonly logger?: ForwardLogger | null;
}
export type ForwardResult<T> = Result<T, Error>;
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
function isIdentifier(value: unknown): value is string | number {
  return typeof value === 'string' || typeof value === 'number';
}
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Forward message into another conversation the user belongs to.
 */
export class ForwardMessageService {

  declare client: ForwardClient | undefined;
  declare e2eScopeRepository: ForwardE2EScopeRepository | null;
  declare getUser: ForwardMessageServiceOptions['getUser'];
  declare getMessages: () => ForwardMessage[];
  declare getConversations: () => ForwardConversation[];
  declare getActiveConversation: () => ForwardConversation | null | undefined;
  declare notify: (message: string) => void;
  declare closeModal: () => void;
  declare showModal: (html: string) => void;
  declare reloadMessages: () => Promise<void>;
  declare window: ForwardWindow | undefined;
  declare document: Document | undefined;
  declare logger: ForwardLogger | null;
  declare inFlight: Set<string>;
  declare boundModalRoot: HTMLElement | null;
  declare handleModalSearch: (event: Event) => void;
  declare handleModalAction: (event: Event) => void;

  constructor({
    client,
    e2eScopeRepository = null,
    getUser,
    getMessages = () => [],
    getConversations = () => [],
    getActiveConversation = () => null,
    notify = () => {},
    closeModal = null,
    showModal = null,
    reloadMessages = async () => {},
    windowRef = globalThis.window,
    documentRef = globalThis.document,
    logger = null
  }: ForwardMessageServiceOptions = {}) {
    this.client = client;
    this.e2eScopeRepository = e2eScopeRepository;
    this.getUser = getUser;
    this.getMessages = getMessages;
    this.getConversations = getConversations;
    this.getActiveConversation = getActiveConversation;
    this.notify = notify;
    this.closeModal = closeModal || (() => this.window?.closeModal?.());
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.reloadMessages = reloadMessages;
    this.window = windowRef as ForwardWindow | undefined;
    this.document = documentRef;
    this.logger = logger;
    this.inFlight = new Set();
    this.boundModalRoot = null;
    this.handleModalSearch = event => {
      const target = event.target as (EventTarget & { closest?: (selector: string) => Element | null }) | null;
      const input = target?.closest?.('#rimForwardSearch') as HTMLInputElement | null;
      if (!input) return;
      const query = String(input.value || '').trim().toLocaleLowerCase('ru');
      const list = this.document?.getElementById?.('rimForwardChatList');
      for (const node of list?.querySelectorAll?.('[data-rim-forward-item]') || []) {
        const item = node as HTMLElement;
        item.hidden = Boolean(query) && !String(item.textContent || '').toLocaleLowerCase('ru').includes(query);
      }
    };
    this.handleModalAction = event => {
      const target = event.target as (EventTarget & { closest?: (selector: string) => Element | null }) | null;
      const button = target?.closest?.('[data-rim-forward-action]') as HTMLElement | null;
      if (!button) return;
      if (button.dataset?.rimForwardAction === 'choose') {
        const hideSender = Boolean((this.document?.getElementById?.('rimForwardHideSender') as HTMLInputElement | null)?.checked);
        const caption = String((this.document?.getElementById?.('rimForwardCaption') as HTMLTextAreaElement | null)?.value || '').trim().slice(0, 1000);
        this.window?.rimForwardMessage?.(button.dataset.messageId || '', button.dataset.conversationId || '', hideSender, caption);
      }
    };
  }

  #detachModalListeners(): void {
    const root = this.boundModalRoot;
    if (!root) return;
    root.removeEventListener?.('click', this.handleModalAction);
    root.removeEventListener?.('input', this.handleModalSearch);
    this.boundModalRoot = null;
  }

  dispose(): void {
    this.#detachModalListeners();
  }

  #show(html: string): void {
    this.showModal(html);
    const root = this.document?.getElementById?.('modalRoot');
    if (this.boundModalRoot && this.boundModalRoot !== root) this.#detachModalListeners();
    if (!root) return;
    root.removeEventListener?.('click', this.handleModalAction);
    root.removeEventListener?.('input', this.handleModalSearch);
    root.addEventListener?.('click', this.handleModalAction);
    root.addEventListener?.('input', this.handleModalSearch);
    this.boundModalRoot = root;
  }

  async exclusive<T>(key: string, operation: () => Promise<ForwardResult<T>>): Promise<ForwardResult<T>> {
    if (this.inFlight.has(key)) return Err(new Error('Операция уже выполняется.'));
    this.inFlight.add(key);
    try { return await operation(); }
    catch (error: unknown) { return Err(error instanceof Error ? error : new Error(String(error))); }
    finally { this.inFlight.delete(key); }
  }

  chooseTarget(messageId: string | number): void {
    const activeId = this.getActiveConversation?.()?.id;
    const chats = (this.getConversations?.() || []).filter(c => ['direct', 'group'].includes(String(c?.type || '')) && String(c.id) !== String(activeId));
    const esc = (v: unknown): string => String(v ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch] || ch);
    const id = esc(messageId);
    const list = chats.map(c => {
      const peer = c.other_profile || c.peer_profile || null;
      const rawTitle = c.type === 'direct'
        ? (peer?.display_name?.trim() || peer?.username?.trim() || c.title?.trim() || 'Пользователь без имени')
        : (c.title?.trim() || 'Группа без названия');
      const title = esc(rawTitle);
      const kind = c.type === 'group' ? 'Групповая беседа' : (peer?.username ? 'Личный чат · @' + esc(peer.username) : 'Личный чат');
      const lastMessage = c.last_message && typeof c.last_message === 'object'
        ? (c.last_message.body || c.last_message.preview || '')
        : (c.last_message_preview || c.last_message_body || '');
      const preview = esc(lastMessage || 'Нет сообщений');
      const activity = c.last_message_at || c.last_message?.created_at || c.updated_at || null;
      let time = '';
      if (activity) {
        const date = new Date(activity);
        if (Number.isFinite(date.getTime())) time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
      }
      const unread = Math.max(0, Number(c.unread_count || c.unread || 0) || 0);
      const initial = esc(String(rawTitle).trim().slice(0, 1).toLocaleUpperCase('ru') || 'Р');
      return `<article class="rim-forward-chat-row" data-rim-forward-item>
        <button class="rim-forward-chat-target" type="button" data-rim-forward-action="choose" data-message-id="${id}" data-conversation-id="${esc(c.id)}">
          <span class="rim-forward-chat-avatar" aria-hidden="true">${initial}</span>
          <span class="rim-forward-chat-copy"><b>${title}</b><small>${kind}${time ? ' · ' + esc(time) : ''}</small><span>${preview}</span></span>
          ${unread ? `<span class="rim-forward-chat-unread">${Math.min(unread, 99)}${unread > 99 ? '+' : ''}</span>` : ''}
          <span class="rim-forward-chat-arrow" aria-hidden="true">›</span>
        </button>
      </article>`;
    }).join('') || '<div class="empty-state">Нет других переписок.</div>';

    this.#show(`<div class="rim-forward-picker">
      <h2 class="modal-title">Переслать сообщение</h2>
      <input id="rimForwardSearch" class="field rim-forward-search" type="search" placeholder="Поиск по чатам…" aria-label="Поиск по чатам">
      <div class="rim-forward-composer">
        <label class="rim-forward-hide"><input type="checkbox" id="rimForwardHideSender"> Скрыть имя исходного отправителя</label>
        <label class="rim-forward-caption-label" for="rimForwardCaption">Подпись перед пересланным сообщением</label>
        <textarea id="rimForwardCaption" class="field rim-forward-caption" rows="2" maxlength="1000" placeholder="Добавить комментарий…"></textarea>
        <div class="rim-update-muted">Имя автора сохраняется по умолчанию. Выберите получателя из списка переписок.</div>
      </div>
      <div id="rimForwardChatList" class="rim-forward-chat-list" aria-label="Список чатов">${list}</div>
    </div>`);
  }

  async forward(messageId: string | number, conversationId: string | number, hideSender = false, caption = ''): Promise<ForwardResult<ForwardCreatedMessage>> {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    if (!messageId || !conversationId) return Err(new Error('Не указано сообщение или чат.'));

    return this.exclusive(`forward:${messageId}:${conversationId}`, async () => {
      const source = (this.getMessages?.() || []).find(row => String(row.id) === String(messageId));
      if (!source) return Err(new Error('Исходное сообщение не найдено.'));
      if (source.deleted_at) return Err(new Error('Удалённое сообщение нельзя переслать.'));
      if (!this.client) return Err(new Error('Сервис пересылки недоступен.'));
      const sourceConversation = this.getActiveConversation?.();
      if (!sourceConversation?.id || (source.conversation_id != null && String(source.conversation_id) !== String(sourceConversation.id))) {
        return Err(new Error('Не удалось подтвердить исходную переписку; пересылка остановлена.'));
      }
      if (source._rimLocalOnly === true || source._rimE2E === true || source._rimEncrypted === true
        || source.encryption_version != null || source.encrypted_payload != null
        || sourceConversation.is_secret === true
        || ['pending', 'required'].includes(String(sourceConversation.e2e_mode || ''))) {
        return Err(new Error('Пересылка E2E-сообщений пока не подключена; открытый текст не будет скопирован в другую переписку.'));
      }
      const e2eScopeRepository = this.e2eScopeRepository;
      if (typeof e2eScopeRepository?.getScope !== 'function') {
        return Err(new Error('Не удалось проверить E2E исходной переписки; пересылка остановлена.'));
      }
      let sourceScopeInput: ForwardScopeInput | null = null;
      if (sourceConversation.type === 'direct') {
        sourceScopeInput = { type: 'direct', id: String(sourceConversation.id) };
      } else if (sourceConversation.type === 'group' && typeof sourceConversation.is_private === 'boolean') {
        sourceScopeInput = { type: 'group', id: String(sourceConversation.id), is_private: sourceConversation.is_private };
      } else if (sourceConversation.type !== 'channel') {
        return Err(new Error('Тип исходной переписки не распознан; пересылка остановлена.'));
      }
      if (sourceScopeInput) {
        const sourceScope = await e2eScopeRepository.getScope(sourceScopeInput, user.id);
        if (!sourceScope?.ok) return Err(sourceScope?.error || new Error('Не удалось проверить E2E исходной переписки.'));
        if (typeof sourceScope.value?.enabled !== 'boolean') return Err(new Error('Не удалось подтвердить режим E2E исходной переписки; пересылка остановлена.'));
        if (sourceScope.value.enabled || sourceScope.value.pendingActivation === true) {
          return Err(new Error('Исходная переписка требует E2E. Пересылка открытым серверным механизмом запрещена.'));
        }
      }

      const { data: member, error: me } = await this.client!
        .from('conversation_members')
        .select('conversation_id')
        .eq('conversation_id', conversationId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (me) return Err(me);
      if (!member) return Err(new Error('Нет доступа к выбранному чату.'));

      if (typeof e2eScopeRepository?.getScope !== 'function') {
        return Err(new Error('Не удалось проверить E2E целевой переписки; пересылка остановлена.'));
      }
      const targetResult = await this.client!.from('conversations')
        .select('id,type,is_private').eq('id', conversationId).maybeSingle();
      if (targetResult.error) return Err(targetResult.error);
      if (!targetResult.data) return Err(new Error('Не удалось проверить режим целевой переписки.'));
      if (!isRecord(targetResult.data) || !isIdentifier(targetResult.data.id)) return Err(new Error('Не удалось проверить режим целевой переписки.'));
      const target = targetResult.data;
      if (typeof target.type !== 'string' || !['direct', 'group'].includes(target.type)) return Err(new Error('Тип целевой переписки не распознан; пересылка остановлена.'));
      if (target.type === 'group' && typeof target.is_private !== 'boolean') return Err(new Error('Не удалось подтвердить приватность целевой группы; пересылка остановлена.'));
      const scopeInput: ForwardScopeInput = target.type === 'direct'
        ? { type: 'direct', id: String(target.id) }
        : { type: 'group', id: String(target.id), is_private: target.is_private as boolean };
      const scope = await e2eScopeRepository.getScope(scopeInput, user.id);
      if (!scope?.ok) return Err(scope?.error || new Error('Не удалось проверить E2E целевой переписки.'));
      if (typeof scope.value?.enabled !== 'boolean') return Err(new Error('Не удалось подтвердить режим E2E целевой переписки; пересылка остановлена.'));
      if (scope.value.enabled || scope.value.pendingActivation === true) return Err(new Error('Целевая переписка требует E2E. Пересылка через открытый серверный механизм запрещена.'));

      const captionText = String(caption || '').trim().slice(0, 1000);
      const payload: Record<string, unknown> = {
        conversation_id: conversationId,
        sender_id: user.id,
        body: source.body || '',
        sticker_id: source.sticker_id || null,
        forwarded_from_user_id: source.forwarded_from_user_id || source.sender_id,
        forwarded_from_message_id: source.forwarded_from_message_id || source.id,
        forwarded_hide_sender: !!hideSender,
        client_message_id: createClientMessageId()
      };

      const copiedPaths: string[] = [];
      const fileExt = (name: unknown): string => {
        const x = String(name || 'file').split('.').pop()?.toLowerCase() || '';
        return /^[a-z0-9]{1,8}$/.test(x) ? x : 'bin';
      };
      const clonePath = async (path: unknown, name: unknown): Promise<string | null> => {
        if (!path) return null;
        const sourcePath = String(path);
        const objectId = globalThis.crypto?.randomUUID?.();
        if (!objectId) throw new Error('Безопасный генератор идентификаторов вложений недоступен.');
        const target = `${user.id}/${conversationId}/${objectId}.${fileExt(name || path)}`;
        const { error: copyError } = await this.client!.storage.from('chat-files').copy(sourcePath, target);
        if (copyError) throw copyError;
        copiedPaths.push(target);
        return target;
      };

      let insertedMessageId: string | number | null = null;
      let captionMessageId: string | number | null = null;
      try {
        if (captionText) {
          const { data: captionData, error: captionError } = await this.client!
            .from('chat_messages')
            .insert({ conversation_id: conversationId, sender_id: user.id, body: captionText, client_message_id: createClientMessageId() })
            .select('id')
            .single();
          if (captionError) throw captionError;
          if (!isRecord(captionData) || !isIdentifier(captionData.id)) throw new Error('Не удалось подтвердить отправку подписи к пересылке.');
          captionMessageId = captionData.id;
        }
        if (source.image_path) {
          payload.image_path = await clonePath(source.image_path, source.image_path);
        }
        if (source.attachment_path) {
          payload.attachment_path = await clonePath(source.attachment_path, source.attachment_name || source.attachment_path);
          for (const key of ['attachment_name', 'attachment_mime_type', 'attachment_size', 'attachment_kind', 'duration_seconds', 'width', 'height']) {
            if (source[key] !== undefined && source[key] !== null) payload[key] = source[key];
          }
        }

        const { data, error } = await this.client!
          .from('chat_messages')
          .insert(payload)
          .select('id,conversation_id,created_at')
          .single();
        if (error) throw error;
        if (!isRecord(data) || !isIdentifier(data.id)) throw new Error('Не удалось подтвердить создание пересланного сообщения.');
        insertedMessageId = data.id;

        const { data: rows, error: attError } = await this.client!
          .from('chat_message_attachments')
          .select('*')
          .eq('message_id', source.id);
        if (attError) throw attError;
        if (!Array.isArray(rows)) throw new Error('Не удалось проверить вложения исходного сообщения.');

        for (const value of rows as unknown[]) {
          if (!isRecord(value)) throw new Error('Метаданные вложения имеют неверный формат.');
          const row = value;
          if (!row.storage_path) throw new Error('У вложения отсутствует путь в хранилище; пересылка отменена.');
          const storagePath = await clonePath(row.storage_path, row.file_name);
          if (!storagePath) throw new Error('Не удалось скопировать вложение; пересылка отменена.');
          const { error: metaError } = await this.client!.from('chat_message_attachments').insert({
            message_id: data.id,
            storage_path: storagePath,
            file_name: row.file_name,
            mime_type: row.mime_type,
            media_kind: row.media_kind,
            byte_size: row.byte_size,
            duration_seconds: row.duration_seconds,
            width: row.width,
            height: row.height
          });
          if (metaError) throw metaError;
        }

        this.#detachModalListeners();
        this.closeModal?.();
        this.notify(hideSender ? 'Сообщение переслано без имени отправителя.' : 'Сообщение переслано.');
        if (String(this.getActiveConversation?.()?.id) === String(conversationId)) {
          await this.reloadMessages();
        }
        return Ok(data as unknown as ForwardCreatedMessage);
      } catch (error: unknown) {
        // A failed attachment read/copy must not leave a partially forwarded message.
        // Delete is constrained to the rows just created by this authenticated sender.
        let messageCleanupSucceeded = !insertedMessageId;
        if (insertedMessageId) {
          try {
            const attachmentCleanup = await this.client!
              .from('chat_message_attachments')
              .delete()
              .eq('message_id', insertedMessageId);
            if (attachmentCleanup.error) throw attachmentCleanup.error;
            const { data: deletedMessage, error: cleanupError } = await this.client!
              .from('chat_messages')
              .update({ deleted_at: new Date().toISOString() })
              .eq('id', insertedMessageId)
              .eq('sender_id', user.id)
              .select('id')
              .maybeSingle();
            if (cleanupError) throw cleanupError;
            if (!isRecord(deletedMessage) || String(deletedMessage.id || '') !== String(insertedMessageId)) {
              throw new Error('Не удалось подтвердить удаление частично созданного сообщения; копии вложений сохранены.');
            }
            messageCleanupSucceeded = true;
          } catch (cleanupError) {
            this.logger?.error?.('message.forward.rollback.failed', {
              messageId: String(insertedMessageId),
              message: errorText(cleanupError)
            });
          }
        }
        if (captionMessageId) {
          try {
            const { data: deletedCaption, error: captionCleanupError } = await this.client!
              .from('chat_messages')
              .update({ deleted_at: new Date().toISOString() })
              .eq('id', captionMessageId)
              .eq('sender_id', user.id)
              .select('id')
              .maybeSingle();
            if (captionCleanupError || !isRecord(deletedCaption) || String(deletedCaption.id || '') !== String(captionMessageId)) {
              throw captionCleanupError || new Error('Не удалось подтвердить удаление подписи.');
            }
          } catch (captionCleanupError) {
            this.logger?.error?.('message.forward.caption_rollback.failed', {
              messageId: String(captionMessageId),
              message: errorText(captionCleanupError)
            });
          }
        }
        if (messageCleanupSucceeded && copiedPaths.length) {
          try {
            const { error: storageCleanupError } = await this.client!.storage.from('chat-files').remove(copiedPaths);
            if (storageCleanupError) {
              this.logger?.error?.('message.forward.storage_cleanup.failed', {
                message: storageCleanupError.message || String(storageCleanupError),
                copiedCount: copiedPaths.length
              });
            }
          } catch (cleanupError) {
            this.logger?.error?.('message.forward.storage_cleanup.failed', {
              message: errorText(cleanupError),
              copiedCount: copiedPaths.length
            });
          }
        }
        return Err(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }
}
