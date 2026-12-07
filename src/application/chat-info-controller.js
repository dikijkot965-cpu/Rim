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
 * Owns the chat-info modal: members list for the active conversation,
 * group add-member action, and the feature actions block (pinned + wallpaper).
 * Visual markup intentionally matches the legacy openChatInfo modal.
 */
export class ChatInfoController {
  constructor({
    client,
    getUser,
    getActiveConversation = () => null,
    getConversationList = () => null,
    getE2EScopeRepository = () => null,
    getProfiles = null,
    conversationTitle = null,
    notify = () => {},
    showModal = null,
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getActiveConversation = getActiveConversation;
    this.getConversationList = getConversationList;
    this.getE2EScopeRepository = getE2EScopeRepository;
    this.getProfiles = getProfiles;
    this.conversationTitle = conversationTitle;
    this.notify = notify;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.window = windowRef;
    this.logger = logger;
    this.document = windowRef?.document || globalThis.document;
    this.handleAction = event => {
      const button = event.target?.closest?.('[data-rim-info-action]');
      if (!button) return;
      const action = button.dataset?.rimInfoAction;
      if (action === 'add-member') { void this.addGroupMember(); }
      else if (action === 'enable-group-e2e') {
        this.window?.closeModal?.();
        this.window?.rimEnableE2EScope?.('group', button.dataset.conversationId || '');
      } else if (action === 'verify-e2e') {
        this.window?.closeModal?.(); this.window?.rimVerifyE2E?.();
      } else if (action === 'accept-secret-invitation' || action === 'cancel-secret-invitation' || action === 'decline-secret-invitation') {
        void this.#handleSecretInvitationAction(action);
      } else if (action === 'create-secret-chat') {
        this.window?.closeModal?.(); this.window?.startSecretChatWith?.(button.dataset.peerId || '');
      } else if (action === 'pinned') {
        this.window?.openPinnedMessages?.(); this.window?.closeModal?.();
      } else if (action === 'wallpaper') {
        this.window?.openPersonalWallpaper?.(); this.window?.closeModal?.();
      } else if (action === 'close') { this.window?.closeModal?.(); }
    };
  }

  async #handleSecretInvitationAction(action) {
    const conversation = this.getActiveConversation?.();
    if (!conversation?.id) return Err(new Error('Нет активного секретного чата.'));
    const repository = this.getE2EScopeRepository?.();
    if (!repository) return Err(new Error('Модуль управления секретными приглашениями недоступен.'));
    if (action !== 'accept-secret-invitation' && typeof this.window?.confirm === 'function') {
      const message = action === 'cancel-secret-invitation'
        ? 'Отменить приглашение и удалить пустую секретную переписку у обоих участников?'
        : 'Отклонить приглашение и удалить пустую секретную переписку у обоих участников?';
      if (!this.window.confirm(message)) return Ok({ cancelled: true });
    }
    const method = action === 'accept-secret-invitation'
      ? 'acceptDirectInvitation'
      : action === 'cancel-secret-invitation'
        ? 'cancelDirectInvitation'
        : 'declineDirectInvitation';
    let result;
    try {
      result = await repository[method]?.(conversation.id);
    } catch (error) {
      this.notify?.(error?.message || 'Не удалось изменить состояние приглашения.');
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
    if (!result?.ok) {
      this.notify?.(result?.error?.message || 'Не удалось изменить состояние приглашения.');
      return result || Err(new Error('Операция приглашения недоступна.'));
    }
    if (action === 'accept-secret-invitation') {
      this.notify?.('Секретное приглашение принято. Теперь можно проверять защищённое соединение.');
      try {
        const refreshed = await this.open();
        if (!refreshed.ok) this.notify?.(refreshed.error?.message || 'Приглашение принято, но сведения о чате не обновились.');
      } catch (error) {
        this.notify?.(error?.message || 'Приглашение принято, но сведения о чате не обновились.');
      }
    } else {
      this.notify?.(action === 'cancel-secret-invitation' ? 'Предложение секретного чата отменено.' : 'Секретное приглашение отклонено.');
      this.window?.closeModal?.();
      const conversationList = this.getConversationList?.();
      if (typeof conversationList?.load === 'function') {
        try {
          await conversationList.load();
        } catch (error) {
          this.notify?.('Приглашение удалено, но список переписок не удалось обновить: ' + (error?.message || 'ошибка загрузки'));
        }
      } else {
        this.window?.renderConversationList?.();
      }
      this.window?.backToChats?.();
    }
    return result;
  }

  #title(conversation) {
    if (typeof this.conversationTitle === 'function') {
      try {
        return this.conversationTitle(conversation) || 'Чат';
      } catch {
        /* fall through */
      }
    }
    return conversation?.title
      || (conversation?.type === 'direct' ? 'Личная переписка' : 'Групповая беседа')
      || 'Чат';
  }

