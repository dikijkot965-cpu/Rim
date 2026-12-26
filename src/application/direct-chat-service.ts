import { Err, Ok, type Result } from '../core/result.js';
import type { ChatServiceClient, ChatServiceLogger, ChatServiceProfile, ChatServiceUser } from '../domain/chat-service-contracts.ts';

export interface DirectChatServiceOptions {
  readonly client?: ChatServiceClient;
  readonly getUser?: () => ChatServiceUser | null;
  readonly notify?: (message: string) => void;
  readonly showProfile?: ((profile: ChatServiceProfile) => void) | null;
  readonly reloadConversations?: () => Promise<unknown>;
  readonly openConversation?: (conversationId: string) => Promise<unknown>;
  readonly logger?: ChatServiceLogger | null;
}
export class DirectChatService {
  readonly client: ChatServiceClient | undefined;
  readonly getUser: (() => ChatServiceUser | null) | undefined;
  readonly notify: (message: string) => void;
  readonly showProfile: ((profile: ChatServiceProfile) => void) | null;
  readonly reloadConversations: () => Promise<unknown>;
  readonly openConversation: (conversationId: string) => Promise<unknown>;
  readonly logger: ChatServiceLogger | null;
  readonly inFlight: Set<string>;

  constructor({
    client, getUser, notify = () => {}, showProfile = null,
    reloadConversations = async () => {}, openConversation = async () => {}, logger = null
  }: DirectChatServiceOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.showProfile = showProfile;
    this.reloadConversations = reloadConversations;
    this.openConversation = openConversation;
    this.logger = logger;
    this.inFlight = new Set();
  }

  async exclusive<T>(key: string, operation: () => Promise<Result<T, unknown>>): Promise<Result<T, unknown>> {
    if (this.inFlight.has(key)) return Err(new Error('Операция уже выполняется.'));
    this.inFlight.add(key);
    try { return await operation(); }
    catch (error: unknown) { return Err(error); }
    finally { this.inFlight.delete(key); }
  }

  #isCurrentUser(userId: string): boolean {
    return String(this.getUser?.()?.id ?? '') === userId;
  }

  async findByUsername(username: unknown): Promise<Result<ChatServiceProfile, unknown>> {
    const name = String(username ?? '').trim().replace(/^@/, '').toLowerCase();
    if (!name) return Err(new Error('Укажите username.'));
    return this.exclusive(`find:${name}`, async () => {
      const client = this.client;
      if (!client) return Err(new Error('Сервис переписок недоступен.'));
      const { data, error } = await client.from('profiles')
        .select('id,username,display_name,bio,avatar_url,avatar_path,show_online')
        .eq('username', name).maybeSingle();
      if (error) return Err(error);
      if (!data) return Err(new Error('Пользователь не найден.'));
      if (data.avatar_path && !data.avatar_url && client.storage) {
        try {
          const { data: signed } = await client.storage.from('avatars').createSignedUrl(data.avatar_path, 3600);
          if (signed?.signedUrl) data.avatar_url = signed.signedUrl;
        } catch { /* ignore optional avatar signing failure */ }
      }
      try { this.showProfile?.(data); } catch (error: unknown) {
        this.logger?.warn?.('profile.show.failed', { message: error instanceof Error ? error.message : String(error) });
      }
      return Ok(data);
    });
  }

  async startSecretWith(userId: unknown): Promise<Result<string, unknown>> {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    const currentUserId = String(user.id);
    const targetUserId = String(userId ?? '');
    if (!targetUserId || targetUserId === currentUserId) return Err(new Error('Нельзя создать секретный чат с самим собой.'));
    return this.exclusive(`secret:${currentUserId}:${targetUserId}`, async () => {
      const client = this.client;
      if (!client) return Err(new Error('Сервис переписок недоступен.'));
      const { data, error } = await client.rpc('rim_create_secret_direct_chat', { p_other_user: targetUserId });
      if (error) return Err(error);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      const conversationId = typeof data === 'string' ? data : (typeof data === 'object' && data !== null && 'id' in data && typeof data.id === 'string' ? data.id : null);
      if (!conversationId?.trim()) return Err(new Error('Supabase не вернул ID секретного диалога.'));
      await this.reloadConversations();
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      await this.openConversation(conversationId);
      return Ok(conversationId);
    });
  }

  async startWith(userId: unknown): Promise<Result<string, unknown>> {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    const currentUserId = String(user.id);
    const targetUserId = String(userId ?? '');
    if (!targetUserId) return Err(new Error('Не указан пользователь.'));
    if (targetUserId === currentUserId) return Err(new Error('Нельзя начать чат с самим собой.'));
    return this.exclusive(`start:${currentUserId}:${targetUserId}`, async () => {
      const client = this.client;
      if (!client) return Err(new Error('Сервис переписок недоступен.'));
      const { data, error } = await client.rpc('start_direct_chat', { other_user: targetUserId });
      if (error) return Err(error);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      const conversationId = typeof data === 'string' ? data : (typeof data === 'object' && data !== null && 'id' in data && typeof data.id === 'string' ? data.id : null);
      if (!conversationId?.trim()) return Err(new Error('Supabase не вернул ID диалога.'));
      await this.reloadConversations();
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      await this.openConversation(conversationId);
      return Ok(conversationId);
    });
  }
}
