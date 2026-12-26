import { Err, Ok } from '../core/result.js';
import { validateUsername } from '../domain/username.js';

/**
 * Compose entrypoints for new direct / group chats.
 */
export class ComposeChatService {
  constructor({
    client,
    getUser,
    notify = () => {},
    prompt = globalThis.prompt?.bind(globalThis),
    reloadConversations = async () => {},
    openConversation = async () => {},
    startSecretWith = null,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.prompt = prompt || (() => null);
    this.reloadConversations = reloadConversations;
    this.openConversation = openConversation;
    this.startSecretWith = startSecretWith;
    this.logger = logger;
    this.inFlight = new Set();
  }

  #isCurrentUser(userId) {
    return String(this.getUser?.()?.id ?? '') === String(userId);
  }

  async exclusive(key, operation) {
    if (this.inFlight.has(key)) return Err(new Error('Операция уже выполняется.'));
    this.inFlight.add(key);
    try { return await operation(); }
    catch (error) { return Err(error); }
    finally { this.inFlight.delete(key); }
  }

  async newDirect() {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    const currentUserId = String(user.id);
    const raw = this.prompt('Введи username пользователя без символа @:');
    if (raw === null) return Ok({ cancelled: true });
    if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
    const parsed = validateUsername(raw);
    if (!parsed.ok) {
      // Empty after trim → treat as cancel; invalid format → error
      if (!String(raw || '').trim()) return Ok({ cancelled: true });
      return Err(new Error(parsed.error));
    }
    const username = parsed.username;

    return this.exclusive(`direct:${currentUserId}:${username}`, async () => {
      const { data: profile, error } = await this.client
        .from('profiles')
        .select('id,username,display_name')
        .eq('username', username)
        .maybeSingle();
      if (error) return Err(error);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      if (!profile) return Err(new Error('Пользователь не найден.'));
      if (String(profile.id) === String(user.id)) {
        return Err(new Error('Нельзя создать переписку с самим собой.'));
      }
      const { data, error: rpcError } = await this.client.rpc('start_direct_chat', {
        other_user: profile.id
      });
      if (rpcError) return Err(rpcError);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      const conversationId = typeof data === 'string' ? data : data?.id;
      if (typeof conversationId !== 'string' || !conversationId.trim()) return Err(new Error('Supabase не вернул ID диалога.'));
      await this.reloadConversations();
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      await this.openConversation(conversationId);
      return Ok(conversationId);
    });
  }

  async newSecretDirect() {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    if (typeof this.startSecretWith !== 'function') return Err(new Error('Модуль секретных чатов пока недоступен.'));
    const currentUserId = String(user.id);
    const raw = this.prompt('Username пользователя для секретного чата:');
    if (raw === null) return Ok({ cancelled: true });
    if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
    const parsed = validateUsername(raw);
    if (!parsed.ok) {
      if (!String(raw || '').trim()) return Ok({ cancelled: true });
      return Err(new Error(parsed.error));
    }
    const username = parsed.username;
    return this.exclusive(`secret-direct:${currentUserId}:${username}`, async () => {
      const { data: profile, error } = await this.client.from('profiles')
        .select('id,username').eq('username', username).maybeSingle();
      if (error) return Err(error);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      if (!profile) return Err(new Error('Пользователь не найден.'));
      if (String(profile.id) === String(user.id)) return Err(new Error('Нельзя создать секретный чат с самим собой.'));
      const result = await this.startSecretWith(profile.id);
      if (!result?.ok) return Err(result?.error || new Error('Не удалось создать секретный чат.'));
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      return Ok(result.value);
    });
  }

}