  async #loadProfiles(userIds) {
    if (typeof this.getProfiles === 'function') {
      try {
        return (await this.getProfiles(userIds)) || {};
      } catch {
        /* fall through to direct query */
      }
    }
    if (!userIds?.length) return {};
    const { data, error } = await this.client
      .from('profiles')
      .select('id,username,display_name')
      .in('id', userIds);
    if (error) return {};
    const map = {};
    for (const row of data || []) map[row.id] = row;
    return map;
  }

  async open() {
    const conversation = this.getActiveConversation?.();
    if (!conversation?.id) return Err(new Error('Нет активного чата.'));

    const { data: members, error } = await this.client
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', conversation.id);

    if (error) {
      this.notify?.(error.message || 'Не удалось загрузить участников');
      return Err(error);
    }

    const profiles = await this.#loadProfiles((members || []).map(m => m.user_id));
    let secretInvitation = null;
    let secretInvitationError = null;
    if (conversation.type === 'direct' && conversation.is_secret === true) {
      if (conversation.e2e_mode !== 'required') {
        secretInvitationError = new Error('Нарушена конфигурация обязательного E2E.');
      } else {
        const repository = this.getE2EScopeRepository?.();
        if (!repository) {
          secretInvitationError = new Error('Проверка приглашения недоступна.');
        } else {
          const invitation = await repository.getDirectInvitationStatus(conversation.id);
          if (invitation.ok) secretInvitation = invitation.value;
          else secretInvitationError = invitation.error || new Error('Не удалось проверить приглашение.');
        }
      }
    }
    const title = escapeHtml(this.#title(conversation));
    const kind = conversation.type === 'group' ? 'Групповая беседа' : 'Личная переписка';
    const rows = (members || []).map(m => {
      const p = profiles[m.user_id] || {};
      const name = escapeHtml(p.display_name || p.username || 'Участник');
      const uname = escapeHtml(p.username || '—');
      const glyph = escapeHtml((p.display_name || p.username || '?').slice(0, 1).toUpperCase());
      return `<div class="rim-info-member">
        <div class="rim-info-avatar">${glyph}</div>
        <div class="rim-info-member-copy">
          <div class="rim-info-member-name">${name}</div>
          <div class="rim-info-member-user">@${uname}</div>
        </div>
      </div>`;
    }).join('') || '<div class="empty-state">Участники не найдены.</div>';

    const groupAction = conversation.type === 'group'
      ? `<button class="action-btn rim-info-btn" type="button" data-rim-info-action="add-member">＋ Добавить участника</button>`
      : '';
    const currentUserId = String(this.getUser?.()?.id || '');
    const peerUserId = (members || []).map(member => String(member.user_id || '')).find(id => id && id !== currentUserId) || '';
    const isSecretInvitationPending = conversation.type === 'direct'
      && conversation.is_secret === true
      && conversation.e2e_mode === 'required'
      && !secretInvitationError
      && secretInvitation?.accepted !== true;
    const isSecretInvitationCreator = isSecretInvitationPending
      && String(secretInvitation?.created_by || '') === currentUserId;
    const isSecretInvitationRecipient = isSecretInvitationPending && !isSecretInvitationCreator;
    const hasUnexpiredPairRelayEnvelopes = secretInvitation?.has_unexpired_pair_relay_envelopes === true;
    const hasInvitationMessages = secretInvitation?.has_messages === true;
    const canCancelSecretInvitation = isSecretInvitationCreator && secretInvitation?.can_cancel === true;
    const canDeclineSecretInvitation = isSecretInvitationRecipient && secretInvitation?.can_decline === true;
    const e2eAction = secretInvitationError
      ? ''
      : conversation.type === 'group' && conversation.is_private === true
      ? `<button class="action-btn rim-info-btn rim-info-e2e" type="button" data-rim-info-action="enable-group-e2e" data-conversation-id="${escapeHtml(conversation.id)}">${conversation.e2e_mode === 'required' ? '🔒 Проверить личности участников' : conversation.e2e_mode === 'pending' ? '🔒 Завершить настройку E2E' : '🔒 Включить E2E'}</button>`
      : isSecretInvitationPending
        ? (isSecretInvitationCreator
          ? (canCancelSecretInvitation ? `<button class="action-btn danger-btn rim-info-btn rim-info-e2e" type="button" data-rim-info-action="cancel-secret-invitation">Отменить приглашение</button>` : '')
          : `<button class="action-btn rim-info-btn rim-info-e2e" type="button" data-rim-info-action="accept-secret-invitation">Принять секретное приглашение</button>${canDeclineSecretInvitation ? '<button class="action-btn danger-btn rim-info-btn rim-info-e2e" type="button" data-rim-info-action="decline-secret-invitation">Отклонить приглашение</button>' : ''}`)
        : conversation.type === 'direct' && conversation.is_secret === true
          ? `<button class="action-btn rim-info-btn rim-info-e2e" type="button" data-rim-info-action="verify-e2e">🔒 Проверить личность собеседника</button>`
          : conversation.type === 'direct' && peerUserId
            ? `<button class="action-btn rim-info-btn rim-info-e2e" type="button" data-rim-info-action="create-secret-chat" data-peer-id="${escapeHtml(peerUserId)}">🔒 Создать отдельный секретный чат E2E</button>`
            : '';
    const e2eInfo = secretInvitationError
      ? `<div class="rim-info-e2e-note"><b>⚠ Состояние секретной переписки не подтверждено</b><br>Передача сообщений заблокирована до восстановления обязательного E2E и проверки согласия.</div>`
      : isSecretInvitationPending
        ? `<div class="rim-info-e2e-note"><b>🔒 Ожидается согласие собеседника</b><br>Секретная переписка не принимает сообщения до принятия приглашения.${hasUnexpiredPairRelayEnvelopes ? '<br>Отмена и отклонение временно недоступны: в E2E-ретрансляторе ещё сохраняются неистёкшие конверты для этой пары. Принятие приглашения доступно.' : ''}${hasInvitationMessages ? '<br>В переписке уже есть сообщения. Отмена и отклонение недоступны; принять приглашение можно.' : ''}</div>`
        : conversation.type === 'group' && conversation.e2e_mode === 'pending'
          ? `<div class="rim-info-e2e-note"><b>🔒 Настройка E2E не завершена</b><br>Отправка открытого текста и вложений заблокирована до завершения защищённой настройки для участников группы.</div>`
          : conversation.e2e_mode === 'required'
            ? `<div class="rim-info-e2e-note"><b>🔒 E2E-шифрование обязательно</b><br>Сообщения отправляются через Signal в зашифрованном виде и не сохраняются как обычный текст. Проверка личности ключей — отдельная дополнительная процедура.</div>`
            : '';


    this.showModal(`
  <div class="rim-info-card">
    <div class="rim-info-hero">
      <div class="rim-info-hero-avatar">${conversation.type === 'group' ? '♧' : '⚜'}</div>
      <h2 class="rim-info-title">${title}</h2>
      <div class="rim-info-sub">${kind} · ${(members || []).length} уч.</div>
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

    this.logger?.info?.('chatInfo.opened', { conversationId: conversation.id, members: (members || []).length });
    return Ok({ conversationId: conversation.id, memberCount: (members || []).length });
  }

  async addGroupMember() {
    const conversation = this.getActiveConversation?.();
    if (!conversation?.id || conversation.type !== 'group') {
      return Err(new Error('Добавление доступно только в группе.'));
    }
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));

    const raw = this.window?.prompt?.('Username нового участника:');
    if (raw === null) return Ok({ cancelled: true });
    const username = String(raw || '').trim().replace(/^@/, '');
    if (!username) return Ok({ cancelled: true });

    const { data: profile, error } = await this.client
      .from('profiles')
      .select('id')
      .eq('username', username)
      .maybeSingle();

    if (error || !profile) {
      this.notify?.('Пользователь не найден.');
      return Err(error || new Error('Пользователь не найден.'));
    }

    const { error: addError } = await this.client
      .from('conversation_members')
      .insert({
        conversation_id: conversation.id,
        user_id: profile.id
      });

    if (addError) {
      this.notify?.('Не удалось добавить участника: ' + (addError.message || ''));
      return Err(addError);
    }

    this.notify?.('Участник добавлен.');
    await this.open();
    return Ok({ userId: profile.id });
  }
}
