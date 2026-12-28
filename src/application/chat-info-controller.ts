import { Err, Ok, type Result } from '../core/result.js';

type DatabaseError = { readonly message?: string } | null;
interface DatabaseResponse<T> { readonly data: T | null; readonly error: DatabaseError; }
interface ChatInfoQuery<T> extends PromiseLike<DatabaseResponse<T>> {
  select(columns: string): ChatInfoQuery<T>;
  eq(column: string, value: string): ChatInfoQuery<T>;
  in(column: string, values: readonly string[]): ChatInfoQuery<T>;
  maybeSingle(): Promise<DatabaseResponse<T>>;
  insert(payload: Record<string, string>): Promise<DatabaseResponse<unknown>>;
}
export interface ChatInfoClient {
  from(table: 'conversation_members' | 'profiles'): ChatInfoQuery<unknown>;
}
export interface ChatInfoConversation {
  readonly id: string;
  readonly type: 'direct' | 'group' | string;
  readonly title?: string | null;
  readonly is_private?: boolean | null;
  readonly is_secret?: boolean | null;
  readonly e2e_mode?: string | null;
  readonly [key: string]: unknown;
}
export interface ChatInfoProfile {
  readonly id?: string;
  readonly username?: string | null;
  readonly display_name?: string | null;
}
interface ChatInfoMember { readonly user_id: string; }
interface ChatInfoUser { readonly id: string; }
interface ChatInfoButton extends HTMLElement { readonly dataset: DOMStringMap & { rimInfoAction?: string; userId?: string; conversationId?: string }; }
export interface ChatInfoWindow {
  readonly document?: Document;
  showModal?(html: string): unknown;
  closeModal?(): void;
  openUserProfile?(userId: string): unknown;
  rimEnableE2EScope?(kind: 'group', conversationId: string): unknown;
  rimVerifyE2E?(): unknown;
  openPinnedMessages?(): unknown;
  openPersonalWallpaper?(): unknown;
  prompt?(message: string): string | null;
}
export interface ChatInfoControllerDependencies {
  readonly client: ChatInfoClient;
  readonly getUser?: () => ChatInfoUser | null;
  readonly getActiveConversation?: () => ChatInfoConversation | null;
  readonly getConversationList?: () => unknown;
  readonly getProfiles?: (userIds: readonly string[]) => Promise<Record<string, ChatInfoProfile> | null | undefined>;
  readonly conversationTitle?: (conversation: ChatInfoConversation) => string | null | undefined;
  readonly notify?: (message: string) => void;
  readonly showModal?: (html: string) => unknown;
  readonly windowRef?: ChatInfoWindow | null;
  readonly logger?: { info?: (event: string, details: Record<string, unknown>) => void } | null;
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

function errorMessage(error: DatabaseError, fallback: string): string {
  return error?.message || fallback;
}

/**
 * Owns the chat-info modal: members list for the active conversation,
 * group add-member action, and the feature actions block (pinned + wallpaper).
 * Visual markup intentionally matches the legacy openChatInfo modal.
 */
export class ChatInfoController {
  readonly client: ChatInfoClient;
  readonly getUser: () => ChatInfoUser | null;
  readonly getActiveConversation: () => ChatInfoConversation | null;
  readonly getConversationList: () => unknown;
  readonly getProfiles: ((userIds: readonly string[]) => Promise<Record<string, ChatInfoProfile> | null | undefined>) | null;
  readonly conversationTitle: ((conversation: ChatInfoConversation) => string | null | undefined) | null;
  readonly notify: (message: string) => void;
  readonly showModal: (html: string) => unknown;
  readonly window: ChatInfoWindow | null;
  readonly logger: ChatInfoControllerDependencies['logger'];
  readonly document: Document | undefined;
  readonly handleAction: (event: Event) => void;

