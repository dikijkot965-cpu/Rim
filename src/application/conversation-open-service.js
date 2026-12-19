import { Ok, Err } from '../core/result.js';

/**
 * Modular conversation open path: resolve → commit → shell → messages → subscribe.
 * Replaces the legacy openConversation body when bound as the coordinator opener.
 */
export class ConversationOpenService {
  constructor({
    getUser,
    getConversations,
    setConversations,
    resolveConversation,
    beginNavigation,
    isNavigationCurrent,
    commitSelection,
    shell,
    loadMessages,
    subscribeMessages,
    markRead,
    cancelReply,
    notify,
    trackOpen,
    renderConversationList,
    documentRef = globalThis.document,
    logger = null
  } = {}) {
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
    this.notify = notify || (() => {});
    this.trackOpen = trackOpen || (async () => {});
    this.renderConversationList = renderConversationList;
    this.document = documentRef;
    this.logger = logger;
  }

  async open(id) {
    const user = this.getUser?.();
    const host = this.document?.getElementById?.('chatWindow');
    if (!id || !user?.id || !host) {
      this.notify('Не удалось открыть чат: отсутствует идентификатор переписки или сессия.');
      return Err(new Error('open.preconditions'));
    }

    const token = this.beginNavigation?.(id) || null;
    const userId = String(user.id);
    const isCurrent = () => (!token || !this.isNavigationCurrent || this.isNavigationCurrent(token))
      && String(this.getUser?.()?.id ?? '') === userId;

    try {
      let list = this.getConversations?.() || [];
      let chat = list.find(c => String(c.id) === String(id));

      if (!chat && this.resolveConversation) {
        const resolved = await this.resolveConversation(id, user.id);
        if (!isCurrent()) return Ok({ cancelled: true, stale: true });
        chat = resolved;
        if (chat) {
          const next = [chat, ...list.filter(c => String(c.id) !== String(chat.id))];
          this.setConversations?.(next);
        }
      }

      if (!chat) {
        throw new Error('Переписка не найдена или у аккаунта нет доступа.');
      }

      if (!isCurrent()) {
        return Ok({ cancelled: true, stale: true });
      }

      try { this.cancelReply?.(); } catch (error) {
        this.logger?.warn?.('chat.open.reply_cleanup.failed', { conversationId: id, message: error?.message || String(error) });
      }

      if (!isCurrent()) return Ok({ cancelled: true, stale: true });
      if (token) {
        const committed = this.commitSelection?.(token, chat);
        if (committed === false) return Ok({ cancelled: true, stale: true });
      }

      // Complete the visible shell synchronously at selection time. Waiting
      // until after history loading left legacy header actions in place during
      // slow requests and repeated the same shell/list work a second time.
      try {
        if (typeof this.shell?.applyAfterSelection === 'function') {
          this.shell.applyAfterSelection(chat, { isCurrent, renderList: false });
        } else {
          this.shell?.paintProvisionalHeader?.(chat);
          this.shell?.openMobileShell?.();
          this.shell?.ensureDirectHeaderActions?.();
          this.shell?.ensureGroupSettingsButton?.(chat);
          if (chat.type === 'group' && chat.avatar_path) {
            try { void this.shell?.applyGroupAvatar?.(chat, { isCurrent }); } catch { /* optional */ }
          }
        }
      } catch (error) {
        // Decoration must not strand navigation after the active conversation
        // has already been committed. Preserve the minimum usable chat shell.
        this.logger?.warn?.('chat.open.shell_setup.failed', { conversationId: id, message: error?.message || String(error) });
        try { this.shell?.paintProvisionalHeader?.(chat); } catch { /* best effort */ }
        try { this.shell?.openMobileShell?.(); } catch { /* best effort */ }
      }
      try { this.renderConversationList?.(); } catch (error) {
        this.logger?.warn?.('chat.open.list_refresh.failed', { conversationId: id, message: error?.message || String(error) });
      }

      if (typeof this.loadMessages === 'function') {
        await this.loadMessages(chat);
      }
      if (!isCurrent()) return Ok({ cancelled: true, stale: true });

      try { await this.subscribeMessages?.({ force: true }); } catch (error) {
        this.logger?.warn?.('chat.open.realtime_subscribe.failed', { conversationId: id, message: error?.message || String(error) });
      }
      try { await this.markRead?.(); } catch (error) {
        this.logger?.warn?.('chat.open.mark_read.failed', { conversationId: id, message: error?.message || String(error) });
      }
      if (!isCurrent()) return Ok({ cancelled: true, stale: true });

      try {
        await this.trackOpen?.({ conversation_id: id, type: chat.type });
      } catch { /* analytics optional */ }

      if (!isCurrent()) return Ok({ cancelled: true, stale: true });
      return Ok({ conversation: chat });
    } catch (error) {
      this.logger?.error?.('chat.open.modular.failed', error, { conversationId: id });
      this.notify(`Не удалось открыть чат: ${error?.message || error}`);
      return Err(error);
    }
  }
}
