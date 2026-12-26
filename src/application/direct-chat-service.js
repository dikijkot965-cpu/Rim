import { Err, Ok } from '../core/result.js';

/**
 * Direct-chat discovery and start boundary.
 * Owns profile lookup + start_direct_chat RPC; presentation stays on modal helpers.
 */
export class DirectChatService {
  constructor({
    client,
    getUser,
    notify = () => {},
    showProfile = null,
    reloadConversations = async () => {},
    openConversation = async () => {},
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.showProfile = showProfile;
    this.reloadConversations = reloadConversations;
    this.openConversation = openConversation;
    this.logger = logger;
    this.inFlight = new Set();
  }

  async exclusive(key, operation) {
    if (this.inFlight.has(key)) return Err(new Error('Операция уже выполняется.'));
    this.inFlight.add(key);
    try { return await operation(); }
    catch (error) { return Err(error); }
    finally { this.inFlight.delete(key); }
  }

  #isCurrentUser(userId) {
    return String(this.getUser?.()?.id ?? '') === String(userId);
  }

  async findByUsername(username) {
    const name = String(username ?? '').trim().replace(/^@/, '').toLowerCase();
    if (!name) return Err(new Error('Укажите username.'));

    return this.exclusive(`find:${name}`, async () => {
      const { data, error } = await this.client
        .from('profiles')
        .select('id,username,display_name,bio,avatar_url,avatar_path,show_online')
        .eq('username', name)
        .maybeSingle();
      if (error) return Err(error);
      if (!data) return Err(new Error('Пользователь не найден.'));

      if (data.avatar_path && !data.avatar_url) {
        try {
          const { data: signed } = await this.client.storage.from('avatars').createSignedUrl(data.avatar_path, 3600);
          if (signed?.signedUrl) data.avatar_url = signed.signedUrl;
        } catch { /* ignore */ }
      }

      try { this.showProfile?.(data); } catch (error) {
        this.logger?.warn?.('profile.show.failed', { message: error?.message });
      }
      return Ok(data);
    });
  }

  async startSecretWith(userId) {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    const currentUserId = String(user.id);
    const targetUserId = String(userId ?? '');
    if (!targetUserId || targetUserId === currentUserId) return Err(new Error('Нельзя создать секретный чат с самим собой.'));
    return this.exclusive(`secret:${currentUserId}:${targetUserId}`, async () => {
      const { data, error } = await this.client.rpc('rim_create_secret_direct_chat', { p_other_user: targetUserId });
      if (error) return Err(error);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      const conversationId = typeof data === 'string' ? data : data?.id;
      if (typeof conversationId !== 'string' || !conversationId.trim()) return Err(new Error('Supabase не вернул ID секретного диалога.'));
      await this.reloadConversations();
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      await this.openConversation(conversationId);
      return Ok(conversationId);
    });
  }

  async startWith(userId) {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    const currentUserId = String(user.id);
    const targetUserId = String(userId ?? '');
    if (!targetUserId) return Err(new Error('Не указан пользователь.'));
    if (targetUserId === currentUserId) return Err(new Error('Нельзя начать чат с самим собой.'));

    return this.exclusive(`start:${currentUserId}:${targetUserId}`, async () => {
      const { data, error } = await this.client.rpc('start_direct_chat', { other_user: targetUserId });
      if (error) return Err(error);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      const conversationId = typeof data === 'string' ? data : data?.id;
      if (typeof conversationId !== 'string' || !conversationId.trim()) return Err(new Error('Supabase не вернул ID диалога.'));
      await this.reloadConversations();
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      await this.openConversation(conversationId);
      return Ok(conversationId);
    });
  }
}