  constructor({
    client,
    getUser = () => null,
    getActiveConversation = () => null,
    getConversationList = () => null,
    getProfiles = null,
    conversationTitle = null,
    notify = () => {},
    showModal = null,
    windowRef = globalThis.window as unknown as ChatInfoWindow,
    logger = null
  }: ChatInfoControllerDependencies) {
    this.client = client;
    this.getUser = getUser;
    this.getActiveConversation = getActiveConversation;
    this.getConversationList = getConversationList;
    this.getProfiles = getProfiles;
    this.conversationTitle = conversationTitle;
    this.notify = notify;
    this.showModal = showModal || ((html: string) => this.window?.showModal?.(html));
    this.window = windowRef;
    this.logger = logger;
    this.document = windowRef?.document || globalThis.document;
    this.handleAction = (event: Event): void => {
      const target = event.target as Element | null;
      const button = target?.closest?.('[data-rim-info-action]') as ChatInfoButton | null;
      if (!button) return;
      const action = button.dataset?.rimInfoAction;
      if (action === 'profile') { this.window?.closeModal?.(); void this.window?.openUserProfile?.(button.dataset?.userId || ''); }
      else if (action === 'add-member') { void this.addGroupMember(); }
      else if (action === 'enable-group-e2e') {
        this.window?.closeModal?.();
        this.window?.rimEnableE2EScope?.('group', button.dataset.conversationId || '');
      } else if (action === 'verify-e2e') {
        this.window?.closeModal?.(); this.window?.rimVerifyE2E?.();
      } else if (action === 'pinned') {
        this.window?.openPinnedMessages?.(); this.window?.closeModal?.();
      } else if (action === 'wallpaper') {
        this.window?.openPersonalWallpaper?.(); this.window?.closeModal?.();
      } else if (action === 'close') { this.window?.closeModal?.(); }
    };
  }

  #title(conversation: ChatInfoConversation): string {
    if (typeof this.conversationTitle === 'function') {
      try {
        return this.conversationTitle(conversation) || 'Чат';
      } catch {
        /* fall through */
      }
    }
    return conversation.title
      || (conversation.type === 'direct' ? 'Личная переписка' : 'Групповая беседа')
      || 'Чат';
  }

