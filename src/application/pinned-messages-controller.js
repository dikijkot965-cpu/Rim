import { Err, Ok } from '../core/result.js';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch]);
}

/**
 * Owns the pinned-messages modal for the active conversation.
 * Loads message_pins for the current user, renders the existing modal
 * markup, and supports unpin + jump-to-message via legacy window hooks.
 */
export class PinnedMessagesController {
  constructor({
    client,
    getUser,
    getActiveConversation = () => null,
    notify = () => {},
    featureError = null,
    showModal = null,
    windowRef = globalThis.window,
    documentRef = globalThis.document,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getActiveConversation = getActiveConversation;
    this.notify = notify;
    this.featureError = featureError || ((msg, err) => {
      this.notify?.(msg);
      this.logger?.warn?.('pinned.featureError', { msg, error: err?.message || err });
    });
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.window = windowRef;
    this.document = documentRef;
    this.logger = logger;
    this.compactRefreshAt = 0;
    this.compactConversationId = null;
    this.compactMessageId = null;
    this.compactLoading = false;
    this.handleModalAction = event => {
      const button = event.target?.closest?.('[data-rim-pinned-action]');
      if (!button) return;
      const action = button.dataset?.rimPinnedAction;
      const messageId = button.dataset?.messageId || '';
      if (action === 'jump') this.window?.jumpToMessage?.(messageId, button.dataset.conversationId || this.getActiveConversation?.()?.id, button.dataset.createdAt || null);
      else if (action === 'unpin') { this.window?.unpinMessage?.(messageId); this.window?.openPinnedMessages?.(); }
      else if (action === 'close') this.window?.closeModal?.();
    };
  }

  #show(html) {
    this.showModal(html);
    const root = this.window?.document?.getElementById?.('modalRoot');
    root?.addEventListener?.('click', this.handleModalAction);
  }

  async renderCompactBanner({ force = false } = {}) {
    const conversation = this.getActiveConversation?.();
    const user = this.getUser?.();
    const messagesNode = this.document?.getElementById?.('messages');
    if (!conversation?.id || !user?.id || !messagesNode?.parentNode) return Err(new Error('Нет контейнера для закреплённого сообщения.'));
    const conversationId = String(conversation.id);
    const now = Date.now();
    if (this.compactLoading || (!force && this.compactConversationId === conversationId && now - this.compactRefreshAt < 5000)) {
      return Ok({ skipped: true });
    }
    this.compactLoading = true;
    this.compactConversationId = conversationId;
    this.compactRefreshAt = now;
    try {
      const { data, error } = await this.client
        .from('message_pins')
        .select('message_id,chat_messages(body,sticker_id,created_at)')
        .eq('user_id', user.id)
        .eq('conversation_id', conversation.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) return Err(error);
      if (String(this.getActiveConversation?.()?.id || '') !== conversationId) return Ok({ stale: true });
      const previous = this.document?.getElementById?.('rimPinnedMessageBanner');
      if (!data?.message_id) {
        previous?.remove?.();
        this.compactMessageId = null;
        return Ok({ visible: false });
      }
      const messageId = String(data.message_id);
      const preview = String(data.chat_messages?.body || data.chat_messages?.sticker_id || 'Вложение').replace(/\s+/g, ' ').trim().slice(0, 180);
      if (previous && this.compactMessageId === messageId) {
        const text = previous.querySelector?.('[data-rim-pinned-preview]');
        if (text) text.textContent = preview;
        return Ok({ visible: true, messageId, unchanged: true });
      }
      const button = this.document.createElement('button');
      button.type = 'button';
      button.id = 'rimPinnedMessageBanner';
      button.className = 'rim-pinned-message-banner';
      button.setAttribute('aria-label', 'Перейти к закреплённому сообщению');
      const icon = this.document.createElement('span');
      icon.className = 'rim-pinned-message-icon';
      icon.textContent = '📌';
      const copy = this.document.createElement('span');
      copy.className = 'rim-pinned-message-copy';
      const title = this.document.createElement('b');
      title.textContent = 'Закреплённое сообщение';
      const body = this.document.createElement('span');
      body.dataset.rimPinnedPreview = '1';
      body.textContent = preview;
      copy.append(title, body);
      const arrow = this.document.createElement('span');
      arrow.className = 'rim-pinned-message-arrow';
      arrow.textContent = '›';
      button.append(icon, copy, arrow);
      button.addEventListener('click', () => this.window?.jumpToMessage?.(messageId, conversationId, data.chat_messages?.created_at || null));
      previous?.remove?.();
      messagesNode.parentNode.insertBefore(button, messagesNode);
      this.compactMessageId = messageId;
      return Ok({ visible: true, messageId });
    } catch (error) {
      this.logger?.warn?.('pinned.compact_banner.failed', { conversationId, message: error?.message || String(error) });
      return Err(error);
    } finally {
      this.compactLoading = false;
    }
  }

  async open() {
    const conversation = this.getActiveConversation?.();
    const user = this.getUser?.();
    if (!conversation?.id) return Err(new Error('Нет активного чата.'));
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));

    const { data, error } = await this.client
      .from('message_pins')
      .select('message_id,created_at,chat_messages(id,body,sticker_id,created_at)')
      .eq('user_id', user.id)
      .eq('conversation_id', conversation.id)
      .order('created_at', { ascending: false });

    if (error) {
      this.featureError('Не удалось загрузить закреплённое', error);
      return Err(error);
    }

    const html = (data || []).map(x => {
      const body = x.chat_messages?.body || x.chat_messages?.sticker_id || 'Вложение';
      const messageId = escapeHtml(x.message_id);
      return `<div class="feature-comment"><div>${escapeHtml(body)}</div><div class="feature-actions"><button class="action-btn" type="button" data-rim-pinned-action="jump" data-message-id="${messageId}" data-conversation-id="${escapeHtml(conversation.id)}" data-created-at="${escapeHtml(x.chat_messages?.created_at || '')}">Перейти</button><button class="action-btn danger-btn" type="button" data-rim-pinned-action="unpin" data-message-id="${messageId}">Убрать</button></div></div>`;
    }).join('');

    this.#show(
      `<h2 class="modal-title">📌 Закреплённые сообщения</h2>${html || '<div class="empty-state">Нет закреплённых сообщений.</div>'}<button class="primary-btn" style="width:100%" type="button" data-rim-pinned-action="close">Закрыть</button>`
    );

    this.logger?.info?.('pinnedMessages.opened', {
      conversationId: conversation.id,
      count: (data || []).length
    });
    return Ok({ conversationId: conversation.id, count: (data || []).length });
  }
}
