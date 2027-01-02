import { Err, Ok } from '../core/result.js';

import type { Result } from '../core/result.js';

export interface PinnedUser { readonly id: string | number }
export interface PinnedConversation { readonly id?: string | number | null }
export interface PinnedQueryResult { readonly data: unknown; readonly error: Error | null }
export interface PinnedQuery extends PromiseLike<PinnedQueryResult> {
  select(columns?: string): PinnedQuery;
  eq(column: string, value: unknown): PinnedQuery;
  order(column: string, options?: { readonly ascending?: boolean }): PinnedQuery;
  limit(count: number): PinnedQuery;
  maybeSingle(): Promise<PinnedQueryResult>;
}
export interface PinnedClient { from(table: string): PinnedQuery }
export interface PinnedWindow {
  readonly document?: Document;
  showModal?: (html: string) => void;
  closeModal?: () => void;
  jumpToMessage?: (messageId: string, conversationId: string | number | undefined, createdAt: string | null) => void;
  unpinMessage?: (messageId: string) => unknown | Promise<unknown>;
  openPinnedMessages?: () => unknown | Promise<unknown>;
}
export interface PinnedLogger {
  warn?: (event: string, context?: Record<string, unknown>) => void;
  info?: (event: string, context?: Record<string, unknown>) => void;
}
export interface PinnedMessagesControllerOptions {
  readonly client?: PinnedClient;
  readonly getUser?: () => PinnedUser | null | undefined;
  readonly getActiveConversation?: () => PinnedConversation | null | undefined;
  readonly notify?: (message: string) => void;
  readonly featureError?: ((message: string, error: unknown) => void) | null;
  readonly showModal?: ((html: string) => void) | null;
  readonly windowRef?: Window | PinnedWindow;
  readonly documentRef?: Document;
  readonly logger?: PinnedLogger | null;
  readonly unpinMessage?: (messageId: string) => Promise<{ readonly ok: boolean; readonly error?: unknown }> | { readonly ok: boolean; readonly error?: unknown };
}
export type PinnedResult<T> = Result<T, Error>;
export type PinnedCompactResult =
  | { readonly skipped: true }
  | { readonly stale: true }
  | { readonly visible: false }
  | { readonly visible: true; readonly messageId: string; readonly unchanged?: boolean };
export type PinnedOpenResult =
  | { readonly stale: true }
  | { readonly conversationId: string | number; readonly count: number };
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
function isIdentifier(value: unknown): value is string | number {
  return typeof value === 'string' || typeof value === 'number';
}
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}


function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch] || ch);
}

/**
 * Owns the pinned-messages modal for the active conversation.
 * Loads message_pins for the current user, renders the existing modal
 * markup, and supports unpin + jump-to-message via legacy window hooks.
 */
export class PinnedMessagesController {

  declare client: PinnedClient | undefined;
  declare getUser: PinnedMessagesControllerOptions['getUser'];
  declare getActiveConversation: () => PinnedConversation | null | undefined;
  declare notify: (message: string) => void;
  declare featureError: (message: string, error: unknown) => void;
  declare showModal: (html: string) => void;
  declare window: PinnedWindow | undefined;
  declare document: Document | undefined;
  declare logger: PinnedLogger | null;
  declare compactRefreshAt: number;
  declare compactConversationId: string | null;
  declare compactMessageId: string | null;
  declare compactLoading: boolean;
  declare boundModalRoot: HTMLElement | null;
  declare handleModalAction: (event: Event) => void | Promise<void>;
  declare unpinMessage: PinnedMessagesControllerOptions['unpinMessage'];

