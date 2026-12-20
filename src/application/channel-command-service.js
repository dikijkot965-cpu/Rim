import { normalizeChannelTitle, normalizeChannelHandle, normalizeChannelPostBody, canPublishToChannel, CHANNEL_MEMBER_ROLES } from '../domain/channel.js';
import { Err, Ok } from '../core/result.js';

/**
 * Application boundary for channel membership and moderation RPCs.
 * Does not invent SQL: delegates to existing Supabase RPC contracts.
 */
export class ChannelCommandService {
  constructor({
    client,
    getUser,
    notify = () => {},
    reloadDirectory = async () => {},
    reloadChannel = async () => {},
    reopenSettings = async () => {},
    getChannel = () => null,
    setChannel = () => {},
    confirm = globalThis.confirm?.bind(globalThis),
    prompt = globalThis.prompt?.bind(globalThis),
    closeModal = null,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.reloadDirectory = reloadDirectory;
    this.reloadChannel = reloadChannel;
    this.reopenSettings = reopenSettings;
    this.getChannel = getChannel;
    this.setChannel = setChannel;
    this.confirm = confirm || (() => true);
    this.prompt = prompt || (() => null);
    this.closeModal = closeModal;
    this.logger = logger;
    this.inFlight = new Set();
  }

  async create({
    title,
    description = '',
    username = null,
    isPublic = true,
    isSecret = false,
    avatarFile = null
  } = {}) {
    const current = this.getUser?.();
    if (!current?.id) return Err(new Error('Требуется вход в РИМ.'));

    const titleResult = normalizeChannelTitle(title);
    if (!titleResult.ok) return Err(new Error(titleResult.error));
    const channelTitle = titleResult.value;
    if (isSecret && isPublic) return Err(new Error('Секретный канал должен быть закрытым.'));

    let channelUsername = null;
    if (username != null && String(username).trim() !== '') {
      const handleResult = normalizeChannelHandle(username);
      if (!handleResult.ok) return Err(new Error(handleResult.error));
      channelUsername = handleResult.value;
    }

    const channelDescription = String(description || '').trim();
    if (channelDescription.length > 1000) {
      return Err(new Error('Описание канала не должно превышать 1000 символов.'));
    }

    return this.exclusive('channel-create', async () => {
      let avatarPath = null;
      if (avatarFile) {
        if (avatarFile.size > 3 * 1024 * 1024) {
          return Err(new Error('Аватар не должен превышать 3 МБ.'));
        }
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(avatarFile.type)) {
          return Err(new Error('Формат аватара не поддерживается.'));
        }
        const ext = (avatarFile.name?.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
        avatarPath = `${current.id}/channels/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await this.client.storage.from('avatars').upload(avatarPath, avatarFile, {
          contentType: avatarFile.type || 'image/jpeg',
          upsert: false
        });
        if (uploadError) return Err(uploadError);
      }

      const cleanupAvatar = async () => {
        if (!avatarPath) return;
        await this.#runUiEffect('create.avatar_cleanup', async () => {
          const { error: cleanupError } = await this.client.storage.from('avatars').remove([avatarPath]);
          if (cleanupError) throw cleanupError;
        }, { path: avatarPath });
      };

      let created;
      try {
        created = await this.client.rpc('rim_create_channel', {
          p_title: channelTitle,
          p_description: channelDescription,
          p_username: channelUsername,
          p_is_public: !!isPublic,
          p_avatar_path: avatarPath,
          p_e2e_enabled: isSecret === true
        });
      } catch (error) {
        await cleanupAvatar();
        return Err(error);
      }
      if (created.error) {
        await cleanupAvatar();
        return Err(created.error);
      }

      const channelId = typeof created.data === 'string'
        ? created.data
        : created.data?.id || created.data?.channel_id;
      if (!channelId) {
        await cleanupAvatar();
        return Err(new Error('Сервер создал канал, но не вернул его идентификатор.'));
      }

      await this.#runUiEffect('create.modal_close', () => this.closeModal?.(), { channelId });
      await this.#runUiEffect('create.directory_refresh', () => this.reloadDirectory?.(), { channelId });
      await this.#runUiEffect('create.open', () => this.reloadChannel?.(channelId), { channelId });

      return Ok({
        id: channelId,
        title: channelTitle,
        username: channelUsername,
        is_public: !!isPublic,
        e2e_mode: isSecret ? 'required' : 'off',
        avatar_path: avatarPath
      });
    });
  }

  async exclusive(key, operation) {
    if (this.inFlight.has(key)) return Err(new Error('Операция уже выполняется.'));
    this.inFlight.add(key);
    try { return await operation(); }
    catch (error) { return Err(error); }
    finally { this.inFlight.delete(key); }
  }

  #requireUser() {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    return Ok(user);
  }

  async #runUiEffect(event, operation, details = {}) {
    try {
      await operation();
      return true;
    } catch (error) {
      try {
        this.logger?.warn?.(`channel.${event}.failed`, {
          ...details,
          message: error?.message || String(error)
        });
      } catch { /* logging must not change a committed mutation's result */ }
      return false;
    }
  }

  async join(channelId) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!channelId) return Err(new Error('Не указан канал.'));

    return this.exclusive(`channel-join:${channelId}`, async () => {
      const { error } = await this.client.rpc('rim_channel_join', { p_channel_id: channelId });
      if (error) return Err(error);
      await this.#runUiEffect('join.directory', () => this.reloadDirectory(), { channelId });
      await this.#runUiEffect('join.channel', () => this.reloadChannel(channelId), { channelId });
      return Ok(true);
    });
  }

  async leave(channelId, { skipConfirm = false } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!channelId) return Err(new Error('Не указан канал.'));
    if (!skipConfirm && !this.confirm('Отписаться от канала?')) return Ok({ cancelled: true });

    return this.exclusive(`channel-leave:${channelId}`, async () => {
      const { error } = await this.client.rpc('rim_channel_leave', { p_channel_id: channelId });
      if (error) return Err(error);
      await this.#runUiEffect('leave.directory', () => this.reloadDirectory(), { channelId });
      await this.#runUiEffect('leave.channel', () => this.reloadChannel(channelId), { channelId });
      return Ok(true);
    });
  }

  async moderate(channelId, userId, action, {
    skipPrompts = false,
    durationHours = null,
    reason = ''
  } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!channelId || !userId) return Err(new Error('Не указан канал или пользователь.'));
    const normalized = String(action || '').toLowerCase();
    if (!['mute', 'kick', 'ban'].includes(normalized)) {
      return Err(new Error('Неизвестное действие модерации.'));
    }

    let hours = durationHours;
    let reasonText = reason;

    if (!skipPrompts) {
      if (normalized === 'mute') {
        const raw = this.prompt('Срок мута в часах (1–8760):', '24');
        if (raw === null) return Ok({ cancelled: true });
        hours = Number(raw);
        if (!Number.isInteger(hours) || hours < 1 || hours > 8760) {
          return Err(new Error('Укажите целое число часов от 1 до 8760.'));
        }
      } else if (!this.confirm(normalized === 'ban' ? 'Заблокировать пользователя?' : 'Удалить пользователя из подписчиков?')) {
        return Ok({ cancelled: true });
      }
      const reasonRaw = this.prompt('Причина (необязательно):', '');
      if (reasonRaw === null) return Ok({ cancelled: true });
      reasonText = reasonRaw || '';
    }

    return this.exclusive(`channel-mod:${channelId}:${userId}:${normalized}`, async () => {
      const { error } = await this.client.rpc('rim_channel_moderate_member', {
        p_channel_id: channelId,
        p_user_id: userId,
        p_action: normalized,
        p_reason: reasonText || '',
        p_duration_hours: normalized === 'mute' ? hours : null
      });
      if (error) return Err(error);
      await this.#runUiEffect('moderate.refresh', () => this.reopenSettings(), { channelId, userId });
      return Ok(true);
    });
  }

  async unrestrict(channelId, userId, action) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!channelId || !userId) return Err(new Error('Не указан канал или пользователь.'));
    const normalized = String(action || '').toLowerCase();
    if (!['unmute', 'unban'].includes(normalized)) {
      return Err(new Error('Неизвестное действие снятия ограничения.'));
    }

    return this.exclusive(`channel-unrestrict:${channelId}:${userId}:${normalized}`, async () => {
      const { error } = await this.client.rpc('rim_channel_moderate_member', {
        p_channel_id: channelId,
        p_user_id: userId,
        p_action: normalized,
        p_reason: null,
        p_duration_hours: null
      });
      if (error) return Err(error);
      await this.#runUiEffect('unrestrict.refresh', () => this.reopenSettings(), { channelId, userId });
      return Ok(true);
    });
  }

  async saveSettings(form = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const channel = this.getChannel?.() || null;
    if (!channel?.id) return Err(new Error('Канал не выбран.'));

    const titleResult = normalizeChannelTitle(form.title);
    if (!titleResult.ok) return Err(new Error(titleResult.error));
    const title = titleResult.value;
    const rawUsername = String(form.username ?? '').trim();
    const description = String(form.description ?? '').trim();
    const isPublic = form.isPublic === true || form.isPublic === 'true';
    const discussion = form.discussionConversationId || null;

    if (description.length > 1000) return Err(new Error('Описание канала не должно превышать 1000 символов.'));
    const handleResult = rawUsername ? normalizeChannelHandle(rawUsername) : { ok: true, value: '' };
    if (!handleResult.ok) return Err(new Error('Адрес канала: ' + handleResult.error));
    const username = handleResult.value;

    return this.exclusive(`channel-save:${channel.id}`, async () => {
      const { data, error } = await this.client
        .from('channels')
        .update({
          title,
          description: description || '',
          username: username || null,
          is_public: isPublic
        })
        .eq('id', channel.id)
        .select('*')
        .single();
      if (error) return Err(error);

      const { error: groupError } = await this.client.rpc('rim_set_channel_discussion', {
        p_channel_id: channel.id,
        p_conversation_id: discussion
      });

      const next = { ...(data || {}), discussion_conversation_id: discussion };
      await this.#runUiEffect('settings.state', () => this.setChannel?.(next), { channelId: channel.id });

      if (groupError) {
        return Ok({
          channel: next,
          warning: 'Настройки сохранены, но группа не привязана: ' + (groupError.message || groupError)
        });
      }

      await this.#runUiEffect('settings.refresh', () => this.reloadChannel(channel.id), { channelId: channel.id });
      return Ok({ channel: next });
    });
  }

  async saveTelegramSettings({ protectContent = false, showAuthorSignatures = false, reactionMode = 'all', allowedReactions = [] } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const channel = this.getChannel?.() || null;
    if (!channel?.id) return Err(new Error('Канал не выбран.'));
    const mode = String(reactionMode || 'all');
    if (!['all', 'limited', 'none'].includes(mode)) return Err(new Error('Неизвестный режим реакций.'));
    const reactions = [...new Set((Array.isArray(allowedReactions) ? allowedReactions : [])
      .map(value => String(value || '').trim()).filter(Boolean))];
    if (reactions.length > 20 || reactions.some(value => value.length > 16 || !/[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(value))) {
      return Err(new Error('Укажите не более 20 корректных эмодзи длиной до 16 символов.'));
    }
    if (mode === 'limited' && reactions.length === 0) return Err(new Error('Для выбранных реакций укажите хотя бы один эмодзи.'));

    return this.exclusive(`channel-telegram-settings:${channel.id}`, async () => {
      const { data, error } = await this.client.rpc('rim_channel_update_telegram_settings', {
        p_channel_id: channel.id,
        p_protect_content: protectContent === true,
        p_show_author_signatures: showAuthorSignatures === true,
        p_reaction_mode: mode,
        p_allowed_reactions: reactions.length ? reactions : ['👍', '❤️', '🔥', '👏', '🎉']
      });
      if (error) return Err(error);
      if (!data || typeof data !== 'object') return Err(new Error('Сервер не вернул сохранённые параметры публикаций.'));
      const next = { ...channel, telegram_settings: data };
      await this.#runUiEffect('telegram_settings.state', () => this.setChannel?.(next), { channelId: channel.id });
      await this.#runUiEffect('telegram_settings.feed_refresh', () => this.reloadChannel(channel.id), { channelId: channel.id });
      await this.#runUiEffect('telegram_settings.refresh', () => this.reopenSettings(), { channelId: channel.id });
      return Ok(data);
    });
  }

  async changeAvatar(file) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const channel = this.getChannel?.() || null;
    if (!channel?.id) return Err(new Error('Канал не выбран.'));
    if (!file) return Err(new Error('Файл не выбран.'));

    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type) || file.size > 3 * 1024 * 1024) {
      return Err(new Error('Выберите JPG, PNG, WEBP или GIF до 3 МБ.'));
    }

    return this.exclusive(`channel-avatar:${channel.id}`, async () => {
      const ext = (file.name?.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
      const path = `${user.value.id}/channels/${channel.id}/${crypto.randomUUID()}.${ext}`;
      const { error: up } = await this.client.storage.from('avatars').upload(path, file, {
        contentType: file.type,
        upsert: false
      });
      if (up) return Err(up);

      const cleanupUploadedAvatar = async () => this.#runUiEffect('avatar.cleanup', async () => {
        const { error: cleanupError } = await this.client.storage.from('avatars').remove([path]);
        if (cleanupError) throw cleanupError;
      }, { channelId: channel.id, path });

      let updated;
      try {
        updated = await this.client.from('channels').update({ avatar_path: path }).eq('id', channel.id);
      } catch (error) {
        await cleanupUploadedAvatar();
        return Err(error);
      }
      if (updated.error) {
        await cleanupUploadedAvatar();
        return Err(updated.error);
      }

      const next = { ...channel, avatar_path: path };
      await this.#runUiEffect('avatar.state', () => this.setChannel?.(next), { channelId: channel.id });
      await this.#runUiEffect('avatar.refresh', () => this.reloadChannel(channel.id), { channelId: channel.id });
      return Ok(next);
    });
  }

  async createInvite({ maxUses = null, days = null } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const channel = this.getChannel?.() || null;
    if (!channel?.id) return Err(new Error('Канал не выбран.'));

    let max = maxUses;
    let dayCount = days;
    if (max === undefined || max === null) {
      const maxRaw = this.prompt('Лимит использований (пусто — без лимита):', '');
      if (maxRaw === null) return Ok({ cancelled: true });
      max = maxRaw.trim() ? Number(maxRaw) : null;
    }
    if (max !== null && (!Number.isInteger(max) || max < 1 || max > 100000)) {
      return Err(new Error('Введите целое число от 1 до 100000.'));
    }
    if (dayCount === undefined || dayCount === null) {
      const daysRaw = this.prompt('Срок действия в днях (пусто — без срока):', '');
      if (daysRaw === null) return Ok({ cancelled: true });
      dayCount = daysRaw.trim() ? Number(daysRaw) : null;
    }
    if (dayCount !== null && (!Number.isInteger(dayCount) || dayCount < 1 || dayCount > 3650)) {
      return Err(new Error('Срок должен быть от 1 до 3650 дней.'));
    }

    const expires = dayCount ? new Date(Date.now() + dayCount * 86400000).toISOString() : null;
    return this.exclusive(`channel-invite:${channel.id}`, async () => {
      const { data, error } = await this.client.rpc('rim_channel_create_invite', {
        p_channel_id: channel.id,
        p_max_uses: max,
        p_expires_at: expires
      });
      if (error) return Err(error);
      const item = Array.isArray(data) ? data[0] : data;
      if (!item) return Err(new Error('Сервер не вернул код приглашения.'));
      return Ok(item);
    });
  }

  async revokeInvite(inviteId, { skipConfirm = false } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!inviteId) return Err(new Error('Не указано приглашение.'));
    if (!skipConfirm && !this.confirm('Отозвать приглашение?')) return Ok({ cancelled: true });

    return this.exclusive(`channel-invite-revoke:${inviteId}`, async () => {
      const { error } = await this.client.rpc('rim_channel_revoke_invite', { p_invite_id: inviteId });
      if (error) return Err(error);
      await this.#runUiEffect('invite.revoke.refresh', () => this.reopenSettings(), { inviteId });
      return Ok(true);
    });
  }

  async joinByInvite(code) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const value = String(code ?? '').trim();
    if (!value) return Ok({ cancelled: true });

    return this.exclusive(`channel-invite-join:${value}`, async () => {
      const { data, error } = await this.client.rpc('rim_channel_join_invite', { p_code: value });
      if (error) return Err(error);
      await this.#runUiEffect('invite.join.directory', () => this.reloadDirectory(), { channelId: data || null });
      if (data) await this.#runUiEffect('invite.join.channel', () => this.reloadChannel(data), { channelId: data });
      return Ok(data);
    });
  }

  async setMemberRoleByUsername({ username, role } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const channel = this.getChannel?.() || null;
    if (!channel?.id) return Err(new Error('Канал не выбран.'));
    const name = String(username ?? '').trim().replace(/^@/, '');
    if (!name) return Err(new Error('Введите username участника.'));
    const normalizedRole = String(role ?? '').trim();
    if (!Object.values(CHANNEL_MEMBER_ROLES).includes(normalizedRole)) {
      return Err(new Error('Недопустимая роль канала.'));
    }

    return this.exclusive(`channel-role:${channel.id}:${name}`, async () => {
      const { data: profile, error: profileError } = await this.client
        .from('profiles')
        .select('id,username')
        .eq('username', name)
        .maybeSingle();
      if (profileError) return Err(profileError);
      if (!profile) return Err(new Error('Пользователь не найден.'));

      const { data: changed, error } = await this.client.rpc('rim_channel_set_member_role', {
        p_channel_id: channel.id,
        p_user_id: profile.id,
        p_role: normalizedRole
      });
      if (error) return Err(error);
      if (!changed) return Err(new Error('Этот пользователь не состоит в канале.'));
      await this.#runUiEffect('role.refresh', () => this.reopenSettings(), { channelId: channel.id, username: name });
      return Ok(true);
    });
  }
}
