import { displayConversationTitle, conversationSubtitle } from '../domain/conversation.js';
import { escapeHtml } from '../core/html.js';

export interface ConversationListProfile {
  readonly id?: string | number;
  readonly display_name?: string | null;
  readonly username?: string | null;
  readonly avatar_path?: string | null;
  readonly avatar_url?: string | null;
}
export interface ConversationListRecord {
  readonly id: string | number;
  readonly type?: string | null;
  readonly title?: string | null;
  readonly username?: string | null;
  readonly avatar_path?: string | null;
  readonly avatar_url?: string | null;
  other_profile?: ConversationListProfile | null;
  peer_profile?: ConversationListProfile | null;
  readonly is_secret?: boolean;
  readonly e2e_mode?: string | null;
  readonly _rimEntityKind?: string | null;
  readonly _rimUnreadCount?: number | string | null;
  readonly _rimLastMessagePreview?: string | null;
  readonly last_message_preview?: string | null;
  readonly _rimLastMessagePreviewResolved?: boolean;
  readonly _rimLastMessageCreatedAt?: string | number | Date | null;
  readonly last_message_at?: string | number | Date | null;
  readonly _rimLastMessageSenderId?: string | number | null;
  readonly _rimLastMessageDeliveryState?: string | null;
  readonly _rimLastMessageRead?: boolean;
  readonly _rimLastMessageAt?: string | number | Date | null;
  readonly updated_at?: string | number | Date | null;
  readonly created_at?: string | number | Date | null;
  readonly [key: string]: unknown;
}
export type ConversationListAvatarSource = ConversationListProfile | ConversationListRecord;
export interface ConversationListRepository {
  listForUser(userId: string): Promise<{ ok: boolean; value: ConversationListRecord[]; error?: Error }>;
  getDirectPeers?: (ids: Array<string | number>, userId: string, options: { includePresence: false }) => Promise<{ ok: boolean; value: Record<string, ConversationListProfile>; error?: Error }>;
}
export interface ConversationListWindow extends Window {
  toast?: (message: string) => void;
  notify?: (message: string) => void;
  openChannel?: (id: string) => void;
  openConversation?: (id: string) => void;
  openFavorites?: () => void;
  RIM?: { features?: { favorites?: { mount?: () => void } } };
}
export interface ConversationListControllerOptions {
  repository: ConversationListRepository;
  getConversations: () => ConversationListRecord[];
  setConversations?: ((rows: ConversationListRecord[]) => void) | null;
  getUser: () => { id?: string | number | null } | null;
  getPreferences?: () => { blurLastMessagePreviews?: boolean; showRead?: boolean };
  getActiveConversation?: (() => { id?: string | number } | null) | null;
  avatarUrlFor: (peer: ConversationListAvatarSource | null) => Promise<string | null>;
  logger?: { warn?: (event: string, details?: Record<string, unknown>) => void } | null;
  documentRef?: Document;
  windowRef?: ConversationListWindow;
  notify?: ((message: string) => void) | null;
}
function conversationListErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && error.message) return String(error.message);
  return String(error);
}

/**
 * Conversation list projection.
 * Resolves peer identity in batches and paints avatars concurrently.
 * The legacy DOM remains the presentation contract until the list renderer is migrated.
 */
export class ConversationListController {
  readonly repository: ConversationListRepository;
  readonly getConversations: () => ConversationListRecord[];
  readonly setConversations: ((rows: ConversationListRecord[]) => void) | null;
  readonly getUser: () => { id?: string | number | null } | null;
  readonly getPreferences: () => { blurLastMessagePreviews?: boolean; showRead?: boolean };
  readonly getActiveConversation: (() => { id?: string | number } | null) | null;
  readonly avatarUrlFor: (peer: ConversationListAvatarSource | null) => Promise<string | null>;
  readonly logger: ConversationListControllerOptions['logger'];
  readonly document: Document;
  readonly window: ConversationListWindow;
  readonly notify: (message: string) => void;
  renderToken: number;
  loadSequence: number;
  pendingFirstPaintToken: number | null;
  pendingFirstPaintUserId: string | null;
  onPeersResolved: (() => void) | null;
  hydrateActivity?: (ids: string[] | null, options: { render: false }) => Promise<unknown>;
  constructor({
    repository,
    getConversations,
    setConversations = null,
    getUser,
    getPreferences = () => ({}),
    getActiveConversation = null,
    avatarUrlFor,
    logger,
    documentRef = document,
    windowRef = globalThis.window,
    notify = null
  }: ConversationListControllerOptions) {
    this.repository = repository;
    this.getConversations = getConversations;
    this.setConversations = setConversations;
    this.getUser = getUser;
    this.getPreferences = getPreferences;
    this.getActiveConversation = getActiveConversation;
    this.avatarUrlFor = avatarUrlFor;
    this.logger = logger;
    this.document = documentRef;
    this.window = windowRef;
    this.notify = notify || ((message: string) => {
      const fn = this.window?.toast || this.window?.notify;
      if (typeof fn === 'function') fn(String(message));
      else console.info(String(message));
    });
    this.renderToken = 0;
    this.loadSequence = 0;
    this.pendingFirstPaintToken = null;
    this.pendingFirstPaintUserId = null;
    this.onPeersResolved = null;
  }

