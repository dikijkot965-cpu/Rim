import { CHANNEL_MEMBER_ROLES } from '../domain/channel.ts';
import { sanitizeChannelMediaUrl } from './channel-feed-input-policy.ts';

type ChannelId = string | number;
interface ChannelSettingsChannel { id: ChannelId; owner_id: ChannelId; title?: string | null; description?: string | null; username?: string | null; avatar_url?: string | null; e2e_mode?: string | null; is_public?: boolean; discussion_conversation_id?: ChannelId | null; }
interface ChannelSettingsMember { user_id: ChannelId; role?: string | null; profile?: { display_name?: string | null; username?: string | null } | null; }
interface ChannelModerationRow { action: string; user_id: ChannelId; expires_at?: string | null; }
interface ChannelGroupOption { id: ChannelId; title?: string | null; }
interface ChannelInviteRow { id: ChannelId; invite_code?: string | null; revoked?: boolean; expires_at?: string | null; max_uses?: number | null; uses_count?: number | null; }
interface ChannelSettingsPermissions { canManageRoles?: boolean; canManageTelegramBridge?: boolean; }

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  } as Record<string, string>)[character]);
}

function formatWhen(value: string | number | Date | null | undefined): string {
  if (!value) return 'без срока';
  try {
    const date = new Date(value instanceof Date ? value.getTime() : value);
    if (!Number.isFinite(date.getTime())) return 'без срока';
    return 'до ' + date.toLocaleString('ru-RU');
  } catch {
    return 'без срока';
  }
}