  async #loadProfiles(userIds: readonly string[]): Promise<Record<string, ChatInfoProfile>> {
    if (typeof this.getProfiles === 'function') {
      try {
        return (await this.getProfiles(userIds)) || {};
      } catch {
        /* fall through to direct query */
      }
    }
    if (!userIds.length) return {};
    const query = this.client.from('profiles')
      .select('id,username,display_name')
      .in('id', userIds) as ChatInfoQuery<ChatInfoProfile[]>;
    const { data, error } = await query;
    if (error) return {};
    const map: Record<string, ChatInfoProfile> = {};
    for (const row of data || []) {
      if (row.id) map[row.id] = row;
    }
    return map;
  }

  async open(): Promise<Result<{ conversationId: string; memberCount: number }>> {
    const conversation = this.getActiveConversation?.();
    if (!conversation?.id) return Err(new Error('Нет активного чата.'));

    const membersQuery = this.client.from('conversation_members')
      .select('user_id')
      .eq('conversation_id', conversation.id) as ChatInfoQuery<ChatInfoMember[]>;
    const { data: members, error } = await membersQuery;

    if (error) {
      this.notify?.(errorMessage(error, 'Не удалось загрузить участников'));
      return Err(error);
    }

    const memberRows = members || [];
    const profiles = await this.#loadProfiles(memberRows.map(member => member.user_id));
    // Opening a secret chat never waits for a peer-side accept/decline action.
    // Membership is established at creation; the Signal device exchange is independent.
    const title = escapeHtml(this.#title(conversation));
    const kind = conversation.type === 'group' ? 'Групповая беседа' : 'Личная переписка';
    const rows = memberRows.map(member => {
      const profile = profiles[member.user_id] || {};
      const name = escapeHtml(profile.display_name || profile.username || 'Участник');
      const username = escapeHtml(profile.username || '—');
      const glyph = escapeHtml((profile.display_name || profile.username || '?').slice(0, 1).toUpperCase());
      return `<button class="rim-info-member rim-info-member-button" type="button" data-rim-info-action="profile" data-user-id="${escapeHtml(member.user_id)}" aria-label="Открыть профиль ${name}">
        <div class="rim-info-avatar">${glyph}</div>
        <div class="rim-info-member-copy">
          <div class="rim-info-member-name">${name}</div>
          <div class="rim-info-member-user">@${username}</div>
        </div>
        <span class="rim-info-member-chevron" aria-hidden="true">›</span>
      </button>`;
    }).join('') || '<div class="empty-state">Участники не найдены.</div>';

    const groupAction = conversation.type === 'group'
      ? `<button class="action-btn rim-info-btn" type="button" data-rim-info-action="add-member">＋ Добавить участника</button>`
      : '';
    const groupE2ELabel = conversation.e2e_mode === 'required'
      ? 'Проверить защищённую связь участников'
      : conversation.e2e_mode === 'pending'
        ? 'Завершить настройку E2E'
        : 'Включить E2E';
    const e2eAction = conversation.type === 'group' && conversation.is_private === true
      ? '<button class="action-btn rim-info-btn rim-info-e2e" type="button" data-rim-info-action="enable-group-e2e" data-conversation-id="' + escapeHtml(conversation.id) + '">' + groupE2ELabel + '</button>'
      : conversation.type === 'direct' && conversation.is_secret === true && conversation.e2e_mode === 'required'
        ? '<button class="action-btn rim-info-btn rim-info-e2e" type="button" data-rim-info-action="verify-e2e">Проверить защищённую связь</button>'
        : '';
    const e2eInfo = conversation.type === 'group' && conversation.e2e_mode === 'pending'
      ? '<div class="rim-info-e2e-note"><b>Настройка E2E не завершена</b><br>Отправка открытого текста и вложений заблокирована до завершения защищённой настройки для участников группы.</div>'
      : conversation.type === 'direct' && conversation.is_secret === true && conversation.e2e_mode !== 'required'
        ? '<div class="rim-info-e2e-note"><b>⚠ Состояние секретной переписки не подтверждено</b><br>Обязательное E2E не подтверждено. Отправка сообщений остаётся заблокированной; Открытый текст не используется.</div>'
        : conversation.e2e_mode === 'required'
          ? '<div class="rim-info-e2e-note"><b>E2E-шифрование обязательно</b><br>Сообщения отправляются через Signal в зашифрованном виде и не сохраняются как обычный текст. Дополнительная проверка связи устройств не требуется для отправки первого сообщения и не заменяет сверку криптографического отпечатка собеседника.</div>'
          : '';

    this.showModal(`
  <div class="rim-info-card">
    <div class="rim-info-hero">
      <div class="rim-info-hero-avatar">${conversation.type === 'group' ? '♧' : '⚜'}</div>
      <h2 class="rim-info-title">${title}</h2>
      <div class="rim-info-sub">${kind} · ${memberRows.length} уч.</div>
    </div>
    ${e2eInfo}
    <div class="rim-info-section-label">Участники</div>
    <div class="rim-info-members">${rows}</div>
    <div class="rim-info-actions">
      <button class="action-btn rim-info-btn" type="button" data-rim-info-action="pinned">📌 Закреплённые</button>
      <button class="action-btn rim-info-btn" type="button" data-rim-info-action="wallpaper">🖼 Обои чата</button>
      ${e2eAction}
      ${groupAction}
      <button class="primary-btn rim-info-btn" type="button" data-rim-info-action="close">Закрыть</button>
    </div>
  </div>
    `);
    const modalCard = this.document?.getElementById?.('modalRoot')?.querySelector?.('.rim-info-card')
      || this.document?.querySelector?.('#modalRoot .rim-info-card');
    modalCard?.addEventListener?.('click', this.handleAction);

    this.logger?.info?.('chatInfo.opened', { conversationId: conversation.id, members: memberRows.length });
    return Ok({ conversationId: conversation.id, memberCount: memberRows.length });
  }

  async addGroupMember(): Promise<Result<{ cancelled: true } | { userId: string }>> {
    const conversation = this.getActiveConversation?.();
    if (!conversation?.id || conversation.type !== 'group') {
      return Err(new Error('Добавление доступно только в группе.'));
    }
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));

    const raw = this.window?.prompt?.('Username нового участника:');
    if (raw === null || raw === undefined) return Ok({ cancelled: true });
    const username = String(raw || '').trim().replace(/^@/, '');
    if (!username) return Ok({ cancelled: true });

    const profileQuery = this.client.from('profiles')
      .select('id')
      .eq('username', username)
      .maybeSingle() as Promise<DatabaseResponse<{ readonly id: string }>>;
    const { data: profile, error } = await profileQuery;

    if (error || !profile) {
      this.notify?.('Пользователь не найден.');
      return Err(error || new Error('Пользователь не найден.'));
    }

    const insertResult = await this.client.from('conversation_members')
      .insert({
        conversation_id: conversation.id,
        user_id: profile.id
      });
    if (insertResult.error) {
      this.notify?.('Не удалось добавить участника: ' + (insertResult.error.message || ''));
      return Err(insertResult.error);
    }

    this.notify?.('Участник добавлен.');
    await this.open();
    return Ok({ userId: profile.id });
  }
}