  async resolveDirectPeers(conversations: ConversationListRecord[], userId: string, token: number): Promise<void> {
    const direct = (conversations || []).filter(chat => chat?.type === 'direct');
    if (!direct.length || !this.repository?.getDirectPeers) return;
    const result = await this.repository.getDirectPeers(direct.map(chat => chat.id), userId, { includePresence: false });
    if (token !== this.renderToken || String(this.getUser?.()?.id ?? '') !== String(userId)) return;
    if (!result.ok) { this.logger?.warn?.('chat.list.peers.failed', { message: result.error?.message }); return; }
    for (const chat of direct) { const peer = result.value[String(chat.id)]; if (peer) { chat.other_profile = peer; if (chat.peer_profile) chat.peer_profile = peer; } }
  }

  /**
   * Loads membership-scoped conversations into the legacy list state and
   * triggers the existing renderer + avatar enrichment.
   */
  async load(): Promise<ConversationListRecord[]> {
    const list = this.document?.getElementById?.('chatList');
    const user = this.getUser?.();
    const sequence = ++this.loadSequence;
    const userId = user?.id == null ? null : String(user.id);
    if (this.pendingFirstPaintUserId !== null && this.pendingFirstPaintUserId !== userId) {
      this.pendingFirstPaintToken = null;
      this.pendingFirstPaintUserId = null;
    }

    const hasVisibleConversations = Boolean(list?.querySelector?.('[data-conversation-id]'));
    if (list && !hasVisibleConversations) {
      let loading = list.querySelector?.('.loading');
      if (!loading && typeof this.document?.createElement === 'function') {
        loading = this.document.createElement('div');
        loading.className = 'loading';
        loading.textContent = 'Загрузка...';
        list.appendChild?.(loading);
      } else if (!loading) {
        list.innerHTML = '<div class="loading">Загрузка...</div>';
      }
    }
    if (!user?.id || !userId) {
      this.pendingFirstPaintToken = null;
      this.pendingFirstPaintUserId = null;
      if (list) list.innerHTML = '<div class="notice">Не удалось определить пользователя.</div>';
      return [];
    }
    if (typeof this.setConversations !== 'function') {
      throw new Error('Conversation list load requires setConversations.');
    }

    let firstPaintToken = null;
    try {
      const result = await this.repository.listForUser(userId);
      if (sequence !== this.loadSequence || String(this.getUser?.()?.id ?? '') !== userId) return this.getConversations?.() || [];
      if (!result.ok) throw result.error;

      // Keep the previous peer identity available as a fallback while the
      // authoritative batch lookup is pending. Do not publish the new list
      // projection until its direct-chat identities have been enriched: other
      // realtime/render callbacks may run during this await.
      const previousById = new Map<string, ConversationListRecord>((this.getConversations?.() || []).map(chat => [String(chat.id), chat] as const));
      for (const chat of result.value || []) {
        if (chat?.type !== 'direct' || chat.other_profile || chat.peer_profile) continue;
        const previous = previousById.get(String(chat.id));
        const peer = previous?.other_profile || previous?.peer_profile;
        if (peer) {
          chat.other_profile = peer;
          if (previous?.peer_profile) chat.peer_profile = peer;
        }
      }
      // Publish the membership snapshot once, then hydrate peer identity and
      // activity concurrently. Realtime refresh/paint requests are held until
      // both independent reads finish, so no partial list reaches the DOM.
      const renderToken = ++this.renderToken;
      firstPaintToken = renderToken;
      this.pendingFirstPaintToken = renderToken;
      this.pendingFirstPaintUserId = userId;
      this.setConversations(result.value);
      const peerHydration = (async () => {
        try { await this.resolveDirectPeers(result.value, userId, renderToken); }
        catch (error) {
          this.logger?.warn?.('chat.list.peers.failed', { message: conversationListErrorMessage(error) });
        }
      })();
      const activityHydration = (async () => {
        if (typeof this.hydrateActivity !== 'function') return;
        try { await this.hydrateActivity(null, { render: false }); }
        catch (error) {
          this.logger?.warn?.('chat.list.activity_hydration.failed', { message: conversationListErrorMessage(error) });
        }
      })();
      await Promise.all([peerHydration, activityHydration]);
      if (sequence !== this.loadSequence || renderToken !== this.renderToken
        || String(this.getUser?.()?.id ?? '') !== userId) {
        if (this.pendingFirstPaintToken === renderToken) {
          this.pendingFirstPaintToken = null;
          this.pendingFirstPaintUserId = null;
        }
        return this.getConversations?.() || [];
      }
      if (this.pendingFirstPaintToken === renderToken) {
        this.pendingFirstPaintToken = null;
        this.pendingFirstPaintUserId = null;
      }
      this.paintList();
      this.ensureFavoritesRow();
      await this.refresh({ resolvePeers: false });
      if (sequence !== this.loadSequence
        || String(this.getUser?.()?.id ?? '') !== userId) return this.getConversations?.() || [];
      return result.value;
    } catch (error) {
      if (firstPaintToken !== null && this.pendingFirstPaintToken === firstPaintToken) {
        this.pendingFirstPaintToken = null;
        this.pendingFirstPaintUserId = null;
      }
      if (sequence !== this.loadSequence || String(this.getUser?.()?.id ?? '') !== userId) return this.getConversations?.() || [];
      this.logger?.warn?.('conversations.list.load.failed', { message: conversationListErrorMessage(error) });
      const message = conversationListErrorMessage(error);
      if (list && !list.querySelector?.('[data-conversation-id]')) {
        list.innerHTML = `<div class="notice">Ошибка загрузки переписок: ${escapeHtml(message)}</div>`;
      } else if (list) {
        this.notify('Не удалось обновить список переписок. Показаны последние загруженные данные.');
      }
      throw error;
    }
  }

