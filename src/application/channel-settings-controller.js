import { CHANNEL_MEMBER_ROLES } from '../domain/channel.js';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function formatWhen(value) {
  if (!value) return 'без срока';
  try {
    return 'до ' + new Date(value).toLocaleString('ru-RU');
  } catch {
    return 'без срока';
  }
}

export function renderChannelSettingsShell(channel, { canManageRoles = false } = {}) {
  const id = escapeHtml(channel.id);
  const title = escapeHtml(channel.title || '');
  const description = escapeHtml(channel.description || '');
  const username = escapeHtml(channel.username || '');
  const avatarUrl = typeof channel.avatar_url === 'string' ? channel.avatar_url.trim() : '';
  const avatarMarkup = avatarUrl
    ? `<img src="${escapeHtml(avatarUrl)}" alt="Аватар канала" loading="eager" referrerpolicy="no-referrer">`
    : '<span aria-hidden="true">⚜</span>';
  const e2eMode = channel.e2e_mode === 'required' ? 'Включено' : channel.e2e_mode === 'pending' ? 'Ожидает настройки' : 'Выключено';
  const roleManagement = canManageRoles ? [
    '<section class="rim-cs-card"><div class="rim-cs-card-heading"><span>Пригласительные ссылки</span><small>Управление доступом</small></div><p class="rim-cs-hint">Создавайте ссылки с ограничением по числу использований и сроку действия. Здесь же можно копировать и отзывать ранее созданные ссылки.</p>',
    '<button class="rim-cs-action-row" type="button" data-rim-cs-action="create-invite"><span class="rim-cs-action-icon">↗</span><span><b>Создать ссылку-приглашение</b><small>Настраиваемый лимит и срок действия</small></span><span class="rim-cs-chevron">›</span></button>',
    '<div id="rimChannelSettingsInvites" class="rim-cs-data-list" role="status">Загружаем приглашения…</div></section>',
    '<section class="rim-cs-card"><div class="rim-cs-card-heading"><span>Администраторы и роли</span><small>Назначение роли участнику</small></div>',
    '<label for="rimChannelRoleUsername">Username участника</label><input id="rimChannelRoleUsername" class="field" maxlength="32" placeholder="@username" autocomplete="off" autocapitalize="none" spellcheck="false">',
    `<label for="rimChannelRoleSelect">Роль в канале</label><select id="rimChannelRoleSelect" class="field"><option value="${CHANNEL_MEMBER_ROLES.ADMIN}">Администратор</option><option value="${CHANNEL_MEMBER_ROLES.MODERATOR}">Модератор</option><option value="${CHANNEL_MEMBER_ROLES.SUBSCRIBER}">Подписчик</option></select>`,
    '<button class="action-btn rim-cs-primary-action" type="button" data-rim-cs-action="set-role">Применить роль</button><p class="rim-cs-hint">Назначать роли может владелец канала. Владелец защищён от изменения собственной роли.</p></section>'
  ].join('') : '';
  return `<div class="rim-channel-settings rim-cs-telegram" data-channel-settings="${id}">
    <header class="rim-cs-header"><div><span class="rim-cs-eyebrow">УПРАВЛЕНИЕ КАНАЛОМ</span><h2 class="modal-title">Настройки канала</h2><p>Параметры, участники и управление публикациями</p></div><span class="rim-cs-header-icon" aria-hidden="true">⚙</span></header>
    <section class="rim-cs-profile"><div class="rim-cs-avatar" aria-label="Аватар канала">${avatarMarkup}</div><div class="rim-cs-profile-copy"><b>${title}</b><span>${channel.is_public ? 'Публичный канал' : 'Частный канал'}</span><small>${username ? '@' + username : 'Публичная ссылка не задана'}</small></div><button class="action-btn" type="button" data-rim-cs-action="pick-avatar">Изменить фото</button><input id="rimChannelAvatarFile" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden data-rim-cs-action="upload-avatar"></section>
    <section class="rim-cs-card"><div class="rim-cs-card-heading"><span>Основная информация</span><small>Видна посетителям канала</small></div>
      <label for="rimChTitle">Название канала</label><input id="rimChTitle" class="field" maxlength="80" required value="${title}" autocomplete="off">
      <label for="rimChDesc">Описание</label><textarea id="rimChDesc" class="field" rows="3" maxlength="1000">${description}</textarea><div class="rim-cs-hint">До 1000 символов.</div>
      <label for="rimChUsername">Публичная ссылка</label><div class="rim-cs-handle"><span>t.me/</span><input id="rimChUsername" class="field" maxlength="32" value="${username}" placeholder="имя_канала" autocomplete="off" autocapitalize="none" spellcheck="false"></div>
      <p class="rim-cs-hint">3–32 символа: латинские буквы, цифры и подчёркивание. Оставьте пустым, чтобы убрать публичный адрес.</p></section>
    <section class="rim-cs-card"><div class="rim-cs-card-heading"><span>Тип канала</span><small>Кто может найти канал</small></div>
      <label class="rim-cs-choice"><input id="rimChPublic" type="radio" name="rimChPublic" value="true" ${channel.is_public ? 'checked' : ''}><span><b>Публичный</b><small>Канал можно найти по ссылке и в поиске.</small></span></label>
      <label class="rim-cs-choice"><input type="radio" name="rimChPublic" value="false" ${!channel.is_public ? 'checked' : ''}><span><b>Частный</b><small>Доступ предоставляется через приглашение.</small></span></label>
      <div class="rim-cs-card-heading rim-cs-discussion-heading"><span>Обсуждение</span><small>Связанный групповой чат</small></div><select id="rimChGroup" class="field" disabled><option value="">Загрузка групп…</option></select>
      <p class="rim-cs-hint">Подключённая группа используется для обсуждений публикаций.</p></section>
    ${roleManagement}
    <section class="rim-cs-card"><div class="rim-cs-card-heading"><span>Подписчики</span><small>Управление аудиторией</small></div><div id="rimChannelSettingsMembers" class="rim-cs-data-list" role="status">Загружаем подписчиков…</div></section>
    <section class="rim-cs-card"><div class="rim-cs-card-heading"><span>Ограничения и блокировки</span><small>Модерация участников</small></div><div id="rimChannelSettingsModeration" class="rim-cs-data-list" role="status">Загружаем ограничения…</div><p class="rim-cs-hint">Мут временно ограничивает комментарии; удаление снимает подписку; бан блокирует повторную подписку.</p></section>
    <section class="rim-cs-card rim-cs-security-card"><div class="rim-cs-card-heading"><span>Конфиденциальность</span><small>Защита содержимого</small></div><div class="rim-cs-security-row"><span>Сквозное шифрование</span><b>${e2eMode}</b></div><p class="rim-cs-hint">Режим E2E управляется отдельным безопасным процессом. Настройки не позволяют отключить обязательное шифрование.</p></section>
    <footer class="rim-cs-footer"><button class="primary-btn" type="button" data-rim-cs-action="save">Сохранить изменения</button></footer>
  </div>`;
}

