export interface ShellPeerProfile {
  readonly id?: string | number;
  readonly display_name?: string | null;
  readonly username?: string | null;
}
export interface ShellConversation {
  readonly id: string | number;
  readonly type?: string;
  readonly title?: string | null;
  readonly avatar_path?: string | null;
  readonly other_profile?: ShellPeerProfile | null;
  readonly peer_profile?: ShellPeerProfile | null;
  readonly other_user?: ShellPeerProfile | null;
  readonly peer_user_id?: string | number | null;
  readonly other_user_id?: string | number | null;
  readonly [key: string]: unknown;
}
export interface ShellStorageClient {
  storage?: {
    from(bucket: string): {
      createSignedUrl(path: string, expiresIn: number): Promise<{
        data: { signedUrl?: string | null } | null;
        error: unknown | null;
      }>;
    };
  };
}
export interface ConversationShellWindow extends Window {
  rimSearchInConversation?: () => unknown;
  openUserProfile?: (userId: string) => unknown;
  rimOpenGroupSettings?: (conversationId: string | number) => unknown;
  renderConversationList?: () => unknown;
}
export interface ConversationShellLogger {
  warn?(event: string, context?: Record<string, unknown>): void;
}
export interface ConversationShellOptions {
  readonly client?: ShellStorageClient | null;
  readonly documentRef?: Document | null;
  readonly windowRef?: ConversationShellWindow | null;
  readonly logger?: ConversationShellLogger | null;
}
export interface ApplyAfterSelectionOptions {
  readonly isCurrent?: () => boolean;
  readonly renderList?: boolean;
}

function safeImageUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url.href;
    if (url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(url.hostname)) return url.href;
  } catch { /* malformed URL */ }
  return null;
}
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function peerIdentifier(conversation: ShellConversation): string {
  const peer = conversation.other_profile || conversation.peer_profile || conversation.other_user || null;
  const value = peer?.id ?? conversation.peer_user_id ?? conversation.other_user_id;
  return value == null ? '' : String(value);
}

export class ConversationShellController {
  declare client: ShellStorageClient | null | undefined;
  declare document: Document | null | undefined;
  declare window: ConversationShellWindow | null | undefined;
  declare logger: ConversationShellLogger | null | undefined;
  declare avatarSequence: number;
  declare disposed: boolean;
  declare activeConversation: ShellConversation | null;
  declare longPressTimer: ReturnType<typeof setTimeout> | null;
  declare longPressTriggered: boolean;
  declare headerPointerOrigin: { x: number; y: number } | null;
  declare header: Element | null;
  declare headerPointerDownHandler: EventListener;
  declare headerPointerMoveHandler: EventListener;
  declare headerPointerEndHandler: EventListener;
  declare headerPointerCancelHandler: EventListener;
  declare headerClickHandler: EventListener;
  declare headerKeydownHandler: EventListener;
  declare headerContextMenuHandler: EventListener;