  invalidate(): void {
    this.loadSequence += 1;
    this.renderToken += 1;
    this.pendingFirstPaintToken = null;
    this.pendingFirstPaintUserId = null;
  }

  conversationIdFromNode(node: HTMLElement | null): string | null {
    const id = node?.dataset?.conversationId;
    return id == null || id === '' ? null : String(id);
  }

  async paintAvatar(node: HTMLElement, peer: ConversationListAvatarSource | null, title: string, token: number): Promise<void> {
    if (!node) return;
    const peerId = peer?.id == null ? '' : String(peer.id);
    const signature = `${peerId}:${peer?.avatar_path || ''}:${peer?.avatar_url || ''}`;
    if (node.dataset.rimAvatarSignature === signature && node.dataset.rimAvatarReady === '1') return;
    if (node.dataset.rimAvatarPendingSignature === signature && node.dataset.rimAvatarPendingToken === String(token)) return;
    node.dataset.rimAvatarSignature = signature;
    node.dataset.rimAvatarPendingSignature = signature;
    node.dataset.rimAvatarPendingToken = String(token);
    node.dataset.rimAvatarReady = '0';
    const displayedPeerId = String(node.dataset.rimPeerId || '');
    if (displayedPeerId !== peerId) {
      node.replaceChildren?.();
      node.textContent = (title || 'П').trim().slice(0, 1).toUpperCase();
    }
    let src = null;
    try { src = await this.avatarUrlFor(peer); }
    catch (error) { this.logger?.warn?.('chat.avatar.resolve.failed', { message: conversationListErrorMessage(error) }); }
    if (token !== this.renderToken || !node.isConnected || node.dataset.rimAvatarSignature !== signature) {
      if (node.dataset.rimAvatarPendingSignature === signature && node.dataset.rimAvatarPendingToken === String(token)) {
        delete node.dataset.rimAvatarPendingSignature;
        delete node.dataset.rimAvatarPendingToken;
      }
      return;
    }
    if (!src) {
      if (!node.querySelector?.('img')) node.textContent = (title || 'П').trim().slice(0, 1).toUpperCase();
      delete node.dataset.rimAvatarPendingSignature;
      delete node.dataset.rimAvatarPendingToken;
      node.dataset.rimPeerId = peerId;
      node.dataset.rimAvatarReady = '1';
      return;
    }
    const image = this.document.createElement('img');
    image.alt = '';
    image.loading = 'eager';
    image.fetchPriority = 'high';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    image.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:inherit';
    const current = () => token === this.renderToken && node.isConnected && node.dataset.rimAvatarSignature === signature && node.dataset.rimAvatarPendingSignature === signature && node.dataset.rimAvatarPendingToken === String(token);
    const handleLoad = () => {
      if (!current()) return;
      node.replaceChildren(image);
      node.dataset.rimPeerId = peerId;
      node.dataset.rimAvatarReady = '1';
      delete node.dataset.rimAvatarPendingSignature;
      delete node.dataset.rimAvatarPendingToken;
    };
    image.onload = handleLoad;
    image.onerror = () => {
      if (!current()) return;
      if (!node.querySelector?.('img')) node.textContent = (title || 'П').trim().slice(0, 1).toUpperCase();
      node.dataset.rimPeerId = peerId;
      node.dataset.rimAvatarReady = '1';
      delete node.dataset.rimAvatarPendingSignature;
      delete node.dataset.rimAvatarPendingToken;
    };
    image.src = src;
    if (image.complete && Number(image.naturalWidth) > 0) handleLoad();
  }