export function renderChannelMembers(members, channel) {
  const rows = Array.isArray(members) ? members : [];
  const admins = rows.filter(member => member.role === CHANNEL_MEMBER_ROLES.ADMIN).length;
  const moderators = rows.filter(member => member.role === CHANNEL_MEMBER_ROLES.MODERATOR).length;
  const subscribers = rows.filter(member => member.role === CHANNEL_MEMBER_ROLES.SUBSCRIBER).length;
  const summary = `<div class="rim-cs-member-stats" aria-label="Состав канала">
    <div><b>${rows.length.toLocaleString('ru-RU')}</b><span>Участников</span></div>
    <div><b>${admins.toLocaleString('ru-RU')}</b><span>Администраторов</span></div>
    <div><b>${moderators.toLocaleString('ru-RU')}</b><span>Модераторов</span></div>
    <div><b>${subscribers.toLocaleString('ru-RU')}</b><span>Подписчиков</span></div>
  </div>
  <div class="rim-cs-member-tools">
    <label class="rim-cs-member-search" for="rimChannelMemberSearch"><span aria-hidden="true">⌕</span><input id="rimChannelMemberSearch" type="search" placeholder="Имя или @username" autocomplete="off" aria-label="Поиск участников"></label>
    <select id="rimChannelMemberRoleFilter" class="field" aria-label="Фильтр по роли">
      <option value="all">Все роли</option><option value="${CHANNEL_MEMBER_ROLES.ADMIN}">Администраторы</option><option value="${CHANNEL_MEMBER_ROLES.MODERATOR}">Модераторы</option><option value="${CHANNEL_MEMBER_ROLES.SUBSCRIBER}">Подписчики</option>
    </select>
  </div>
  <p class="rim-cs-member-result" id="rimChannelMemberResult" aria-live="polite">${rows.length ? `Показано: ${rows.length}` : 'Участников пока нет.'}</p>`;
  if (!rows.length) return summary + '<div class="rim-cs-member-empty"><b>Пока никого нет</b><span>Подписчики появятся здесь после вступления в канал.</span></div>';
  const items = rows.map(member => {
    const profile = member.profile || {};
    const rawName = profile.display_name || profile.username || 'Участник';
    const rawUsername = profile.username || '';
    const name = escapeHtml(rawName);
    const username = escapeHtml(rawUsername || '—');
    const isOwner = String(member.user_id) === String(channel.owner_id);
    const roleValue = isOwner ? 'owner' : Object.values(CHANNEL_MEMBER_ROLES).includes(member.role) ? member.role : CHANNEL_MEMBER_ROLES.SUBSCRIBER;
    const roleLabel = isOwner ? 'Владелец' : roleValue === CHANNEL_MEMBER_ROLES.ADMIN ? 'Администратор' : roleValue === CHANNEL_MEMBER_ROLES.MODERATOR ? 'Модератор' : 'Подписчик';
    const role = escapeHtml(roleLabel);
    const searchText = escapeHtml(`${rawName} ${rawUsername} ${member.user_id || ''} ${roleLabel}`.toLocaleLowerCase('ru-RU'));
    const roleBadge = isOwner
      ? `<span class="rim-cs-owner-badge">${role}</span>`
      : `<span class="rim-cs-role-badge is-${roleValue}">${role}</span>`;
    const actions = isOwner
      ? ''
      : `<div class="rim-channel-member-actions">
          <button class="action-btn" type="button" aria-label="Ограничить комментарии участнику ${name}" data-rim-cs-action="moderate" data-channel-id="${escapeHtml(channel.id)}" data-user-id="${escapeHtml(member.user_id)}" data-mod-action="mute">Ограничить</button>
          <button class="action-btn" type="button" aria-label="Удалить участника ${name}" data-rim-cs-action="moderate" data-channel-id="${escapeHtml(channel.id)}" data-user-id="${escapeHtml(member.user_id)}" data-mod-action="kick">Удалить</button>
          <button class="action-btn danger-btn" type="button" aria-label="Заблокировать участника ${name}" data-rim-cs-action="moderate" data-channel-id="${escapeHtml(channel.id)}" data-user-id="${escapeHtml(member.user_id)}" data-mod-action="ban">Бан</button>
        </div>`;
    return `<div class="rim-channel-member rim-cs-member-row" data-search="${searchText}" data-role="${roleValue}">
      <div class="rim-cs-member-identity"><span class="rim-cs-member-avatar" aria-hidden="true">${escapeHtml(String(rawName).trim().slice(0,1).toUpperCase() || '•')}</span><span class="rim-cs-member-copy"><b>${name}</b><span>@${username}</span></span>${roleBadge}</div>${actions}
    </div>`;
  }).join('');
  return summary + '<div class="rim-cs-member-list">' + items + '</div><div class="rim-cs-member-empty" data-rim-cs-no-members hidden><b>Ничего не найдено</b><span>Измените запрос или выберите другую роль.</span></div>';
}
export function renderChannelModeration(rows, channelId, error) {
  if (error) return `<div class="notice">${escapeHtml(error.message || error)}</div>`;
  if (!rows?.length) return '<p class="feature-small">Активных ограничений нет.</p>';
  return rows.map(row => {
    const label = row.action === 'ban' ? 'Заблокирован' : 'Ограничен в комментариях';
    const undo = row.action === 'ban' ? 'unban' : 'unmute';
    return `<div class="rim-channel-member">
      <div><b>${escapeHtml(label)}</b><div class="feature-small">${escapeHtml(row.user_id)} · ${formatWhen(row.expires_at)}</div></div>
      <button class="action-btn" type="button" data-rim-cs-action="unrestrict" data-channel-id="${escapeHtml(channelId)}" data-user-id="${escapeHtml(row.user_id)}" data-mod-action="${escapeHtml(undo)}">Снять</button>
    </div>`;
  }).join('');
}

