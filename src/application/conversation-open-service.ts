import { Ok, Err } from '../core/result.js';

export interface OpenConversationUser { readonly id: string | number }
export interface OpenConversationRecord {
  readonly id: string | number;
  readonly type?: string;
  readonly avatar_path?: string | null;
  readonly [key: string]: unknown;
}
export interface OpenNavigationToken { readonly [key: string]: unknown }
export interface OpenConversationShell {
  applyAfterSelection?(conversation: OpenConversationRecord, options: { isCurrent: () => boolean; renderList: false }): unknown;
  paintProvisionalHeader?(conversation: OpenConversationRecord): unknown;
  openMobileShell?(): unknown;
  ensureDirectHeaderActions?(): unknown;
  ensureGroupSettingsButton?(conversation: OpenConversationRecord): unknown;
  applyGroupAvatar?(conversation: OpenConversationRecord, options: { isCurrent: () => boolean }): unknown;
}
export interface ConversationOpenLogger {
  warn?(event: string, context?: Record<string, unknown>): void;
  error?(event: string, error: unknown, context?: Record<string, unknown>): void;
}
export interface ConversationOpenServiceOptions {
  readonly getUser?: () => OpenConversationUser | null | undefined;
  readonly getConversations?: () => readonly OpenConversationRecord[] | null | undefined;
  readonly setConversations?: (rows: OpenConversationRecord[]) => void;
  readonly resolveConversation?: (id: string | number, userId: string | number) => Promise<OpenConversationRecord | null> | OpenConversationRecord | null;
  readonly beginNavigation?: (id: string | number) => unknown;
  readonly isNavigationCurrent?: (token: unknown) => boolean;
  readonly commitSelection?: (token: unknown, conversation: OpenConversationRecord) => boolean | void;
  readonly shell?: OpenConversationShell | null;
  readonly loadMessages?: (conversation: OpenConversationRecord) => Promise<unknown> | unknown;
  readonly subscribeMessages?: (options: { readonly force: true }) => Promise<unknown> | unknown;
  readonly markRead?: () => Promise<unknown> | unknown;
  readonly cancelReply?: () => unknown;
  readonly notify?: (message: string) => unknown;
  readonly trackOpen?: (payload: { readonly conversation_id: string | number; readonly type?: string }) => Promise<unknown> | unknown;
  readonly renderConversationList?: () => unknown;
  readonly documentRef?: Pick<Document, 'getElementById'> | null;
  readonly logger?: ConversationOpenLogger | null;
}
export type ConversationOpenOutcome =
  | { readonly conversation: OpenConversationRecord }
  | { readonly cancelled: true; readonly stale: true };
export type ConversationOpenResult =
  | { readonly ok: true; readonly value: ConversationOpenOutcome }
  | { readonly ok: false; readonly error: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function hasIdentifier(value: unknown): value is string | number {
  return (typeof value === 'string' || typeof value === 'number') && String(value).trim() !== '';
}
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (typeof value === 'object' || typeof value === 'function')
    && value !== null && typeof (value as { then?: unknown }).then === 'function';
}

/**
 * Modular conversation open path: resolve → commit → shell → messages → subscribe.
 * Every asynchronous side effect is fenced by the navigation token and account identity.
 */
export class ConversationOpenService {
  declare getUser: ConversationOpenServiceOptions['getUser'];
  declare getConversations: () => readonly OpenConversationRecord[] | null | undefined;
  declare setConversations: (rows: OpenConversationRecord[]) => void;
  declare resolveConversation: ConversationOpenServiceOptions['resolveConversation'];
  declare beginNavigation: ConversationOpenServiceOptions['beginNavigation'];
  declare isNavigationCurrent: ConversationOpenServiceOptions['isNavigationCurrent'];
  declare commitSelection: ConversationOpenServiceOptions['commitSelection'];
  declare shell: OpenConversationShell | null | undefined;
  declare loadMessages: ConversationOpenServiceOptions['loadMessages'];
  declare subscribeMessages: ConversationOpenServiceOptions['subscribeMessages'];
  declare markRead: ConversationOpenServiceOptions['markRead'];
  declare cancelReply: ConversationOpenServiceOptions['cancelReply'];
  declare notify: (message: string) => void;
  declare trackOpen: ConversationOpenServiceOptions['trackOpen'];
  declare renderConversationList: ConversationOpenServiceOptions['renderConversationList'];
  declare document: ConversationOpenServiceOptions['documentRef'];
  declare logger: ConversationOpenLogger | null | undefined;

  constructor({
    getUser, getConversations, setConversations, resolveConversation, beginNavigation,
    isNavigationCurrent, commitSelection, shell, loadMessages, subscribeMessages,
    markRead, cancelReply, notify, trackOpen, renderConversationList,
    documentRef = globalThis.document, logger = null
  }: ConversationOpenServiceOptions = {}) {
    this.getUser = getUser;
    this.getConversations = getConversations || (() => []);
    this.setConversations = setConversations || (() => {});
    this.resolveConversation = resolveConversation;
    this.beginNavigation = beginNavigation;
    this.isNavigationCurrent = isNavigationCurrent;
    this.commitSelection = commitSelection;
    this.shell = shell;
    this.loadMessages = loadMessages;
    this.subscribeMessages = subscribeMessages;
    this.markRead = markRead;
    this.cancelReply = cancelReply;
    this.notify = message => {
      try { notify?.(message); } catch { /* notifications must not replace the operation result */ }
    };
    this.trackOpen = trackOpen;
    this.renderConversationList = renderConversationList;
    this.document = documentRef;
    this.logger = logger;
  }