  async refresh({ resolvePeers = true }: { resolvePeers?: boolean } = {}): Promise<ConversationListRecord[] | void> {
    if (this.pendingFirstPaintToken !== null) return this.getConversations?.() || [];
    const token = ++this.renderToken;
    const conversations = this.getConversations?.() || [];
    const user = this.getUser?.();
    if (!user?.id || !conversations.length) return;
    const userId = String(user.id);
    if (resolvePeers) {
      try { await this.resolveDirectPeers(conversations, userId, token); }
      catch (error) {
        this.logger?.warn?.('chat.list.peers.failed', { message: conversationListErrorMessage(error) });
      }
    }
    if (token !== this.renderToken || String(this.getUser?.()?.id ?? '') !== userId) return;
    const list = this.document.getElementById('chatList');
    if (!list) return;
    const nodes = [...list.querySelectorAll<HTMLElement>('.chat-item')];
    const conversationsById = new Map<string, ConversationListRecord>(conversations.map(chat => [String(chat.id), chat] as const));
    const jobs = [];
    for (const node of nodes) {
      const id = this.conversationIdFromNode(node);
      if (!id) continue;
      const chat = conversationsById.get(String(id));
      if (!chat) continue;

      const peer = chat.type === 'direct' ? (chat.other_profile || chat.peer_profile || null) : null;
      const title = chat.type === 'direct'
        ? (peer?.display_name?.trim() || peer?.username?.trim() || chat.title?.trim() || 'Личные сообщения')
        : (chat.title?.trim() || 'Групповая беседа');
      const name = node.querySelector<HTMLElement>('.chat-item-name');
      if (name && name.textContent !== title) name.textContent = title;

      const preview = node.querySelector<HTMLElement>('.chat-item-preview');
      if (preview) {
        const value = this.previewText(chat, preview.textContent);
        if (preview.textContent !== value) preview.textContent = value;
        this.applyPreviewBlur(preview);
        const ticks = this.lastMessageTicks(chat);
        if (preview.dataset) {
          preview.dataset.rimTicks = ticks;
          preview.dataset.rimTicksState = ticks === '✓✓' ? 'read' : ticks === '✓' ? 'sent' : '';
        }
      }
      const time = this.formatLastMessageTime(chat);
      if (name?.dataset) name.dataset.rimTime = time;
      if (name?.setAttribute) name.setAttribute('title', time ? 'Последнее сообщение: ' + time : title);

      const isSecret = chat.is_secret === true || chat.e2e_mode === 'required';
      node.classList?.toggle('rim-secret-chat', isSecret);
      if (node.dataset) node.dataset.rimE2E = isSecret ? 'required' : 'off';
      const securityMark = node.querySelector<HTMLElement>('.rim-secret-chat-indicator');
      if (securityMark) securityMark.hidden = !isSecret;

      const unread = Math.max(0, Number(chat._rimUnreadCount) || 0);
      let badge = name?.querySelector<HTMLElement>('.feature-count');
      if (unread > 0 && name) {
        if (!badge) { badge = this.document.createElement('span'); badge.className = 'feature-count'; name.append(badge); }
        badge.textContent = unread > 99 ? '99+' : String(unread);
        badge.setAttribute?.('aria-label', `${unread} непрочитанных сообщений`);
      } else badge?.remove?.();

      const avatar = node.querySelector<HTMLElement>('.avatar');
      const avatarSource = chat.type === 'direct' ? peer : chat;
      if (avatar) jobs.push(this.paintAvatar(avatar, avatarSource, title, token));
    }
    await Promise.all(jobs);
    if (token !== this.renderToken || String(this.getUser?.()?.id ?? '') !== userId) return;
    try { this.onPeersResolved?.(); } catch { /* realtime profile sync is optional */ }
  }

  
  conversationTitle(chat: ConversationListRecord | null): string {
    if (!chat) return 'Переписка';
    const peer = chat.other_profile || chat.peer_profile || null;
    if (chat.type === 'direct') {
      const hasPeerIdentity = Boolean(peer?.display_name?.trim() || peer?.username?.trim());
      const explicitTitle = String(chat.title || '').trim();
      const genericTitles = new Set(['Личные сообщения', 'Личная переписка', 'Переписка']);
      // Paint the row immediately without presenting a generic label as if it
      // were the peer's real name. A cached/explicit identity remains stable;
      // only genuinely unresolved first-load rows show this neutral placeholder.
      if (!hasPeerIdentity && (!explicitTitle || genericTitles.has(explicitTitle))) {
        return 'Загрузка собеседника…';
      }
    }
    return displayConversationTitle(chat, peer);
  }