export function renderGroupOptions(groups, selectedId, groupsError) {
  let html = '<option value="">Не привязана</option>';
  for (const group of groups || []) {
    const selected = String(group.id) === String(selectedId) ? 'selected' : '';
    html += `<option value="${escapeHtml(group.id)}" ${selected}>${escapeHtml(group.title || 'Группа')}</option>`;
  }
  if (groupsError) html += '<option disabled>Не удалось загрузить группы</option>';
  return html;
}
export function renderChannelInvites(rows, channelId, error) {
  if (error) return `<div class="notice">${escapeHtml(error.message || error)}</div>`;
  if (!rows?.length) return '<p class="feature-small">Пригласительных ссылок пока нет.</p>';
  return rows.map(row => {
    const expired = row.expires_at && new Date(row.expires_at).getTime() <= Date.now();
    const status = row.revoked ? 'Отозвана' : expired ? 'Истекла' : 'Активна';
    const usage = row.max_uses == null ? String(row.uses_count || 0) : `${row.uses_count || 0} / ${row.max_uses}`;
    const revoke = row.revoked || expired ? '' : `<button class="action-btn danger-btn" type="button" data-rim-cs-action="revoke-invite" data-invite-id="${escapeHtml(row.id)}">Отозвать</button>`;
    return `<div class="rim-channel-member"><div><b>${escapeHtml(row.invite_code || 'Код недоступен')}</b><div class="feature-small">${escapeHtml(status)} · Использовано: ${escapeHtml(usage)} · ${escapeHtml(formatWhen(row.expires_at))}</div></div><div class="rim-channel-member-actions"><button class="action-btn" type="button" data-rim-cs-action="copy-invite" data-invite-code="${escapeHtml(row.invite_code || '')}">Копировать</button>${revoke}</div></div>`;
  }).join('');
}