  constructor({ client, documentRef = globalThis.document, windowRef = globalThis.window, logger = null }: ConversationShellOptions = {}) {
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
      const pointer = event as PointerEvent;
      if (this.disposed || pointer.isPrimary === false || (pointer.button != null && pointer.button !== 0)) return;
      const target = event.target as Element | null;
      if (target?.closest?.('button,a,input,textarea,select,[role="button"]')) return;
      const conversation = this.activeConversation;
      if (!conversation || conversation.id === null || conversation.id === undefined) return;
      this.longPressTriggered = false;
      this.clearLongPress();
      this.headerPointerOrigin = { x: Number(pointer.clientX) || 0, y: Number(pointer.clientY) || 0 };
      const conversationId = String(conversation.id);
      this.longPressTimer = setTimeout(() => {
        this.longPressTimer = null;
        if (this.disposed || String(this.activeConversation?.id ?? '') !== conversationId) return;
        this.longPressTriggered = true;
        this.window?.rimSearchInConversation?.();
      }, 520);
    };
    this.headerPointerMoveHandler = event => {
      const pointer = event as PointerEvent;
      if (!this.headerPointerOrigin || this.longPressTimer == null) return;
      const dx = (Number(pointer.clientX) || 0) - this.headerPointerOrigin.x;
      const dy = (Number(pointer.clientY) || 0) - this.headerPointerOrigin.y;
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
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const conversation = this.activeConversation;
      if (conversation?.type !== 'direct') return;
      const target = event.target as Element | null;
      if (target?.closest?.('button,a,input,textarea,select,[data-rim-header-action]')) return;
      const userId = peerIdentifier(conversation);
      if (userId) this.window?.openUserProfile?.(userId);
    };
    this.headerKeydownHandler = event => {
      const keyboard = event as KeyboardEvent;
      if (!['Enter', ' '].includes(keyboard.key)) return;
      const target = event.target as Element | null;
      const targetElement = target?.closest?.('#chatHeadAvatar, #chatHeadName')
        || (['chatHeadAvatar', 'chatHeadName'].includes((target as HTMLElement | null)?.id || '') ? target : null);
      if (!targetElement || this.activeConversation?.type !== 'direct') return;
      keyboard.preventDefault();
      this.headerClickHandler(event);
    };
    this.headerContextMenuHandler = event => {
      if (this.longPressTriggered) event.preventDefault();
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

  clearLongPress(): void {
    if (this.longPressTimer !== null) clearTimeout(this.longPressTimer);
    this.longPressTimer = null;
  }

  getEl(id: string): HTMLElement | null {
    return this.document?.getElementById?.(id) || null;
  }

  paintProvisionalHeader(conversation: ShellConversation | null | undefined): void {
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
      status.textContent = isGroup ? 'Групповая беседа' : '';
      status.hidden = !isGroup;
      status.setAttribute?.('aria-hidden', isGroup ? 'false' : 'true');
    }
    this.avatarSequence += 1;
    if (avatar) {
      if (avatar.style) avatar.style.cursor = conversation.type === 'direct' ? 'pointer' : '';
      avatar.setAttribute?.('role', conversation.type === 'direct' ? 'button' : 'img');
      avatar.setAttribute?.('tabindex', conversation.type === 'direct' ? '0' : '-1');
      avatar.setAttribute?.('aria-label', conversation.type === 'direct' ? 'Открыть профиль собеседника' : 'Аватар переписки');
      const avatarScope = String(conversation.type || 'chat') + ':' + String(conversation.id ?? '');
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

  ensureDirectHeaderActions(): void {
    if (this.activeConversation?.type !== 'direct') return;
    const rail = this.getEl('rimChatHeadActionsRight');
    const legacyRail = this.getEl('rimChatHeadActionsLeft');
    if (!rail) return;
    const chatHead = rail.closest?.('.chat-head') || this.header;
    for (const button of chatHead?.querySelectorAll?.('button') || []) {
      const descriptor = [button.id, button.className, button.title, button.getAttribute?.('aria-label'), button.dataset?.action, button.dataset?.rimHeaderAction, button.textContent].join(' ');
      if (/(?:pinned|pushpin|(?:^|[\s_-])pin(?:$|[\s_-])|закреп|📌)/i.test(descriptor)) button.remove?.();
    }
    const more = this.getEl('rimChatMoreBtn');
    const search = this.getEl('rimChatSearchButton')
      || legacyRail?.querySelector?.('button[onclick="rimSearchInConversation()"]')
      || rail.querySelector?.('button[onclick="rimSearchInConversation()"]');
    if (more) more.hidden = false;
    if (search && more && search.parentNode !== rail) rail.insertBefore(search, more);
    if (search && more && search.nextSibling !== more) rail.insertBefore(search, more);
    legacyRail?.querySelector?.('button[onclick="openChatInfo()"], button[aria-label="Информация о переписке"], button[title="Информация о переписке"]')?.remove();
    legacyRail?.querySelectorAll?.('[data-rim-pinned-shortcut], .rim-pinned-shortcut, #pinnedShortcut')?.forEach(node => node.remove?.());
    legacyRail?.remove?.();

    const call = this.getEl('rimChatCallPlaceholder') as HTMLButtonElement | null;
    if (call) {
      call.disabled = true;
      call.setAttribute?.('aria-disabled', 'true');
      call.title = 'Звонки скоро появятся';
      call.setAttribute?.('aria-label', 'Звонки пока недоступны');
    }
  }

  openMobileShell(): void {
    if (this.disposed) return;
    this.getEl('app')?.classList?.add('rim-chat-focus');
    this.getEl('chatWindow')?.classList?.add('open', 'mobile-active');
    this.getEl('sidebar')?.classList?.add('mobile-hidden');
  }

  closeMobileShell(): void {
    if (this.disposed) return;
    this.avatarSequence += 1;
    this.clearLongPress();
    this.headerPointerOrigin = null;
    this.longPressTriggered = false;
    this.activeConversation = null;
    this.getEl('app')?.classList?.remove('rim-chat-focus');
    this.getEl('chatWindow')?.classList?.remove('open', 'mobile-active');
    this.getEl('sidebar')?.classList?.remove('mobile-hidden');
  }

  ensureGroupSettingsButton(conversation: ShellConversation | null | undefined): void {
    if (this.disposed) return;
    this.getEl('rimGroupSettingsButton')?.remove?.();
    if (!conversation || conversation.type !== 'group') return;
    const documentRef = this.document;
    const head = documentRef?.getElementById?.('rimChatHeadActionsLeft')
      || documentRef?.querySelector?.('#chatWindow .chat-head');
    if (!head || !documentRef || typeof documentRef.createElement !== 'function') return;
    const button = documentRef.createElement('button');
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

  async applyGroupAvatar(
    conversation: ShellConversation | null | undefined,
    { isCurrent = () => true }: { isCurrent?: () => boolean } = {}
  ): Promise<string | null> {
    const sequence = ++this.avatarSequence;
    const avatar = this.getEl('chatHeadAvatar');
    if (this.disposed || !conversation || conversation.type !== 'group' || !conversation.avatar_path || !avatar || !this.client?.storage) return null;
    try {
      const { data, error } = await this.client.storage.from('avatars').createSignedUrl(conversation.avatar_path, 1800);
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
      this.logger?.warn?.('chat.shell.group_avatar.failed', { message: errorMessage(error) });
      return null;
    }
  }

  applyAfterSelection(
    conversation: ShellConversation | null | undefined,
    { isCurrent = () => true, renderList = true }: ApplyAfterSelectionOptions = {}
  ): Promise<string | null> | null {
    if (this.disposed || !conversation) return null;
    this.paintProvisionalHeader(conversation);
    this.ensureDirectHeaderActions();
    this.openMobileShell();
    this.ensureGroupSettingsButton(conversation);
    const avatarTask = this.applyGroupAvatar(conversation, { isCurrent });
    if (renderList) {
      try {
        const rendered = this.window?.renderConversationList?.();
        if (rendered && typeof (rendered as PromiseLike<unknown>).then === 'function') {
          Promise.resolve(rendered).catch(error => this.logger?.warn?.('chat.shell.list.refresh.failed', { message: errorMessage(error) }));
        }
      } catch (error) {
        this.logger?.warn?.('chat.shell.list.refresh.failed', { message: errorMessage(error) });
      }
    }
    return avatarTask;
  }

  dispose(): void {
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