  /**
   * Paints the conversation list with keyed DOM reconciliation.
   * Existing rows are moved/updated in place instead of recreating the whole
   * sidebar on every preview, unread-count or active-conversation update.
   */
  paintList(): void {
    if (this.pendingFirstPaintToken !== null) return;
    const list = this.document?.getElementById?.('chatList');
    if (!list) return;

    const rows = this.getConversations?.() || [];
    const activeId = this.getActiveConversation?.()?.id;
    const canReconcile = typeof this.document?.createElement === 'function'
      && typeof list.appendChild === 'function'
      && typeof list.insertBefore === 'function'
      && typeof list.removeChild === 'function'
      && Array.isArray(list.children) === false;

    if (!canReconcile) {
      this.paintListLegacy(list, rows, activeId);
      this.ensureFavoritesRow();
      return;
    }

    this.bindListEvents(list);
    this.ensureFavoritesRow();
    list.querySelector?.('.loading')?.remove?.();
    list.querySelector?.('.notice')?.remove?.();
    const existing = new Map<string, HTMLElement>();
    for (const node of Array.from(list.children || []) as HTMLElement[]) {
      const id = node?.dataset?.conversationId;
      if (id != null) existing.set(String(id), node);
    }

    if (!rows.length) {
      for (const node of existing.values()) node.remove?.();
      let empty = list.querySelector?.('.empty-state');
      if (!empty) {
        empty = this.document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'Пока нет переписок. Создай новый чат кнопкой ＋';
        list.appendChild(empty);
      }
      return;
    }

    list.querySelector?.('.empty-state')?.remove?.();
    let cursor = (Array.from(list.children || []) as HTMLElement[]).find(node => node?.dataset?.rimFavorites === '1') || null;
    for (const chat of rows) {
      const id = String(chat.id);
      if (!id || id === 'undefined') continue;
      let node = existing.get(id);
      if (!node) node = this.createConversationRow(chat);
      this.updateConversationRow(node, chat, activeId);
      // Insert only when the row is not already at its target position. This
      // avoids needless detach/reattach layout work on unchanged list renders.
      const next = cursor ? cursor.nextSibling : list.firstChild;
      if (node !== next) list.insertBefore(node, next || null);
      cursor = node;
      existing.delete(id);
    }
    for (const stale of existing.values()) stale.remove?.();
  }