/** Owns channel-settings open/read/render. Mutations stay on legacy window commands. */
export class ChannelSettingsController {
  constructor({
    repository,
    getUser,
    getChannel,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null,
    showModal = null,
    notify = null
  } = {}) {
    this.repository = repository;
    this.getUser = getUser;
    this.getChannel = getChannel || (() => this.window?.currentChannel || null);
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.notify = notify || ((message) => {
      const fn = this.window?.toast || this.window?.notify || this.window?.notifyMsg;
      if (typeof fn === 'function') fn(String(message ?? 'Неизвестная ошибка'));
      else console.info(String(message ?? 'Неизвестная ошибка'));
    });
    this.requestSequence = 0;
    this.clickHandler = this.#onClick.bind(this);
    this.changeHandler = this.#onChange.bind(this);
    this.inputHandler = this.#onInput.bind(this);
    this.boundRoot = null;
  }

  #say(message) {
    this.notify(message);
  }

  #bindRoot(root) {
    if (this.boundRoot === root) return;
    this.boundRoot?.removeEventListener?.('click', this.clickHandler);
    this.boundRoot?.removeEventListener?.('change', this.changeHandler);
    this.boundRoot?.removeEventListener?.('input', this.inputHandler);
    this.boundRoot = root;
    this.boundRoot?.addEventListener?.('click', this.clickHandler);
    this.boundRoot?.addEventListener?.('change', this.changeHandler);
    this.boundRoot?.addEventListener?.('input', this.inputHandler);
  }

  #onClick(event) {
    const el = event.target?.closest?.('[data-rim-cs-action]');
    if (!el || !this.boundRoot?.contains?.(el)) return;
    const action = el.dataset.rimCsAction;
    if (action === 'upload-avatar') return;

    switch (action) {
      case 'pick-avatar':
        this.document?.getElementById?.('rimChannelAvatarFile')?.click();
        break;
      case 'save':
        this.window?.rimSaveChannelSettings?.();
        break;
      case 'moderate':
        this.window?.rimModerateChannel?.(el.dataset.channelId, el.dataset.userId, el.dataset.modAction);
        break;
      case 'unrestrict':
        this.window?.rimChannelUnrestrict?.(el.dataset.channelId, el.dataset.userId, el.dataset.modAction);
        break;
      case 'create-invite':
        this.window?.rimChannelCreateInvite?.();
        break;
      case 'copy-invite':
        this.window?.rimChannelCopyInvite?.(el.dataset.inviteCode || '');
        break;
      case 'revoke-invite':
        this.window?.rimChannelRevokeInvite?.(el.dataset.inviteId || '');
        break;
      case 'set-role':
        this.window?.rimSetChannelMemberRoleByName?.();
        break;
      default:
        break;
    }
  }

  #onInput(event) {
    if (event.target?.id === 'rimChannelMemberSearch') this.#filterMembers();
  }

  #filterMembers() {
    const root = this.boundRoot;
    if (!root) return;
    const query = String(root.querySelector?.('#rimChannelMemberSearch')?.value || '').trim().toLocaleLowerCase('ru-RU');
    const role = root.querySelector?.('#rimChannelMemberRoleFilter')?.value || 'all';
    const rows = Array.from(root.querySelectorAll?.('.rim-cs-member-row') || []);
    let visible = 0;
    for (const row of rows) {
      const matchesText = !query || String(row.dataset?.search || '').includes(query);
      const matchesRole = role === 'all' || row.dataset?.role === role;
      const show = matchesText && matchesRole;
      row.hidden = !show;
      if (show) visible += 1;
    }
    const result = root.querySelector?.('#rimChannelMemberResult');
    if (result) result.textContent = rows.length ? `Показано: ${visible} из ${rows.length}` : 'Участников пока нет.';
    const empty = root.querySelector?.('[data-rim-cs-no-members]');
    if (empty) empty.hidden = visible !== 0 || rows.length === 0;
  }

  #onChange(event) {
    const input = event.target;
    if (!input) return;
    if (input.id === 'rimChannelMemberRoleFilter') { this.#filterMembers(); return; }
    if (input.id !== 'rimChannelAvatarFile' || !this.boundRoot?.contains?.(input)) return;
    const file = input.files?.[0];
    if (file) this.window?.rimChangeChannelAvatar?.(file);
  }

  async #resolveChannel() {
    let channel = this.getChannel?.();
    if (channel?.id) return channel;

    const id =
      this.window?.__rimCurrentChannelId ||
      this.document?.getElementById?.('rimChannelFull')?.dataset?.channelId ||
      null;
    if (!id || !this.repository?.client) return null;

    try {
      const { data, error } = await this.repository.client
        .from('channels')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      if (data) {
        this.window.currentChannel = data;
        try { this.window.__rimCurrentChannelId = data.id; } catch { /* ignore */ }
        return data;
      }
    } catch (error) {
      this.logger?.warn?.('channels.settings.resolve.failed', { message: error?.message });
    }
    return null;
  }

  async open() {
    const user = this.getUser?.();
    const channel = await this.#resolveChannel();
    if (!user?.id) {
      this.#say('Требуется вход в РИМ.');
      return null;
    }
    if (!channel?.id) {
      this.#say('Канал не выбран. Откройте канал и нажмите ⚙ снова.');
      return null;
    }

    const sequence = ++this.requestSequence;

    try {
      const manageResult = await this.repository.canManage(channel, user.id);
      if (sequence !== this.requestSequence) return null;
      if (!manageResult.ok) throw manageResult.error;
      if (!manageResult.value) {
        this.#say('Настройки доступны администраторам канала');
        return null;
      }

      const canManageRoles = String(channel.owner_id) === String(user.id) || this.window?.isImperator?.() === true;
      const html = renderChannelSettingsShell(channel, { canManageRoles });
      this.showModal(html);

      const safeId = String(channel.id).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const root = this.document?.querySelector?.(`.rim-channel-settings[data-channel-settings="${safeId}"]`)
        || this.document?.querySelector?.('.rim-channel-settings');
      if (root) this.#bindRoot(root);

      // Ancillary hydration after shell is visible — same contract as legacy.
      const ancillary = await this.repository.getAncillary(channel.id, { includeInvites: canManageRoles });
      if (sequence !== this.requestSequence) return null;
      if (!ancillary.ok) throw ancillary.error;

      const current = this.getChannel?.();
      if (!root || String(current?.id) !== String(channel.id)) return ancillary.value;

      const groupSelect = root.querySelector?.('#rimChGroup');
      if (groupSelect) {
        groupSelect.innerHTML = renderGroupOptions(
          ancillary.value.groups,
          channel.discussion_conversation_id,
          ancillary.value.groupsError
        );
        groupSelect.disabled = false;
      }

      const memberOut = root.querySelector?.('#rimChannelSettingsMembers');
      if (memberOut) memberOut.innerHTML = renderChannelMembers(ancillary.value.members, channel);

      const inviteOut = root.querySelector?.('#rimChannelSettingsInvites');
      if (inviteOut && canManageRoles) inviteOut.innerHTML = renderChannelInvites(ancillary.value.invites, channel.id, ancillary.value.invitesError);

      const modOut = root.querySelector?.('#rimChannelSettingsModeration');
      if (modOut) {
        modOut.innerHTML = renderChannelModeration(
          ancillary.value.moderation,
          channel.id,
          ancillary.value.moderationError
        );
      }

      return { channel, ...ancillary.value };
    } catch (error) {
      if (sequence !== this.requestSequence) return null;
      this.logger?.warn?.('channels.settings.open.failed', { message: error?.message });
      this.#say(error?.message || 'Не удалось открыть настройки канала.');
      return null;
    }
  }

  invalidate() {
    this.requestSequence += 1;
  }

  dispose() {
    this.invalidate();
    this.boundRoot?.removeEventListener?.('click', this.clickHandler);
    this.boundRoot?.removeEventListener?.('change', this.changeHandler);
    this.boundRoot?.removeEventListener?.('input', this.inputHandler);
    this.boundRoot = null;
  }
}