  constructor({
    client,
    getUser,
    getActiveConversation = () => null,
    notify = () => {},
    featureError = null,
    showModal = null,
    windowRef = globalThis.window,
    documentRef = globalThis.document,
    logger = null,
    unpinMessage = undefined
  }: PinnedMessagesControllerOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getActiveConversation = getActiveConversation;
    this.notify = notify;
    this.featureError = featureError || ((msg, err) => {
      this.notify?.(msg);
      this.logger?.warn?.('pinned.featureError', { msg, error: errorText(err) });
    });
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.window = windowRef as PinnedWindow | undefined;
    this.document = documentRef;
    this.logger = logger;
    this.unpinMessage = unpinMessage;
    this.compactRefreshAt = 0;
    this.compactConversationId = null;
    this.compactMessageId = null;
    this.compactLoading = false;
    this.boundModalRoot = null;
    this.handleModalAction = async event => {
      const target = event.target as (EventTarget & { closest?: (selector: string) => Element | null }) | null;
      const button = target?.closest?.('[data-rim-pinned-action]') as HTMLElement | null;
      if (!button) return;
      const action = button.dataset?.rimPinnedAction;
      const messageId = button.dataset?.messageId || '';
      if (action === 'jump') this.window?.jumpToMessage?.(messageId, button.dataset.conversationId || this.getActiveConversation?.()?.id || undefined, button.dataset.createdAt || null);
      else if (action === 'unpin') {
        if (this.unpinMessage) {
          try {
            const result = await this.unpinMessage(messageId);
            if (result?.ok) await this.open();
          } catch (error) {
            this.logger?.warn?.('pinned.unpin.failed', { messageId, message: errorText(error) });
            this.notify?.('Не удалось убрать закреплённое сообщение.');
          }
        } else {
          this.window?.unpinMessage?.(messageId);
          this.window?.openPinnedMessages?.();
        }
      }
      else if (action === 'close') { this.#detachModalListeners(); this.window?.closeModal?.(); }
    };
  }

  #detachModalListeners(): void {
    const root = this.boundModalRoot;
    if (!root) return;
    root.removeEventListener?.('click', this.handleModalAction);
    this.boundModalRoot = null;
  }

  dispose(): void {
    this.#detachModalListeners();
  }