  paintListLegacy(list: HTMLElement, rows: ConversationListRecord[], activeId: string | number | undefined): void {
    if (!rows.length) {
      list.innerHTML = '<div class="empty-state">Пока нет переписок.<br>Создай новый чат кнопкой ＋</div>';
      return;
    }
    list.innerHTML = rows.map(chat => {
      const active = String(chat.id) === String(activeId) ? 'active' : '';
      const title = escapeHtml(this.conversationTitle(chat));
      const preview = escapeHtml(this.previewText(chat, ''));
      const time = escapeHtml(this.formatLastMessageTime(chat));
      const ticks = escapeHtml(this.lastMessageTicks(chat));
      const tickState = ticks === '✓✓' ? 'read' : ticks === '✓' ? 'sent' : '';
      const id = escapeHtml(chat.id);
      const glyph = chat.type === 'group' ? '♧' : chat.type === 'channel' ? '◉' : '⚜';
      const entityKind = chat._rimEntityKind === 'channel' ? 'channel' : 'conversation';
      const isSecret = chat.is_secret === true || chat.e2e_mode === 'required';
      return `<div class="chat-item ${active}${isSecret ? ' rim-secret-chat' : ''}" data-conversation-id="${id}" data-rim-entity-kind="${entityKind}" data-rim-e2e="${isSecret ? 'required' : 'off'}" role="button" tabindex="0" aria-label="${isSecret ? 'Секретный чат с E2E: ' : ''}${title}">
        <div class="avatar">${glyph}</div>
        <div class="chat-item-info">
          <div class="chat-item-name" data-rim-time="${time}">${title}</div>
          <div class="chat-item-preview" data-rim-ticks="${ticks}" data-rim-ticks-state="${tickState}">${preview}</div>
        </div>
        ${isSecret ? '<span class="rim-secret-chat-indicator" role="img" aria-label="Сквозное шифрование включено" title="Секретный чат · сквозное шифрование">🔒</span>' : ''}
      </div>`;
    }).join('');
  }

  createConversationRow(chat: ConversationListRecord): HTMLDivElement {
    const row = this.document.createElement('div');
    row.className = 'chat-item';
    row.setAttribute('role', 'button');
    row.setAttribute('tabindex', '0');
    row.dataset.conversationId = String(chat.id);
    const avatar = this.document.createElement('div');
    avatar.className = 'avatar';
    avatar.textContent = chat.type === 'group' ? '♧' : chat.type === 'channel' ? '◉' : '⚜';
    const info = this.document.createElement('div');
    info.className = 'chat-item-info';
    const name = this.document.createElement('div');
    name.className = 'chat-item-name';
    const preview = this.document.createElement('div');
    preview.className = 'chat-item-preview';
    const securityMark = this.document.createElement('span');
    securityMark.className = 'rim-secret-chat-indicator';
    securityMark.textContent = '🔒';
    securityMark.title = 'Секретный чат · сквозное шифрование';
    securityMark.setAttribute('role', 'img');
    securityMark.setAttribute('aria-label', 'Сквозное шифрование включено');
    securityMark.hidden = true;
    info.append(name, preview);
    row.append(avatar, info, securityMark);
    return row;
  }

  formatLastMessageTime(chat: ConversationListRecord): string {
    // _rimLastMessageAt is also a stable sorting fallback for empty chats;
    // only a real message timestamp may be shown as the preview's send time.
    const raw = chat?._rimLastMessageCreatedAt || chat?.last_message_at;
    if (!raw) return '';
    const date = new Date(raw as string | number);
    if (!Number.isFinite(date.getTime())) return '';
    const now = new Date();
    const sameDay = date.getFullYear() === now.getFullYear()
      && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
    return new Intl.DateTimeFormat('ru-RU', sameDay
      ? { hour: '2-digit', minute: '2-digit' }
      : { day: '2-digit', month: '2-digit' }).format(date);
  }

  isSecretConversation(chat: ConversationListRecord): boolean {
    return chat?.is_secret === true || chat?.e2e_mode === 'required';
  }

