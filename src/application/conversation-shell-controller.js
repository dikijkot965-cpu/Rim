/**
 * Owns chat window shell chrome after a conversation is selected:
 * mobile layout classes, provisional header text, group settings button,
 * and optional group avatar image.
 * Does not own message loading or peer profile resolution.
 */
export class ConversationShellController {
  constructor({
    client,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    this.client = client;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.avatarSequence = 0;
    this.disposed = false;
    this.activeConversation = null;
    this.longPressTimer = null;
    this.longPressTriggered = false;
    this.headerPointerOrigin = null;
    this.header = this.document?.querySelector?.('#chatWindow .chat-head') || null;
    this.headerPointerDownHandler = event => {
      if (event.isPrimary === false || (event.button != null && event.button !== 0)) return;
      if (event.target?.closest?.('button,a,input,textarea,select,[role="button"]')) return;
      if (!this.activeConversation || this.activeConversation.id == null) return;
      this.longPressTriggered = false;
      this.clearLongPress();
      this.headerPointerOrigin = { x: Number(event.clientX) || 0, y: Number(event.clientY) || 0 };
      const conversationId = String(this.activeConversation.id);
      this.longPressTimer = setTimeout(() => {
        this.longPressTimer = null;
        if (this.disposed || String(this.activeConversation?.id ?? '') !== conversationId) return;
        this.longPressTriggered = true;
        this.window?.rimSearchInConversation?.();
      }, 520);
    };
    this.headerPointerMoveHandler = event => {
      if (!this.headerPointerOrigin || this.longPressTimer == null) return;
      const dx = (Number(event.clientX) || 0) - this.headerPointerOrigin.x;
      const dy = (Number(event.clientY) || 0) - this.headerPointerOrigin.y;
      if ((dx * dx) + (dy * dy) > 100) {
        this.clearLongPress();
        this.headerPointerOrigin = null;
      }
    };
    this.headerPointerEndHandler = () => {
      this.clearLongPress();
      this.headerPointerOrigin = null;
    };
    this.headerPointerCancelHandler = () => {
      this.clearLongPress();
      this.headerPointerOrigin = null;
    };
    this.headerClickHandler = event => {
      if (this.longPressTriggered) {
        this.longPressTriggered = false;
        event.preventDefault?.();
        event.stopPropagation?.();
        return;
      }
      if (this.activeConversation?.type !== 'direct') return;
      // The whole identity/header surface is a profile target, not only the
      // avatar and title. Keep actual controls (search, call, overflow, back)
      // isolated so a tap on them never opens the profile.
      if (event.target?.closest?.('button,a,input,textarea,select,[data-rim-header-action]')) return;
      const peer = this.activeConversation.other_profile || this.activeConversation.peer_profile || this.activeConversation.other_user || null;
      const userId = peer?.id || this.activeConversation.peer_user_id || this.activeConversation.other_user_id;
      if (userId) this.window?.openUserProfile?.(String(userId));
    };
    this.headerKeydownHandler = event => {
      if (!['Enter', ' '].includes(event.key)) return;
      const target = event.target?.closest?.('#chatHeadAvatar, #chatHeadName')
        || (['chatHeadAvatar', 'chatHeadName'].includes(event.target?.id) ? event.target : null);
      if (!target || this.activeConversation?.type !== 'direct') return;
      event.preventDefault?.();
      this.headerClickHandler(event);
    };
    this.headerContextMenuHandler = event => {
      if (this.longPressTriggered) event.preventDefault?.();
    };
    this.header?.addEventListener?.('pointerdown', this.headerPointerDownHandler);
    this.header?.addEventListener?.('pointerup', this.headerPointerEndHandler);
    this.header?.addEventListener?.('pointermove', this.headerPointerMoveHandler);
    this.header?.addEventListener?.('pointerleave', this.headerPointerEndHandler);
    this.header?.addEventListener?.('pointercancel', this.headerPointerCancelHandler);
    this.header?.addEventListener?.('click', this.headerClickHandler);
    this.header?.addEventListener?.('keydown', this.headerKeydownHandler);
    this.header?.addEventListener?.('contextmenu', this.headerContextMenuHandler);
  }

  clearLongPress() {
    if (this.longPressTimer != null) clearTimeout(this.longPressTimer);
    this.longPressTimer = null;
  }

  getEl(id) {
    return this.document?.getElementById?.(id) || null;
  }

  paintProvisionalHeader(conversation) {
    if (this.disposed || !conversation) return;
    this.clearLongPress();
    this.headerPointerOrigin = null;
    this.longPressTriggered = false;
    this.activeConversation = conversation;
    const title = this.getEl('chatHeadName');
    const status = this.getEl('chatHeadStatus');
    const avatar = this.getEl('chatHeadAvatar');
    const isGroup = conversation.type === 'group';

    if (title) {
      title.onclick = null;
      if (title.style) title.style.cursor = conversation.type === 'direct' ? 'pointer' : '';
      title.setAttribute?.('role', conversation.type === 'direct' ? 'button' : 'heading');
      title.setAttribute?.('tabindex', conversation.type === 'direct' ? '0' : '-1');
      const peer = conversation.other_profile || conversation.peer_profile || conversation.other_user || null;
      const cachedName = peer?.display_name?.trim() || peer?.username?.trim() || '';
      const fallbackTitle = String(conversation.title || '').trim();
      const genericTitle = ['Личная переписка', 'Личные сообщения', 'Переписка'].includes(fallbackTitle);
      title.textContent = isGroup ? (fallbackTitle || 'Групповая беседа') : (cachedName || (!genericTitle ? fallbackTitle : '') || '\u00a0');
      title.setAttribute?.('aria-label', isGroup ? (fallbackTitle || 'Групповая беседа') : (cachedName || fallbackTitle || 'Личный чат'));
    }
    if (status) {
      // Never flash the legacy generic label while the peer profile is resolving.
      status.textContent = isGroup ? 'Групповая беседа' : '';
      status.hidden = !isGroup;
      status.setAttribute?.('aria-hidden', isGroup ? 'false' : 'true');
    }
    // Invalidate stale URL work, but retain the already painted avatar when
    // reopening the same conversation. Secret chats often finish profile/E2E
    // hydration later than ordinary DMs; clearing here caused a visible flash.
    this.avatarSequence += 1;
    if (avatar) {
      if (avatar.style) avatar.style.cursor = conversation.type === 'direct' ? 'pointer' : '';
      avatar.setAttribute?.('role', conversation.type === 'direct' ? 'button' : 'img');
      avatar.setAttribute?.('tabindex', conversation.type === 'direct' ? '0' : '-1');
      avatar.setAttribute?.('aria-label', conversation.type === 'direct' ? 'Открыть профиль собеседника' : 'Аватар переписки');
      const avatarScope = String(conversation.type || 'chat') + ':' + String(conversation.id || '');
      const sameConversationAvatar = avatar.dataset?.rimAvatarScope === avatarScope;
      if (!sameConversationAvatar) {
        avatar.replaceChildren?.();
        avatar.textContent = isGroup ? '♧' : '♙';
        if (avatar.dataset) {
          avatar.dataset.rimAvatarScope = avatarScope;
          avatar.dataset.rimAvatarPeerId = String(
            conversation.other_profile?.id || conversation.peer_profile?.id
            || conversation.other_user?.id || conversation.id || ''
          );
          delete avatar.dataset.rimAvatarSignature;
          delete avatar.dataset.rimAvatarReady;
          delete avatar.dataset.rimAvatarAppliedSignature;
          delete avatar.dataset.rimAvatarPendingSignature;
          delete avatar.dataset.rimAvatarPendingSequence;
        }
      }
    }
  }

  ensureDirectHeaderActions() {
    if (this.activeConversation?.type !== 'direct') return;
    const rail = this.getEl('rimChatHeadActionsRight');
    const legacyRail = this.getEl('rimChatHeadActionsLeft');
    if (!rail) return;

    const chatHead = rail.closest?.('.chat-head') || this.header;
    // Legacy bundles used several different IDs/classes for the pin shortcut.
    // Remove by semantics from the complete header so no stale variant survives.
    for (const button of chatHead?.querySelectorAll?.('button') || []) {
      const descriptor = [button.id, button.className, button.title, button.getAttribute?.('aria-label'), button.dataset?.action, button.dataset?.rimHeaderAction, button.textContent].join(' ');
      if (/(?:pinned|pushpin|(?:^|[\s_-])pin(?:$|[\s_-])|закреп|📌)/i.test(descriptor)) button.remove?.();
    }
    const more = this.getEl('rimChatMoreBtn');
    const search = this.getEl('rimChatSearchButton')
      || legacyRail?.querySelector?.('button[onclick="rimSearchInConversation()"]')
      || rail.querySelector?.('button[onclick="rimSearchInConversation()"]');

    if (more) more.hidden = false;
    // Search sits immediately before overflow at the far-right end of the header.
    // Remove obsolete information and pin shortcuts rather than leaving dead controls.
    if (search && more && search.parentNode !== rail) rail.insertBefore(search, more);
    if (search && more && search.nextSibling !== more) rail.insertBefore(search, more);
    legacyRail?.querySelector?.('button[onclick="openChatInfo()"], button[aria-label="Информация о переписке"], button[title="Информация о переписке"]')?.remove?.();
    legacyRail?.querySelectorAll?.('[data-rim-pinned-shortcut], .rim-pinned-shortcut, #pinnedShortcut')?.forEach?.(node => node.remove?.());
    legacyRail?.remove?.();

    const call = this.getEl('rimChatCallPlaceholder');
    if (call) {
      call.disabled = true;
      call.setAttribute?.('aria-disabled', 'true');
      call.title = 'Звонки скоро появятся';
      call.setAttribute?.('aria-label', 'Звонки пока недоступны');
    }
  }

  openMobileShell() {
    if (this.disposed) return;
    const app = this.getEl('app');
    const host = this.getEl('chatWindow');
    const sidebar = this.getEl('sidebar');
    // Enter full-bleed chat mode synchronously, before message history or
    // presence subscriptions finish loading. The old delayed focus toggle
    // left the global "Римъ" bar visible during slow requests.
    app?.classList?.add?.('rim-chat-focus');
    host?.classList?.add?.('open', 'mobile-active');
    sidebar?.classList?.add?.('mobile-hidden');
  }

  closeMobileShell() {
    if (this.disposed) return;
    this.clearLongPress();
    this.headerPointerOrigin = null;
    this.longPressTriggered = false;
    this.activeConversation = null;
    this.getEl('app')?.classList?.remove?.('rim-chat-focus');
    this.getEl('chatWindow')?.classList?.remove?.('open', 'mobile-active');
    this.getEl('sidebar')?.classList?.remove?.('mobile-hidden');
  }

  ensureGroupSettingsButton(conversation) {
    if (this.disposed) return;
    const existing = this.getEl('rimGroupSettingsButton');
    existing?.remove?.();
    if (!conversation || conversation.type !== 'group') return;

    const head = this.document?.getElementById?.('rimChatHeadActionsLeft')
      || this.document?.querySelector?.('#chatWindow .chat-head');
    if (!head || typeof this.document?.createElement !== 'function') return;

    const button = this.document.createElement('button');
    button.id = 'rimGroupSettingsButton';
    button.type = 'button';
    button.className = 'icon-btn';
    button.title = 'Настройки группы';
    button.textContent = '⚙';
    const conversationId = conversation.id;
    button.addEventListener?.('click', event => {
      event.preventDefault();
      this.window?.rimOpenGroupSettings?.(conversationId);
    });
    head.append?.(button);
  }


  async applyGroupAvatar(conversation, { isCurrent = () => true } = {}) {
    const sequence = ++this.avatarSequence;
    const avatar = this.getEl('chatHeadAvatar');
    if (this.disposed || !conversation || conversation.type !== 'group' || !conversation.avatar_path || !avatar || !this.client?.storage) {
      return null;
    }

    try {
      const { data, error } = await this.client.storage
        .from('avatars')
        .createSignedUrl(conversation.avatar_path, 1800);
      if (error) throw error;
      if (sequence !== this.avatarSequence || !isCurrent()) return null;
      const signedUrl = safeImageUrl(data?.signedUrl);
      if (!signedUrl) {
        this.logger?.warn?.('chat.shell.group_avatar.invalid_url', { conversationId: conversation.id });
        return null;
      }
      const image = this.document?.createElement?.('img');
      if (!image) return null;
      image.src = signedUrl;
      image.alt = 'Аватар группы';
      image.style.width = '100%';
      image.style.height = '100%';
      image.style.objectFit = 'cover';
      image.style.borderRadius = 'inherit';
      avatar.replaceChildren?.(image);
      return signedUrl;
    } catch (error) {
      this.logger?.warn?.('chat.shell.group_avatar.failed', { message: error?.message });
      return null;
    }
  }

  /**
   * Applies the synchronous shell immediately after conversation selection.
   * Async group avatar is started but not awaited by default callers that
   * continue into message loading.
   */
  applyAfterSelection(conversation, { isCurrent = () => true, renderList = true } = {}) {
    if (this.disposed || !conversation) return null;
    this.paintProvisionalHeader(conversation);
    this.ensureDirectHeaderActions();
    this.openMobileShell();
    this.ensureGroupSettingsButton(conversation);
    // Pinned messages are already available from the chat info/menu; keep the header uncluttered.
    const avatarTask = this.applyGroupAvatar(conversation, { isCurrent });
    if (renderList) {
      try {
        const rendered = this.window?.renderConversationList?.();
        if (rendered && typeof rendered.then === 'function') {
          Promise.resolve(rendered).catch(error => this.logger?.warn?.('chat.shell.list.refresh.failed', { message: error?.message || String(error) }));
        }
      } catch (error) {
        this.logger?.warn?.('chat.shell.list.refresh.failed', { message: error?.message || String(error) });
      }
    }
    return avatarTask;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.avatarSequence += 1;
    this.clearLongPress();
    this.headerPointerOrigin = null;
    this.activeConversation = null;
    this.header?.removeEventListener?.('pointerdown', this.headerPointerDownHandler);
    this.header?.removeEventListener?.('pointerup', this.headerPointerEndHandler);
    this.header?.removeEventListener?.('pointermove', this.headerPointerMoveHandler);
    this.header?.removeEventListener?.('pointerleave', this.headerPointerEndHandler);
    this.header?.removeEventListener?.('pointercancel', this.headerPointerCancelHandler);
    this.header?.removeEventListener?.('click', this.headerClickHandler);
    this.header?.removeEventListener?.('keydown', this.headerKeydownHandler);
    this.header?.removeEventListener?.('contextmenu', this.headerContextMenuHandler);
    this.getEl('rimGroupSettingsButton')?.remove?.();
  }
}

function safeImageUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url.href;
    if (url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(url.hostname)) return url.href;
  } catch { /* malformed URL */ }
  return null;
}