  #show(html: string): void {
    this.showModal(html);
    const root = this.document?.getElementById?.('modalRoot') || this.window?.document?.getElementById?.('modalRoot');
    if (this.boundModalRoot && this.boundModalRoot !== root) this.#detachModalListeners();
    if (!root) return;
    root.removeEventListener?.('click', this.handleModalAction);
    root.addEventListener?.('click', this.handleModalAction);
    this.boundModalRoot = root;
  }

  async renderCompactBanner({ force = false }: { readonly force?: boolean } = {}): Promise<PinnedResult<PinnedCompactResult>> {
    const conversation = this.getActiveConversation?.();
    const user = this.getUser?.();
    const documentRef = this.document;
    if (!conversation?.id || !user?.id || !documentRef) return Err(new Error('Нет контейнера для закреплённого сообщения.'));
    const messagesNode = documentRef.getElementById('messages');
    if (!messagesNode?.parentNode) return Err(new Error('Нет контейнера для закреплённого сообщения.'));
    const client = this.client;
    if (!client) return Err(new Error('Сервис закреплённых сообщений недоступен.'));
    const conversationId = String(conversation.id);
    const userId = String(user.id);
    const isCurrent = () => String(this.getActiveConversation?.()?.id || '') === conversationId
      && String(this.getUser?.()?.id || '') === userId;
    const now = Date.now();
    if (this.compactLoading || (!force && this.compactConversationId === conversationId && now - this.compactRefreshAt < 5000)) {
      return Ok({ skipped: true });
    }
    this.compactLoading = true;
    this.compactConversationId = conversationId;
    this.compactRefreshAt = now;
    try {
      const { data, error } = await client
        .from('message_pins')
        .select('message_id,chat_messages(body,sticker_id,created_at)')
        .eq('user_id', user.id)
        .eq('conversation_id', conversation.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) return Err(error);
      if (!isCurrent()) return Ok({ stale: true });
      const pin = isRecord(data) ? data : null;
      const previous = documentRef.getElementById('rimPinnedMessageBanner');
      if (!pin || !isIdentifier(pin.message_id)) {
        previous?.remove?.();
        this.compactMessageId = null;
        return Ok({ visible: false });
      }
      const messageId = String(pin.message_id);
      const chatMessage = isRecord(pin.chat_messages) ? pin.chat_messages : null;
      const preview = String(chatMessage?.body || chatMessage?.sticker_id || 'Вложение').replace(/\s+/g, ' ').trim().slice(0, 180);
      if (previous && this.compactMessageId === messageId) {
        const text = previous.querySelector?.('[data-rim-pinned-preview]');
        if (text) text.textContent = preview;
        return Ok({ visible: true, messageId, unchanged: true });
      }
      const button = documentRef.createElement('button');
      button.type = 'button';
      button.id = 'rimPinnedMessageBanner';
      button.className = 'rim-pinned-message-banner';
      button.setAttribute('aria-label', 'Перейти к закреплённому сообщению');
      const icon = documentRef.createElement('span');
      icon.className = 'rim-pinned-message-icon';
      icon.textContent = '📌';
      const copy = documentRef.createElement('span');
      copy.className = 'rim-pinned-message-copy';
      const title = documentRef.createElement('b');
      title.textContent = 'Закреплённое сообщение';
      const body = documentRef.createElement('span');
      body.dataset.rimPinnedPreview = '1';
      body.textContent = preview;
      copy.append(title, body);
      const arrow = documentRef.createElement('span');
      arrow.className = 'rim-pinned-message-arrow';
      arrow.textContent = '›';
      button.append(icon, copy, arrow);
      const createdAt = typeof chatMessage?.created_at === 'string' ? chatMessage.created_at : null;
      button.addEventListener('click', () => this.window?.jumpToMessage?.(messageId, conversationId, createdAt));
      previous?.remove?.();
      messagesNode.parentNode.insertBefore(button, messagesNode);
      this.compactMessageId = messageId;
      return Ok({ visible: true, messageId });
    } catch (error) {
      const normalized = error instanceof Error ? error : new Error(String(error));
      this.logger?.warn?.('pinned.compact_banner.failed', { conversationId, message: normalized.message });
      return Err(normalized);
    } finally {
      this.compactLoading = false;
    }
  }

  async open(): Promise<PinnedResult<PinnedOpenResult>> {
    const conversation = this.getActiveConversation?.();
    const user = this.getUser?.();
    if (!conversation?.id) return Err(new Error('Нет активного чата.'));
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    const client = this.client;
    if (!client) return Err(new Error('Сервис закреплённых сообщений недоступен.'));
    const conversationId = String(conversation.id);
    const userId = String(user.id);
    const isCurrent = () => String(this.getActiveConversation?.()?.id || '') === conversationId
      && String(this.getUser?.()?.id || '') === userId;
    try {
      const { data, error } = await client
        .from('message_pins')
        .select('message_id,created_at,chat_messages(id,body,sticker_id,created_at)')
        .eq('user_id', user.id)
        .eq('conversation_id', conversation.id)
        .order('created_at', { ascending: false });
      if (error) {
        this.featureError('Не удалось загрузить закреплённое', error);
        return Err(error);
      }
      if (!isCurrent()) return Ok({ stale: true });
      const rows = Array.isArray(data) ? data.filter(isRecord) : [];
      const html = rows.map(x => {
        const chatMessage = isRecord(x.chat_messages) ? x.chat_messages : null;
        const body = chatMessage?.body || chatMessage?.sticker_id || 'Вложение';
        const messageId = escapeHtml(x.message_id);
        return `<div class="feature-comment"><div>${escapeHtml(body)}</div><div class="feature-actions"><button class="action-btn" type="button" data-rim-pinned-action="jump" data-message-id="${messageId}" data-conversation-id="${escapeHtml(conversation.id)}" data-created-at="${escapeHtml(chatMessage?.created_at || '')}">Перейти</button><button class="action-btn danger-btn" type="button" data-rim-pinned-action="unpin" data-message-id="${messageId}">Убрать</button></div></div>`;
      }).join('');
      this.#show(
        `<h2 class="modal-title">📌 Закреплённые сообщения</h2>${html || '<div class="empty-state">Нет закреплённых сообщений.</div>'}<button class="primary-btn" style="width:100%" type="button" data-rim-pinned-action="close">Закрыть</button>`
      );
      this.logger?.info?.('pinnedMessages.opened', { conversationId: conversation.id, count: rows.length });
      return Ok({ conversationId: conversation.id, count: rows.length });
    } catch (error) {
      const normalized = error instanceof Error ? error : new Error(String(error));
      this.featureError('Не удалось загрузить закреплённое', normalized);
      return Err(normalized);
    }
  }
}