  previewText(chat: ConversationListRecord, currentlyVisible = ''): string {
    const secret = this.isSecretConversation(chat);
    // Secret plaintext is sourced only from this device's decrypted E2E cache.
    // Never use a server-side preview or peer username as a substitute.
    const recent = chat?._rimLastMessagePreview
      || (!secret ? chat?.last_message_preview : '')
      || '';
    if (String(recent).trim()) return String(recent).replace(/\s+/g, ' ').trim().slice(0, 100);

    const resolved = chat?._rimLastMessagePreviewResolved === true;
    const visible = String(currentlyVisible || '').trim();
    if (!resolved && visible
      && !['Личная переписка', 'Секретный чат', 'Групповая беседа', 'Канал', 'Загрузка собеседника…'].includes(visible)
      && !visible.startsWith('@')) {
      return visible.slice(0, 100);
    }
    if (secret) return 'Секретный чат';
    if (chat?.type === 'direct') return 'Личная переписка';
    if (chat?.type === 'channel' || chat?._rimEntityKind === 'channel') return 'Канал';
    if (chat?.type === 'group') return 'Групповая беседа';
    return conversationSubtitle(chat) || 'Переписка';
  }

  applyPreviewBlur(preview: HTMLElement | null): void {
    if (!preview) return;
    const shouldBlur = this.getPreferences?.()?.blurLastMessagePreviews === true;
    if (preview.classList?.toggle) preview.classList.toggle('rim-preview-blurred', shouldBlur);
    else {
      const classes = new Set(String(preview.className || '').split(/\s+/).filter(Boolean));
      if (shouldBlur) classes.add('rim-preview-blurred');
      else classes.delete('rim-preview-blurred');
      preview.className = [...classes].join(' ');
    }
  }

  lastMessageTicks(chat: ConversationListRecord): string {
    const userId = String(this.getUser?.()?.id ?? '');
    if (!userId) return '';
    const isSecret = this.isSecretConversation(chat);
    if (isSecret) {
      // Device-local E2E has no peer read cursor. Show delivery state only;
      // never fabricate the double read check used by ordinary direct chats.
      if (String(chat?._rimLastMessageSenderId ?? '') !== userId) return '';
      if (chat?._rimLastMessageDeliveryState === 'pending') return '◷';
      if (chat?._rimLastMessageDeliveryState === 'failed') return '!';
      return chat?._rimLastMessageDeliveryState === 'sent' ? '✓' : '';
    }
    if (this.getPreferences?.()?.showRead === false) return '';
    if (chat?.type !== 'direct' || String(chat?._rimLastMessageSenderId ?? '') !== userId) return '';
    return chat?._rimLastMessageRead === true ? '✓✓' : '✓';
  }

  updateConversationRow(node: HTMLElement, chat: ConversationListRecord, activeId: string | number | undefined): void {
    const id = String(chat.id);
    node.dataset.conversationId = id;
    node.dataset.rimEntityKind = chat._rimEntityKind === 'channel' ? 'channel' : 'conversation';
    const isSecret = chat.is_secret === true || chat.e2e_mode === 'required';
    node.className = `chat-item${String(chat.id) === String(activeId) ? ' active' : ''}${isSecret ? ' rim-secret-chat' : ''}`;
    node.dataset.rimE2E = isSecret ? 'required' : 'off';
    node.setAttribute?.('aria-label', `${isSecret ? 'Секретный чат с E2E: ' : ''}${this.conversationTitle(chat)}`);
    let securityMark = node.querySelector<HTMLElement>('.rim-secret-chat-indicator');
    if (isSecret && !securityMark && this.document?.createElement) {
      securityMark = this.document.createElement('span');
      securityMark.className = 'rim-secret-chat-indicator';
      securityMark.textContent = '🔒';
      securityMark.title = 'Секретный чат · сквозное шифрование';
      securityMark.setAttribute?.('role', 'img');
      securityMark.setAttribute?.('aria-label', 'Сквозное шифрование включено');
      node.append?.(securityMark);
    }
    if (securityMark) securityMark.hidden = !isSecret;
    const peer = chat.type === 'direct' ? (chat.other_profile || chat.peer_profile || null) : null;
    const title = chat.type === 'direct'
      ? (peer?.display_name?.trim() || peer?.username?.trim() || chat.title?.trim() || 'Личные сообщения')
      : (chat.title?.trim() || (chat.type === 'channel' ? 'Канал' : 'Групповая беседа'));
    const preview = this.previewText(chat, node.querySelector<HTMLElement>('.chat-item-preview')?.textContent || '');
    const name = node.querySelector<HTMLElement>('.chat-item-name');
    const subtitle = node.querySelector<HTMLElement>('.chat-item-preview');
    if (name && name.textContent !== title) name.textContent = title;
    if (subtitle && subtitle.textContent !== preview) subtitle.textContent = preview;
    this.applyPreviewBlur(subtitle);
    const time = this.formatLastMessageTime(chat);
    if (name?.dataset) name.dataset.rimTime = time;
    if (name?.setAttribute) name.setAttribute('title', time ? 'Последнее сообщение: ' + time : title);
    const ticks = this.lastMessageTicks(chat);
    if (subtitle?.dataset) {
      subtitle.dataset.rimTicks = ticks;
      subtitle.dataset.rimTicksState = ticks === '✓✓' ? 'read' : ticks === '✓' ? 'sent' : '';
    }
  }