export function renderChannelSettingsShell(channel: ChannelSettingsChannel, { canManageRoles = false, canManageTelegramBridge = false }: ChannelSettingsPermissions = {}): string {
  const id = escapeHtml(channel.id);
  const title = escapeHtml(channel.title || '');
  const description = escapeHtml(channel.description || '');
  const username = escapeHtml(channel.username || '');
  const avatarUrl = sanitizeChannelMediaUrl(channel.avatar_url);
  const avatarMarkup = avatarUrl
    ? `<img src="${escapeHtml(avatarUrl)}" alt="Аватар канала" loading="eager" referrerpolicy="no-referrer">`
    : '<span aria-hidden="true">⚜</span>';
  const e2eMode = channel.e2e_mode === 'required' ? 'Включено' : channel.e2e_mode === 'pending' ? 'Ожидает настройки' : 'Выключено';
  const roleManagement = canManageRoles ? [
    '<section class="rim-cs-card" data-rim-cs-panel="access" hidden><div class="rim-cs-card-heading"><span>Пригласительные ссылки</span><small>Управление доступом</small></div><p class="rim-cs-hint">Создавайте ссылки с ограничением по числу использований и сроку действия. Здесь же можно копировать и отзывать ранее созданные ссылки.</p>',
    '<button class="rim-cs-action-row" type="button" data-rim-cs-action="create-invite"><span class="rim-cs-action-icon">↗</span><span><b>Создать ссылку-приглашение</b><small>Настраиваемый лимит и срок действия</small></span><span class="rim-cs-chevron">›</span></button>',
    '<div id="rimChannelSettingsInvites" class="rim-cs-data-list" role="status">Загружаем приглашения…</div></section>',
    '<section class="rim-cs-card" data-rim-cs-panel="access" hidden><div class="rim-cs-card-heading"><span>Администраторы и роли</span><small>Назначение роли участнику</small></div>',
    '<label for="rimChannelRoleUsername">Username участника</label><input id="rimChannelRoleUsername" class="field" maxlength="32" placeholder="@username" autocomplete="off" autocapitalize="none" spellcheck="false">',
    `<label for="rimChannelRoleSelect">Роль в канале</label><select id="rimChannelRoleSelect" class="field"><option value="${CHANNEL_MEMBER_ROLES.ADMIN}">Администратор</option><option value="${CHANNEL_MEMBER_ROLES.MODERATOR}">Модератор</option><option value="${CHANNEL_MEMBER_ROLES.SUBSCRIBER}">Подписчик</option></select>`,
    '<button class="action-btn rim-cs-primary-action" type="button" data-rim-cs-action="set-role">Применить роль</button><p class="rim-cs-hint">Назначать роли может владелец канала. Владелец защищён от изменения собственной роли.</p></section>'
  ].join('') : '';
  const telegramBridgeManagement = canManageTelegramBridge ? `
    <section class="rim-cs-card rim-cs-telegram-bridge" data-rim-cs-panel="integrations" hidden>
      <div class="rim-cs-card-heading"><span>Синхронизация с Telegram</span><small>RIM ↔ Telegram</small></div>
      <p class="rim-cs-hint">Публикации синхронизируются в обе стороны: Telegram → RIM и новые публикации RIM → Telegram. Бот должен быть администратором Telegram-канала.</p>
      <label for="rimTelegramBridgeSource">Username или ID Telegram-канала</label>
      <input id="rimTelegramBridgeSource" class="field" maxlength="256" placeholder="@channelname, t.me/channelname или -100…" autocomplete="off" autocapitalize="none" spellcheck="false">
      <button class="action-btn rim-cs-primary-action" type="button" data-rim-cs-action="telegram-bridge-create">Подключить Telegram-канал</button>
      <div id="rimTelegramBridgeList" class="rim-cs-data-list" role="status">Загружаем подключения…</div>
    </section>` : '';
  return `<div class="rim-channel-settings rim-cs-telegram" data-channel-settings="${id}">
    <header class="rim-cs-header"><div><span class="rim-cs-eyebrow">УПРАВЛЕНИЕ КАНАЛОМ</span><h2 class="modal-title">Настройки канала</h2><p>Параметры, участники и управление публикациями</p></div><span class="rim-cs-header-icon" aria-hidden="true">⚙</span><button class="rim-cs-close" type="button" aria-label="Закрыть настройки канала" data-rim-cs-action="close">×</button></header>
    <nav class="rim-cs-tabs" role="tablist" aria-label="Разделы настроек канала">
      <button type="button" role="tab" class="is-active" aria-selected="true" tabindex="0" data-rim-cs-tab="general">Общее</button>
      <button type="button" role="tab" aria-selected="false" tabindex="-1" data-rim-cs-tab="members">Участники</button>
      ${canManageRoles ? '<button type="button" role="tab" aria-selected="false" tabindex="-1" data-rim-cs-tab="access">Доступ и роли</button>' : ''}
      <button type="button" role="tab" aria-selected="false" tabindex="-1" data-rim-cs-tab="moderation">Модерация</button>
      ${canManageTelegramBridge ? '<button type="button" role="tab" aria-selected="false" tabindex="-1" data-rim-cs-tab="integrations">Интеграции</button>' : ''}
      <button type="button" role="tab" aria-selected="false" tabindex="-1" data-rim-cs-tab="security">Защита</button>
    </nav>
    <section class="rim-cs-profile" data-rim-cs-panel="general"><div class="rim-cs-avatar" aria-label="Аватар канала">${avatarMarkup}</div><div class="rim-cs-profile-copy"><b>${title}</b><span>${channel.is_public ? 'Публичный канал' : 'Частный канал'}</span><small>${username ? '@' + username : 'Публичная ссылка не задана'}</small></div><button class="action-btn" type="button" data-rim-cs-action="pick-avatar">Изменить фото</button><input id="rimChannelAvatarFile" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden data-rim-cs-action="upload-avatar"></section>
    <section class="rim-cs-card" data-rim-cs-panel="general"><div class="rim-cs-card-heading"><span>Основная информация</span><small>Видна посетителям канала</small></div>
      <label for="rimChTitle">Название канала</label><input id="rimChTitle" class="field" maxlength="80" required value="${title}" autocomplete="off">
      <label for="rimChDesc">Описание</label><textarea id="rimChDesc" class="field" rows="3" maxlength="1000">${description}</textarea><div class="rim-cs-hint">До 1000 символов.</div>
      <label for="rimChUsername">Публичная ссылка</label><div class="rim-cs-handle"><span>t.me/</span><input id="rimChUsername" class="field" maxlength="32" value="${username}" placeholder="имя_канала" autocomplete="off" autocapitalize="none" spellcheck="false"></div>
      <p class="rim-cs-hint">3–32 символа: латинские буквы, цифры и подчёркивание. Оставьте пустым, чтобы убрать публичный адрес.</p></section>
    <section class="rim-cs-card" data-rim-cs-panel="general"><div class="rim-cs-card-heading"><span>Тип канала</span><small>Кто может найти канал</small></div>
      <label class="rim-cs-choice"><input id="rimChPublic" type="radio" name="rimChPublic" value="true" ${channel.is_public ? 'checked' : ''}><span><b>Публичный</b><small>Канал можно найти по ссылке и в поиске.</small></span></label>
      <label class="rim-cs-choice"><input type="radio" name="rimChPublic" value="false" ${!channel.is_public ? 'checked' : ''}><span><b>Частный</b><small>Доступ предоставляется через приглашение.</small></span></label>
      <div class="rim-cs-card-heading rim-cs-discussion-heading"><span>Обсуждение</span><small>Связанный групповой чат</small></div><select id="rimChGroup" class="field" disabled><option value="">Загрузка групп…</option></select>
      <p class="rim-cs-hint">Подключённая группа используется для обсуждений публикаций.</p></section>
    ${roleManagement}
    ${telegramBridgeManagement}
    <section class="rim-cs-card" data-rim-cs-panel="members" hidden><div class="rim-cs-card-heading"><span>Подписчики</span><small>Управление аудиторией</small></div><div id="rimChannelSettingsMembers" class="rim-cs-data-list" role="status">Загружаем подписчиков…</div></section>
    <section class="rim-cs-card" data-rim-cs-panel="moderation" hidden><div class="rim-cs-card-heading"><span>Ограничения и блокировки</span><small>Модерация участников</small></div><div id="rimChannelSettingsModeration" class="rim-cs-data-list" role="status">Загружаем ограничения…</div><p class="rim-cs-hint">Мут временно ограничивает комментарии; удаление снимает подписку; бан блокирует повторную подписку.</p></section>
    <section class="rim-cs-card rim-cs-security-card" data-rim-cs-panel="security" hidden><div class="rim-cs-card-heading"><span>Конфиденциальность</span><small>Защита содержимого</small></div><div class="rim-cs-security-row"><span>Сквозное шифрование</span><b>${e2eMode}</b></div><p class="rim-cs-hint">Режим E2E управляется отдельным безопасным процессом. Настройки не позволяют отключить обязательное шифрование.</p></section>
    <footer class="rim-cs-footer"><button class="primary-btn" type="button" data-rim-cs-action="save">Сохранить изменения</button></footer>
  </div>`;
}