  #stale(): ConversationOpenResult {
    return Ok({ cancelled: true, stale: true });
  }

  #isCurrent(token: unknown, userId: string): boolean {
    try {
      return (!token || !this.isNavigationCurrent || this.isNavigationCurrent(token))
        && String(this.getUser?.()?.id ?? '') === userId;
    } catch {
      return false;
    }
  }

  #warn(event: string, context: Record<string, unknown>): void {
    try { this.logger?.warn?.(event, context); } catch { /* logging is non-critical */ }
  }

  async open(id: string | number): Promise<ConversationOpenResult> {
    let userId = '';
    let token: unknown = null;
    const isCurrent = () => Boolean(userId) && this.#isCurrent(token, userId);

    try {
      const user = this.getUser?.();
      const host = this.document?.getElementById?.('chatWindow');
      if (!user || !hasIdentifier(id) || !hasIdentifier(user.id) || !host) {
        this.notify('Не удалось открыть чат: отсутствует идентификатор переписки или сессия.');
        return Err(new Error('open.preconditions'));
      }
      userId = String(user.id);
      token = this.beginNavigation?.(id) ?? null;

      const listValue = this.getConversations?.() ?? [];
      if (!Array.isArray(listValue)) throw new TypeError('Conversation list adapter must return an array.');
      const list = [...listValue];
      let chat = list.find(row => isRecord(row) && hasIdentifier(row.id) && String(row.id) === String(id)) as OpenConversationRecord | undefined;

      if (!chat && this.resolveConversation) {
        const resolved: unknown = await this.resolveConversation(id, user.id);
        if (!isCurrent()) return this.#stale();
        if (resolved !== null && resolved !== undefined) {
          if (!isRecord(resolved) || !hasIdentifier(resolved.id) || String(resolved.id) !== String(id)) {
            throw new Error('Conversation resolver returned a mismatched or invalid conversation.');
          }
          chat = resolved as OpenConversationRecord;
          const next = [chat, ...list.filter(row => String(row.id) !== String(chat!.id))];
          this.setConversations(next);
        }
      }

      if (!chat) throw new Error('Переписка не найдена или у аккаунта нет доступа.');
      if (!isCurrent()) return this.#stale();

      try { this.cancelReply?.(); }
      catch (error) {
        this.#warn('chat.open.reply_cleanup.failed', { conversationId: id, message: errorMessage(error) });
      }
      if (!isCurrent()) return this.#stale();

      if (token !== null && token !== undefined) {
        if (!this.commitSelection) throw new Error('Navigation token cannot be committed: commitSelection adapter is missing.');
        if (this.commitSelection(token, chat) === false) return this.#stale();
      }

      try {
        if (typeof this.shell?.applyAfterSelection === 'function') {
          const result = this.shell.applyAfterSelection(chat, { isCurrent, renderList: false });
          if (isThenable(result)) Promise.resolve(result).catch(error => this.#warn('chat.open.shell_setup.failed', { conversationId: id, message: errorMessage(error) }));
        } else {
          this.shell?.paintProvisionalHeader?.(chat);
          this.shell?.openMobileShell?.();
          this.shell?.ensureDirectHeaderActions?.();
          this.shell?.ensureGroupSettingsButton?.(chat);
          if (chat.type === 'group' && chat.avatar_path) {
            const avatar = this.shell?.applyGroupAvatar?.(chat, { isCurrent });
            if (isThenable(avatar)) Promise.resolve(avatar).catch(error => this.#warn('chat.open.group_avatar.failed', { conversationId: id, message: errorMessage(error) }));
          }
        }
      } catch (error) {
        this.#warn('chat.open.shell_setup.failed', { conversationId: id, message: errorMessage(error) });
        try { this.shell?.paintProvisionalHeader?.(chat); } catch { /* minimum shell fallback */ }
        try { this.shell?.openMobileShell?.(); } catch { /* minimum shell fallback */ }
      }
      try {
        const rendered = this.renderConversationList?.();
        if (isThenable(rendered)) Promise.resolve(rendered).catch(error => this.#warn('chat.open.list_refresh.failed', { conversationId: id, message: errorMessage(error) }));
      } catch (error) {
        this.#warn('chat.open.list_refresh.failed', { conversationId: id, message: errorMessage(error) });
      }

      if (typeof this.loadMessages !== 'function') throw new Error('Модуль истории сообщений не подключён.');
      await this.loadMessages(chat);
      if (!isCurrent()) return this.#stale();

      try { await this.subscribeMessages?.({ force: true }); }
      catch (error) { this.#warn('chat.open.realtime_subscribe.failed', { conversationId: id, message: errorMessage(error) }); }
      if (!isCurrent()) return this.#stale();

      try { await this.markRead?.(); }
      catch (error) { this.#warn('chat.open.mark_read.failed', { conversationId: id, message: errorMessage(error) }); }
      if (!isCurrent()) return this.#stale();

      try { await this.trackOpen?.({ conversation_id: id, type: chat.type }); }
      catch { /* analytics is optional */ }
      if (!isCurrent()) return this.#stale();

      return Ok({ conversation: chat });
    } catch (error) {
      if (userId && !isCurrent()) return this.#stale();
      try { this.logger?.error?.('chat.open.modular.failed', error, { conversationId: id }); } catch { /* logging is non-critical */ }
      this.notify(`Не удалось открыть чат: ${errorMessage(error)}`);
      return Err(error);
    }
  }
}
