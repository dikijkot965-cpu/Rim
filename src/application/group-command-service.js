import { normalizeMemberRole } from '../domain/membership.js';
import { Err, Ok } from '../core/result.js';

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Group mutation boundary over existing Supabase RPCs / tables.
 */
export class GroupCommandService {
  inFlight = new Set();

  constructor({
    client,
    getUser,
    getConversations = () => [],
    notify = () => {},
    closeModal = () => {},
    afterCreate = async () => {},
    reopenSettings = async () => {},
    openConversation = async () => {},
    reloadConversations = async () => {},
    confirm = globalThis.confirm?.bind(globalThis),
    prompt = globalThis.prompt?.bind(globalThis),
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getConversations = getConversations;
    this.notify = notify;
    this.closeModal = closeModal;
    this.afterCreate = afterCreate;
    this.reopenSettings = reopenSettings;
    this.openConversation = openConversation;
    this.reloadConversations = reloadConversations;
    this.confirm = confirm || (() => true);
    this.prompt = prompt || (() => null);
    this.logger = logger;
  }

  #requireClient() {
    if (!this.client) throw new Error('Supabase client is unavailable.');
    return this.client;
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
        this.logger?.warn?.(`group.${event}.failed`, {
          ...details,
          message: error?.message || String(error)
        });
      } catch { /* logging must not change a committed mutation's result */ }
      return false;
    }
  }

  async create({
    title,
    memberUsernames = [],
    isPublic = false,
    isSecret = false,
    avatarFile = null
  } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;

    const groupTitle = String(title ?? '').trim();
    if (isSecret && isPublic) return Err(new Error('Секретная группа должна быть приватной.'));
    if (!groupTitle || groupTitle.length > 60) {
      return Err(new Error('Название группы должно содержать от 1 до 60 символов.'));
    }

    const names = [...new Set((Array.isArray(memberUsernames) ? memberUsernames : [])
      .map(name => String(name || '').trim().replace(/^@/, '').toLowerCase())
      .filter(Boolean))];

    return this.exclusive('group-create', async () => {
      let ids = [];
      if (names.length) {
        const { data, error } = await this.#requireClient()
          .from('profiles')
          .select('id,username')
          .in('username', names);
        if (error) return Err(error);
        const rows = Array.isArray(data) ? data.filter(isRecord) : [];
        const found = new Set(rows.map(row => String(row.username || '').toLowerCase()));
        if (names.some(name => !found.has(name))) {
          return Err(new Error('Проверь usernames участников: некоторые не найдены.'));
        }
        ids = [...new Set(rows.map(row => row.id).filter(id => typeof id === 'string' && id.length > 0))];
      }

      let avatarPath = null;
      if (avatarFile) {
        if (avatarFile.size > 3 * 1024 * 1024) {
          return Err(new Error('Аватар группы не должен превышать 3 МБ.'));
        }
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(avatarFile.type)) {
          return Err(new Error('Формат аватара не поддерживается.'));
        }
        const ext = (avatarFile.name?.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
        avatarPath = `${user.value.id}/groups/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await this.#requireClient().storage.from('avatars').upload(avatarPath, avatarFile, {
          contentType: avatarFile.type,
          upsert: false
        });
        if (uploadError) return Err(uploadError);
      }

      const cleanupAvatar = async () => {
        if (!avatarPath) return;
        await this.#runUiEffect('create.avatar_cleanup', async () => {
          const { error: cleanupError } = await this.#requireClient().storage.from('avatars').remove([avatarPath]);
          if (cleanupError) throw cleanupError;
        }, { path: avatarPath });
      };

      let created;
      try {
        created = await this.#requireClient().rpc('rim_create_group_chat_v2', {
          p_title: groupTitle,
          p_invited_users: ids,
          p_is_private: !isPublic,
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

      const createdRecord = isRecord(created.data) ? created.data : null;
      const conversationId = typeof created.data === 'string'
        ? created.data
        : typeof createdRecord?.id === 'string' ? createdRecord.id
          : typeof createdRecord?.conversation_id === 'string' ? createdRecord.conversation_id : null;
      if (!conversationId) {
        await cleanupAvatar();
        return Err(new Error('Сервер создал группу, но не вернул её идентификатор.'));
      }

      await this.#runUiEffect('create.modal_close', () => this.closeModal?.(), { conversationId });
      await this.#runUiEffect('create.refresh', () => this.afterCreate(conversationId), { conversationId });

      return Ok({ id: conversationId, is_private: !isPublic, is_secret: isSecret === true, e2e_mode: isSecret ? 'required' : 'off', avatar_path: avatarPath });
    });
  }

  async joinPublic(conversationId) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId) return Err(new Error('Не указана группа.'));

    return this.exclusive(`group-join-public:${conversationId}`, async () => {
      const { data, error } = await this.#requireClient().rpc('rim_group_join_public', {
        p_conversation_id: conversationId
      });
      if (error) return Err(error);
      const joinedId = typeof data === 'string' && data ? data : conversationId;
      await this.#runUiEffect('join.reload', () => this.reloadConversations(), { conversationId: joinedId });
      await this.#runUiEffect('join.open', () => this.openConversation(joinedId), { conversationId: joinedId });
      return Ok(joinedId);
    });
  }

  async saveSettings(conversationId, { title, description = '', isPrivate = true } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId) return Err(new Error('Не указана группа.'));
    const groupTitle = String(title ?? '').trim();
    const groupDescription = String(description ?? '');
    if (!groupTitle || groupTitle.length > 100) {
      return Err(new Error('Название группы должно содержать от 1 до 100 символов.'));
    }
    if (groupDescription.length > 1000) {
      return Err(new Error('Описание группы не должно превышать 1000 символов.'));
    }

    return this.exclusive(`group-save:${conversationId}`, async () => {
      const { data, error } = await this.#requireClient().rpc('rim_group_update_settings', {
        p_conversation_id: conversationId,
        p_title: groupTitle,
        p_description: groupDescription,
        p_is_private: isPrivate !== false,
        p_avatar_path: null
      });
      if (error) return Err(error);

      await this.#runUiEffect('settings.state', () => {
        const chat = (this.getConversations?.() || []).find(row => String(row.id) === String(conversationId));
        if (chat && isRecord(data)) Object.assign(chat, data);
      }, { conversationId });

      // The RPC has committed the settings. UI refresh failures must not turn a
      // successful mutation into an apparent save failure (and invite retries).
      await this.#runUiEffect('settings.modal_close', () => this.closeModal?.(), { conversationId });
      await this.#runUiEffect('settings.refresh', () => this.openConversation(conversationId), { conversationId });
      return Ok(data || true);
    });
  }

  async addMember(conversationId, username) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const name = String(username ?? '').trim();
    if (!conversationId || !name) return Err(new Error('Введите @username.'));

    return this.exclusive(`group-add:${conversationId}:${name}`, async () => {
      const { error } = await this.#requireClient().rpc('rim_group_add_member', {
        p_conversation_id: conversationId,
        p_username: name
      });
      if (error) return Err(error);
      await this.#runUiEffect('member.add.refresh', () => this.reopenSettings(conversationId), { conversationId });
      return Ok(true);
    });
  }

  async removeMember(conversationId, userId, { skipConfirm = false } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId || !userId) return Err(new Error('Не указан участник.'));
    if (!skipConfirm && !this.confirm('Удалить участника из группы?')) return Ok({ cancelled: true });

    return this.exclusive(`group-remove:${conversationId}:${userId}`, async () => {
      const { error } = await this.#requireClient().rpc('rim_group_remove_member', {
        p_conversation_id: conversationId,
        p_user_id: userId
      });
      if (error) return Err(error);
      await this.#runUiEffect('member.remove.refresh', () => this.reopenSettings(conversationId), { conversationId });
      return Ok(true);
    });
  }

  async setRole(conversationId, userId, role) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId || !userId || !role) return Err(new Error('Не указаны группа, участник или роль.'));
    const normalizedRole = normalizeMemberRole(role);

    return this.exclusive(`group-role:${conversationId}:${userId}`, async () => {
      const { error } = await this.#requireClient().rpc('rim_group_set_member_role', {
        p_conversation_id: conversationId,
        p_user_id: userId,
        p_role: normalizedRole
      });
      if (error) return Err(error);
      await this.#runUiEffect('member.role.refresh', () => this.reopenSettings(conversationId), { conversationId });
      return Ok(true);
    });
  }

  async leave(conversationId, { skipConfirm = false } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId) return Err(new Error('Не указана группа.'));
    if (!skipConfirm && !this.confirm('Покинуть группу?')) return Ok({ cancelled: true });

    return this.exclusive(`group-leave:${conversationId}`, async () => {
      const { error } = await this.#requireClient().rpc('rim_group_leave', { p_conversation_id: conversationId });
      if (error) return Err(error);
      await this.#runUiEffect('leave.reload', () => this.reloadConversations(), { conversationId });
      return Ok(true);
    });
  }

  async uploadAvatar(conversationId, file) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId || !file) return Err(new Error('Нет файла или группы.'));
    if (file.size > 3 * 1024 * 1024) return Err(new Error('Аватар группы не должен превышать 3 МБ.'));
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      return Err(new Error('Формат аватара не поддерживается.'));
    }

    return this.exclusive(`group-avatar:${conversationId}`, async () => {
      const ext = (file.name?.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
      const path = `${user.value.id}/groups/${conversationId}/${crypto.randomUUID()}.${ext}`;
      const { error: up } = await this.#requireClient().storage.from('avatars').upload(path, file, {
        contentType: file.type || 'image/jpeg',
        upsert: false
      });
      if (up) return Err(up);

      const cleanupUploadedAvatar = async () => this.#runUiEffect('avatar.cleanup', async () => {
        const { error: cleanupError } = await this.#requireClient().storage.from('avatars').remove([path]);
        if (cleanupError) throw cleanupError;
      }, { conversationId, path });

      let current;
      try {
        current = await this.#requireClient().from('conversations')
          .select('title,description,is_private')
          .eq('id', conversationId)
          .single();
      } catch (error) {
        await cleanupUploadedAvatar();
        return Err(error);
      }
      if (current.error) {
        await cleanupUploadedAvatar();
        return Err(current.error);
      }

      let updated;
      try {
        updated = await this.#requireClient().rpc('rim_group_update_settings', {
          p_conversation_id: conversationId,
          p_title: isRecord(current.data) && typeof current.data.title === 'string' ? current.data.title : 'Группа',
          p_description: isRecord(current.data) && typeof current.data.description === 'string' ? current.data.description : '',
          p_is_private: isRecord(current.data) ? current.data.is_private : true,
          p_avatar_path: path
        });
      } catch (error) {
        await cleanupUploadedAvatar();
        return Err(error);
      }
      if (updated.error) {
        await cleanupUploadedAvatar();
        return Err(updated.error);
      }

      const data = updated.data;
      await this.#runUiEffect('avatar.state', () => {
        const chat = (this.getConversations?.() || []).find(row => String(row.id) === String(conversationId));
        if (chat) chat.avatar_path = path;
      }, { conversationId });

      await this.#runUiEffect('avatar.refresh', () => this.reopenSettings(conversationId), { conversationId });
      return Ok(data || true);
    });
  }

  async createInvite(conversationId) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId) return Err(new Error('Не указана группа.'));

    return this.exclusive(`group-invite:${conversationId}`, async () => {
      const { data, error } = await this.#requireClient().rpc('rim_group_create_invite', {
        p_conversation_id: conversationId
      });
      if (error) return Err(error);
      await this.#runUiEffect('invite.create.refresh', () => this.reopenSettings(conversationId), { conversationId });
      return Ok(data);
    });
  }

  async revokeInvite(conversationId, { skipConfirm = false } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId) return Err(new Error('Не указана группа.'));
    if (!skipConfirm && !this.confirm('Отозвать ссылку приглашения?')) return Ok({ cancelled: true });

    return this.exclusive(`group-invite-revoke:${conversationId}`, async () => {
      const { error } = await this.#requireClient().rpc('rim_group_revoke_invite', {
        p_conversation_id: conversationId
      });
      if (error) return Err(error);
      await this.#runUiEffect('invite.revoke.refresh', () => this.reopenSettings(conversationId), { conversationId });
      return Ok(true);
    });
  }

  async transferOwner(conversationId, username, { skipConfirm = false } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId) return Err(new Error('Не указана группа.'));
    const name = String(username ?? '').trim().replace(/^@/, '');
    if (!name) return Ok({ cancelled: true });

    return this.exclusive(`group-transfer:${conversationId}`, async () => {
      const { data: profile, error: pe } = await this.#requireClient()
        .from('profiles')
        .select('id,username')
        .eq('username', name)
        .maybeSingle();
      if (pe) return Err(pe);
      if (!isRecord(profile)) return Err(new Error('Пользователь не найден.'));
      if (!skipConfirm && !this.confirm(`Передать владение группе пользователю @${String(profile.username ?? name)}? Это действие нельзя отменить автоматически.`)) {
        return Ok({ cancelled: true });
      }

      const { error } = await this.#requireClient().rpc('rim_group_transfer_owner', {
        p_conversation_id: conversationId,
        p_new_owner_id: profile.id
      });
      if (error) return Err(error);
      await this.#runUiEffect('owner-transfer.close', () => this.closeModal?.(), { conversationId });
      await this.#runUiEffect('owner-transfer.open', () => this.openConversation(conversationId), { conversationId });
      return Ok(true);
    });
  }

  async joinByInvite(code) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const value = String(code ?? '').trim();
    if (!value) return Ok({ cancelled: true });

    return this.exclusive(`group-join-invite:${value}`, async () => {
      const { data, error } = await this.#requireClient().rpc('rim_group_join_invite', { p_code: value });
      if (error) return Err(error);
      await this.#runUiEffect('invite.join.reload', () => this.reloadConversations(), { conversationId: data || null });
      if (typeof data === 'string' && data) await this.#runUiEffect('invite.join.open', () => this.openConversation(data), { conversationId: data });
      return Ok(data);
    });
  }
}
