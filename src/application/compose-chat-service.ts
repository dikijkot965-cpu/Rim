import { Err, Ok, type Result } from '../core/result.js';
import { validateUsername } from '../domain/username.js';
import type { ChatServiceClient, ChatServiceLogger, ChatServiceUser } from '../domain/chat-service-contracts.ts';

export interface ComposeChatServiceOptions {
  readonly client?: ChatServiceClient;
  readonly getUser?: () => ChatServiceUser | null;
  readonly notify?: (message: string) => void;
  readonly prompt?: ((message: string) => string | null) | null;
  readonly reloadConversations?: () => Promise<unknown>;
  readonly openConversation?: (conversationId: string) => Promise<unknown>;
  readonly startSecretWith?: ((userId: string) => Promise<Result<string, unknown>>) | null;
  readonly logger?: ChatServiceLogger | null;
}
export type ComposeChatResult = Result<string | { readonly cancelled: true }, unknown>;

function readConversationId(data: unknown): string | null {
  if (typeof data === 'string' && data.trim()) return data;
  if (typeof data === 'object' && data !== null && 'id' in data && typeof data.id === 'string' && data.id.trim()) return data.id;
  return null;
}

export class ComposeChatService {
  readonly client: ChatServiceClient | undefined;
  readonly getUser: (() => ChatServiceUser | null) | undefined;
  readonly notify: (message: string) => void;
  readonly prompt: (message: string) => string | null;
  readonly reloadConversations: () => Promise<unknown>;
  readonly openConversation: (conversationId: string) => Promise<unknown>;
  readonly startSecretWith: ((userId: string) => Promise<Result<string, unknown>>) | null;
  readonly logger: ChatServiceLogger | null;
  readonly inFlight: Set<string>;

  constructor({
    client, getUser, notify = () => {}, prompt = globalThis.prompt?.bind(globalThis),
    reloadConversations = async () => {}, openConversation = async () => {},
    startSecretWith = null, logger = null
  }: ComposeChatServiceOptions = {}) {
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

  #isCurrentUser(userId: string): boolean {
    return String(this.getUser?.()?.id ?? '') === userId;
  }

  async exclusive<T>(key: string, operation: () => Promise<Result<T, unknown>>): Promise<Result<T, unknown>> {
    if (this.inFlight.has(key)) return Err(new Error('Операция уже выполняется.'));
    this.inFlight.add(key);
    try { return await operation(); }
    catch (error: unknown) { return Err(error); }
    finally { this.inFlight.delete(key); }
  }

  async newDirect(): Promise<ComposeChatResult> {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    const currentUserId = String(user.id);
    const raw = this.prompt('Введи username пользователя без символа @:');
    if (raw === null) return Ok({ cancelled: true });
    if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
    const parsed = validateUsername(raw);
    if (!parsed.ok) {
      if (!String(raw || '').trim()) return Ok({ cancelled: true });
      return Err(new Error(parsed.error));
    }
    const username = parsed.username;
    return this.exclusive(`direct:${currentUserId}:${username}`, async () => {
      const { data: profile, error } = await this.client!.from('profiles')
        .select('id,username,display_name').eq('username', username).maybeSingle();
      if (error) return Err(error);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      if (!profile) return Err(new Error('Пользователь не найден.'));
      if (String(profile.id) === currentUserId) return Err(new Error('Нельзя создать переписку с самим собой.'));
      const { data, error: rpcError } = await this.client!.rpc('start_direct_chat', { other_user: profile.id });
      if (rpcError) return Err(rpcError);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      const conversationId = readConversationId(data);
      if (!conversationId) return Err(new Error('Supabase не вернул ID диалога.'));
      await this.reloadConversations();
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      await this.openConversation(conversationId);
      return Ok(conversationId);
    });
  }

  async newSecretDirect(): Promise<ComposeChatResult> {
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
      const { data: profile, error } = await this.client!.from('profiles')
        .select('id,username').eq('username', username).maybeSingle();
      if (error) return Err(error);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      if (!profile) return Err(new Error('Пользователь не найден.'));
      if (String(profile.id) === currentUserId) return Err(new Error('Нельзя создать секретный чат с самим собой.'));
      const result = await this.startSecretWith!(profile.id);
      if (!result.ok) return Err(result.error || new Error('Не удалось создать секретный чат.'));
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      return Ok(result.value);
    });
  }
}