export function renderChannelMembers(members: ChannelSettingsMember[] | null | undefined, channel: ChannelSettingsChannel): string {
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
    const roleValue = isOwner ? 'owner' : Object.values(CHANNEL_MEMBER_ROLES).some(role => role === member.role) ? member.role : CHANNEL_MEMBER_ROLES.SUBSCRIBER;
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
export function renderChannelModeration(rows: ChannelModerationRow[] | null | undefined, channelId: ChannelId, error: any): string {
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

export function renderGroupOptions(groups: ChannelGroupOption[] | null | undefined, selectedId: ChannelId | null | undefined, groupsError: unknown): string {
  let html = '<option value="">Не привязана</option>';
  for (const group of groups || []) {
    const selected = String(group.id) === String(selectedId) ? 'selected' : '';
    html += `<option value="${escapeHtml(group.id)}" ${selected}>${escapeHtml(group.title || 'Группа')}</option>`;
  }
  if (groupsError) html += '<option disabled>Не удалось загрузить группы</option>';
  return html;
}
export function renderChannelInvites(rows: ChannelInviteRow[] | null | undefined, channelId: ChannelId, error: any): string {
  if (error) return `<div class="notice">${escapeHtml(error.message || error)}</div>`;
  if (!rows?.length) return '<p class="feature-small">Пригласительных ссылок пока нет.</p>';
  return rows.map(row => {
    const expiryTime = row.expires_at ? new Date(row.expires_at).getTime() : null;
    // Fail closed for malformed persisted expiry values: never present an
    // invalid invite as active or offer a misleading revoke action.
    const expired = expiryTime !== null && (!Number.isFinite(expiryTime) || expiryTime <= Date.now());
    const status = row.revoked ? 'Отозвана' : expired ? 'Истекла или недействительна' : 'Активна';
    const usage = row.max_uses == null ? String(row.uses_count || 0) : `${row.uses_count || 0} / ${row.max_uses}`;
    const revoke = row.revoked || expired ? '' : `<button class="action-btn danger-btn" type="button" data-rim-cs-action="revoke-invite" data-invite-id="${escapeHtml(row.id)}">Отозвать</button>`;
    return `<div class="rim-channel-member"><div><b>${escapeHtml(row.invite_code || 'Код недоступен')}</b><div class="feature-small">${escapeHtml(status)} · Использовано: ${escapeHtml(usage)} · ${escapeHtml(formatWhen(row.expires_at))}</div></div><div class="rim-channel-member-actions"><button class="action-btn" type="button" data-rim-cs-action="copy-invite" data-invite-code="${escapeHtml(row.invite_code || '')}">Копировать</button>${revoke}</div></div>`;
  }).join('');
}