  bindListEvents(list: HTMLElement): void {
    if (list.dataset?.rimListBound === '1') return;
    if (list.dataset) list.dataset.rimListBound = '1';
    list.addEventListener('click', event => {
      const item = (event.target as HTMLElement | null)?.closest?.('[data-conversation-id]') as HTMLElement | null;
      if (!item || !list.contains(item)) return;
      const id = item.getAttribute('data-conversation-id');
      if (!id) return;
      if (item.dataset.rimEntityKind === 'channel') this.window?.openChannel?.(id);
      else this.window?.openConversation?.(id);
    });
    list.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const item = (event.target as HTMLElement | null)?.closest?.('[data-conversation-id]') as HTMLElement | null;
      if (!item || !list.contains(item)) return;
      event.preventDefault();
      const id = item.getAttribute('data-conversation-id');
      if (!id) return;
      if (item.dataset.rimEntityKind === 'channel') this.window?.openChannel?.(id);
      else this.window?.openConversation?.(id);
    });
  }

  favoritesActivityTime(): number {
    try {
      const raw = this.window?.localStorage?.getItem?.('rim_favorites_last_activity');
      const value = raw ? new Date(raw).getTime() : 0;
      return Number.isFinite(value) ? value : 0;
    } catch {
      return 0;
    }
  }

  touchFavoritesActivity(iso: string | null = null): void {
    try {
      const value = iso || new Date().toISOString();
      this.window?.localStorage?.setItem?.('rim_favorites_last_activity', value);
    } catch { /* ignore */ }
  }

  ensureFavoritesRow(): HTMLElement | undefined {
    const list = this.document?.getElementById?.('chatList');
    if (!list || typeof this.document?.createElement !== 'function') return;
    const existing = Array.from(list.querySelectorAll<HTMLElement>('#rimFavoritesRow, #rimFavoritesRowStable') || []);
    let row = existing.shift() || null;
    for (const duplicate of existing) duplicate.remove?.();
    if (row) {
      // Preserve the pinned row and its listeners between list refreshes.
      if (list.firstChild !== row) {
        if (typeof list.prepend === 'function') list.prepend(row);
        else if (typeof list.insertBefore === 'function') list.insertBefore(row, list.firstChild || null);
      }
      return row;
    }

    row = this.document.createElement('div');
    row.id = 'rimFavoritesRow';
    row.className = 'chat-item';
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    if (row.dataset) row.dataset.rimFavorites = '1';
    else try { row.setAttribute?.('data-rim-favorites', '1'); } catch { /* ignore */ }
    // Same markup shape as regular chats so CSS treats Избранное as a normal list row.
    row.innerHTML = `<div class="avatar">★</div>
    <div class="chat-item-info">
     <div class="chat-item-name">Избранное</div>
     <div class="chat-item-preview">Личные заметки и документы</div>
    </div>`;
    row.addEventListener?.('click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (typeof this.window?.openFavorites === 'function') this.window.openFavorites();
      else this.window?.RIM?.features?.favorites?.mount?.();
    });
    row.addEventListener?.('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      if (typeof this.window?.openFavorites === 'function') this.window.openFavorites();
      else this.window?.RIM?.features?.favorites?.mount?.();
    });

    // Favorites is a permanent first-party destination: keep it pinned above chats.
    if (typeof list.prepend === 'function') list.prepend(row);
    else if (typeof list.insertBefore === 'function') list.insertBefore(row, list.firstChild || null);
    else list.appendChild?.(row);
  }

}

