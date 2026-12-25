import { createClientMessageId, normalizeClientMessageId } from '../../domain/message.ts';

export interface MessageRow {
  readonly id: string;
  readonly conversation_id: string;
  readonly sender_id: string;
  readonly body?: string | null;
  readonly created_at: string;
  readonly edited_at?: string | null;
  readonly image_path?: string | null;
  readonly reply_to_message_id?: string | null;
  readonly sticker_id?: string | null;
  readonly topic_id?: string | null;
  readonly forwarded_from_user_id?: string | null;
  readonly forwarded_from_message_id?: string | null;
  readonly forwarded_hide_sender?: boolean;
  readonly client_message_id?: string | null;
  readonly encryption_version?: number | null;
  readonly encrypted_payload?: unknown;
  readonly [key: string]: unknown;
}
export interface MessageCursor { readonly created_at: string; readonly id: string }
export interface MessageInsert {
  readonly conversation_id: string; readonly sender_id: string; readonly body?: string;
  readonly client_message_id?: string; readonly image_path?: string | null;
  readonly reply_to_message_id?: string | null; readonly sticker_id?: string | null;
  readonly topic_id?: string | null; readonly forwarded_from_user_id?: string | null;
  readonly forwarded_from_message_id?: string | null; readonly forwarded_hide_sender?: boolean;
  readonly encryption_version?: number | null; readonly encrypted_payload?: unknown;
}
export type RepositoryResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Error };
interface Response { readonly data: unknown; readonly error: unknown }
interface Query extends PromiseLike<Response> {
  select(value?: string): Query; eq(key: string, value: unknown): Query;
  order(key: string, options?: { ascending?: boolean }): Query; limit(value: number): Query;
  or(value: string): Query; ilike(key: string, value: string): Query;
  maybeSingle(): PromiseLike<Response>; single(): PromiseLike<Response>;
  upsert(value: Record<string, unknown>, options?: Record<string, unknown>): Query;
  update(value: Record<string, unknown>): Query; delete(): Query; insert(value: Record<string, unknown>): Query;
  abortSignal?(signal: AbortSignal): Query;
}
export interface SupabaseMessageClient { from(table: string): Query }

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const COLUMNS = 'id,conversation_id,sender_id,body,image_path,reply_to_message_id,created_at,edited_at,sticker_id,topic_id,forwarded_from_user_id,forwarded_from_message_id,forwarded_hide_sender,client_message_id,encryption_version,encrypted_payload';
const SEARCH_COLUMNS = 'id,conversation_id,sender_id,body,created_at,edited_at';
const ok = <T>(value: T): RepositoryResult<T> => Object.freeze({ ok: true, value });
const err = (cause: unknown): RepositoryResult<never> => {
  if (cause instanceof Error) return Object.freeze({ ok: false, error: cause });
  if (record(cause) && typeof cause.message === 'string') {
    return Object.freeze({ ok: false, error: Object.assign(new Error(cause.message), cause) });
  }
  return Object.freeze({ ok: false, error: new Error(String(cause ?? 'Repository error')) });
};
const limitOf = (value: unknown): number => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(number))) : DEFAULT_PAGE_SIZE;
};
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const rows = (value: unknown): MessageRow[] => Array.isArray(value) ? value.filter(record) as unknown as MessageRow[] : [];
const row = (value: unknown): MessageRow | null => record(value) && typeof value.id === 'string' && typeof value.conversation_id === 'string' ? value as unknown as MessageRow : null;
const canonical = (value: unknown): unknown => {
  if (value == null) return null;
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical((value as Record<string, unknown>)[key])]));
  return value;
};

export function messageCursor(message: Partial<MessageRow> | null | undefined): MessageCursor | null {
  return message?.created_at && message.id ? Object.freeze({ created_at: message.created_at, id: String(message.id) }) : null;
}
export function compareMessages(a: Pick<MessageRow, 'id' | 'created_at'>, b: Pick<MessageRow, 'id' | 'created_at'>): number {
  return new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || String(a.id).localeCompare(String(b.id));
}
export function mergeMessageEvent(input: readonly MessageRow[], payload: { eventType?: string; event?: string; old?: Partial<MessageRow>; new?: Partial<MessageRow> }): MessageRow[] {
  const event = payload.eventType || payload.event;
  const item = event === 'DELETE' ? payload.old : payload.new;
  if (!item?.id) return input as MessageRow[];
  const index = input.findIndex(value => String(value.id) === String(item.id));
  if (event === 'DELETE') return index < 0 ? input as MessageRow[] : input.filter(value => String(value.id) !== String(item.id));
  if (index < 0) return event === 'INSERT' ? [...input, item as MessageRow].sort(compareMessages) : input as MessageRow[];
  const next = input.slice();
  next[index] = { ...next[index], ...item } as MessageRow;
  return next.sort(compareMessages);
}

export class MessageRepository {
  readonly client: SupabaseMessageClient;
  readonly pageSize: number;
  readonly requestTimeoutMs: number;
  constructor(client: SupabaseMessageClient, options: { pageSize?: number; requestTimeoutMs?: number } = {}) {
    this.client = client;
    this.pageSize = limitOf(options.pageSize ?? DEFAULT_PAGE_SIZE);
    const timeout = Number(options.requestTimeoutMs ?? 12000);
    this.requestTimeoutMs = Number.isFinite(timeout) && timeout > 0 ? Math.max(1, Math.trunc(timeout)) : 12000;
  }
  async requestWithTimeout<T>(query: PromiseLike<T>, timeoutMs = this.requestTimeoutMs): Promise<T> {
    const candidate = query as PromiseLike<T> & { abortSignal?: (signal: AbortSignal) => PromiseLike<T> };
    const controller = typeof AbortController === 'undefined' ? null : new AbortController();
    const request = controller && typeof candidate.abortSignal === 'function' ? candidate.abortSignal(controller.signal) : query;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([Promise.resolve(request), new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => { controller?.abort(); reject(new Error('Истекло время ожидания сервера переписок. Проверьте соединение и повторите попытку.')); }, timeoutMs);
      })]);
    } finally { if (timer !== undefined) clearTimeout(timer); }
  }
  async getLatest(conversationId: string, options: { limit?: number } = {}): Promise<RepositoryResult<MessageRow[]>> {
    if (!conversationId) return err(new Error('conversationId is required'));
    try {
      const response = await this.requestWithTimeout(this.client.from('chat_messages').select(COLUMNS).eq('conversation_id', conversationId)
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limitOf(options.limit ?? this.pageSize)));
      if (response.error) return err(response.error);
      return ok(rows(response.data).reverse());
    } catch (error) { return err(error); }
  }
  async getBefore(conversationId: string, cursor: MessageCursor | null, options: { limit?: number } = {}): Promise<RepositoryResult<MessageRow[]>> {
    if (!conversationId || !cursor?.created_at || !cursor.id) return err(new Error('A valid conversation and message cursor are required'));
    const stamp = new Date(cursor.created_at);
    const id = String(cursor.id).replace(/[^a-zA-Z0-9-]/g, '');
    if (!Number.isFinite(stamp.getTime()) || !id) return err(new Error('Invalid message cursor'));
    try {
      const response = await this.requestWithTimeout(this.client.from('chat_messages').select(COLUMNS).eq('conversation_id', conversationId)
        .or('created_at.lt.' + stamp.toISOString() + ',and(created_at.eq.' + stamp.toISOString() + ',id.lt.' + id + ')')
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limitOf(options.limit ?? this.pageSize)));
      if (response.error) return err(response.error);
      return ok(rows(response.data).reverse());
    } catch (error) { return err(error); }
  }
  async getAfter(conversationId: string, cursor: MessageCursor | null, options: { limit?: number } = {}): Promise<RepositoryResult<MessageRow[]>> {
    if (!conversationId || !cursor?.created_at || !cursor.id) return err(new Error('A valid conversation and message cursor are required'));
    const stamp = new Date(cursor.created_at);
    const id = String(cursor.id).replace(/[^a-zA-Z0-9-]/g, '');
    if (!Number.isFinite(stamp.getTime()) || !id) return err(new Error('Invalid message cursor'));
    try {
      const response = await this.requestWithTimeout(this.client.from('chat_messages').select(COLUMNS).eq('conversation_id', conversationId)
        .or('created_at.gt.' + stamp.toISOString() + ',and(created_at.eq.' + stamp.toISOString() + ',id.gt.' + id + ')')
        .order('created_at', { ascending: true }).order('id', { ascending: true }).limit(limitOf(options.limit ?? this.pageSize)));
      if (response.error) return err(response.error);
      return ok(rows(response.data));
    } catch (error) { return err(error); }
  }
  async getById(conversationId: string, messageId: string): Promise<RepositoryResult<MessageRow>> {
    if (!conversationId || !messageId) return err(new Error('conversationId and messageId are required'));
    try {
      const response = await this.requestWithTimeout(this.client.from('chat_messages').select(COLUMNS).eq('conversation_id', conversationId).eq('id', messageId).maybeSingle());
      if (response.error) return err(response.error);
      const found = row(response.data);
      return found ? ok(found) : err(new Error('Сообщение не найдено в этой переписке.'));
    } catch (error) { return err(error); }
  }
  async searchInConversation(conversationId: string, rawQuery: unknown, options: { limit?: number } = {}): Promise<RepositoryResult<MessageRow[]>> {
    const search = String(rawQuery ?? '').trim().slice(0, 100);
    if (!conversationId || search.length < 2) return err(new Error('Для поиска нужно не менее двух символов.'));
    try {
      const scope = await this.requestWithTimeout(this.client.from('conversations').select('id,e2e_mode').eq('id', conversationId).maybeSingle());
      if (scope.error) return err(scope.error);
      if (!record(scope.data) || scope.data.e2e_mode !== 'off') return err(new Error('Поиск по тексту на сервере отключён для E2E-переписок. Локальный E2E-поиск ещё не подключён.'));
      const literal = search.replace(/[\\%_]/g, '\\$&');
      const response = await this.requestWithTimeout(this.client.from('chat_messages').select(SEARCH_COLUMNS).eq('conversation_id', conversationId)
        .ilike('body', '%' + literal + '%').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limitOf(options.limit ?? 30)));
      if (response.error) return err(response.error);
      return ok(rows(response.data));
    } catch (error) { return err(error); }
  }
  async getAround(conversationId: string, target: MessageRow, options: { limit?: number } = {}): Promise<RepositoryResult<{ rows: MessageRow[]; hasOlder: boolean; hasNewer: boolean }>> {
    if (!conversationId || !target?.created_at || !target.id) return err(new Error('Для перехода к сообщению не хватает идентификатора или даты.'));
    if (target.conversation_id && String(target.conversation_id) !== String(conversationId)) return err(new Error('Найденное сообщение относится к другой переписке.'));
    const stamp = new Date(target.created_at);
    const id = String(target.id).replace(/[^a-zA-Z0-9-]/g, '');
    if (!Number.isFinite(stamp.getTime()) || !id) return err(new Error('Некорректная дата или идентификатор найденного сообщения.'));
    const bounded = limitOf(options.limit ?? 25);
    try {
      const [before, after] = await Promise.all([
        this.requestWithTimeout(this.client.from('chat_messages').select(COLUMNS).eq('conversation_id', conversationId)
          .or('created_at.lt.' + stamp.toISOString() + ',and(created_at.eq.' + stamp.toISOString() + ',id.lt.' + id + ')')
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(bounded)),
        this.requestWithTimeout(this.client.from('chat_messages').select(COLUMNS).eq('conversation_id', conversationId)
          .or('created_at.gt.' + stamp.toISOString() + ',and(created_at.eq.' + stamp.toISOString() + ',id.gt.' + id + ')')
          .order('created_at', { ascending: true }).order('id', { ascending: true }).limit(bounded))
      ]);
      if (before.error) return err(before.error);
      if (after.error) return err(after.error);
      const older = rows(before.data), newer = rows(after.data);
      return ok({ rows: [...older.reverse(), target, ...newer], hasOlder: older.length === bounded, hasNewer: newer.length === bounded });
    } catch (error) { return err(error); }
  }
  async insert(payload: MessageInsert): Promise<RepositoryResult<MessageRow>> {
    if (!record(payload)) return err(new TypeError('Message payload must be an object.'));
    let clientMessageId: string;
    try { clientMessageId = normalizeClientMessageId(payload.client_message_id || createClientMessageId()); }
    catch (error) { return err(error); }
    const operation: Record<string, unknown> = { ...payload, client_message_id: clientMessageId };
    const defaults: Record<string, unknown> = { body: '', forwarded_hide_sender: false };
    const fields = ['conversation_id','sender_id','client_message_id','body','image_path','reply_to_message_id','sticker_id','topic_id','forwarded_from_user_id','forwarded_from_message_id','forwarded_hide_sender','encryption_version','encrypted_payload'];
    const matches = (existing: Record<string, unknown>): boolean => fields.every(field => {
      const expected = operation[field] == null ? (Object.hasOwn(defaults, field) ? defaults[field] : null) : operation[field];
      const actual = existing[field] == null ? (Object.hasOwn(defaults, field) ? defaults[field] : null) : existing[field];
      return JSON.stringify(canonical(actual)) === JSON.stringify(canonical(expected));
    });
    const conflict = (): RepositoryResult<never> => err(Object.assign(new Error('Этот client_message_id уже использован для другой операции. Сообщение не было перезаписано.'), { code: 'CLIENT_MESSAGE_ID_REUSED' }));
    try {
      const response = await this.requestWithTimeout(this.client.from('chat_messages').upsert(operation, { onConflict: 'sender_id,client_message_id', ignoreDuplicates: true }).select(COLUMNS).maybeSingle());
      if (response.error) return err(response.error);
      const inserted = row(response.data);
      if (inserted) return matches(inserted) ? ok(inserted) : conflict();
      const existing = await this.requestWithTimeout(this.client.from('chat_messages').select(COLUMNS).eq('sender_id', operation.sender_id).eq('client_message_id', clientMessageId).single());
      if (existing.error) return err(existing.error);
      const found = row(existing.data);
      if (!found) return err(new Error('Не удалось подтвердить результат идемпотентной отправки.'));
      return matches(found) ? ok(found) : conflict();
    } catch (error) { return err(error); }
  }
  async update(messageId: string, userId: string, body: string, conversationId?: string): Promise<RepositoryResult<{ id: string; body?: string; edited_at?: string }>> {
    try {
      let query = this.client.from('chat_messages').update({ body, edited_at: new Date().toISOString() }).eq('id', messageId).eq('sender_id', userId);
      if (conversationId) query = query.eq('conversation_id', conversationId);
      const response = await this.requestWithTimeout(query.select('id,body,edited_at').maybeSingle());
      if (response.error) return err(response.error);
      if (!record(response.data) || typeof response.data.id !== 'string') return err(new Error('Message was not found or cannot be edited'));
      return ok(response.data as { id: string; body?: string; edited_at?: string });
    } catch (error) { return err(error); }
  }
  async remove(messageId: string, userId: string, conversationId?: string): Promise<RepositoryResult<{ id: string }>> {
    try {
      let query = this.client.from('chat_messages').delete().eq('id', messageId).eq('sender_id', userId);
      if (conversationId) query = query.eq('conversation_id', conversationId);
      const response = await this.requestWithTimeout(query.select('id').maybeSingle());
      if (response.error) return err(response.error);
      if (!record(response.data) || typeof response.data.id !== 'string') return err(new Error('Message was not found or cannot be deleted'));
      return ok({ id: response.data.id });
    } catch (error) { return err(error); }
  }
  async react(input: { messageId: string; userId: string; emoji: string }): Promise<RepositoryResult<{ active: boolean; emoji: string }>> {
    const { messageId, userId, emoji } = input;
    if (!messageId || !userId || !emoji) return err(new Error('Reaction requires message, user and emoji.'));
    const value = emoji.trim();
    if (!value || value.length > 16) return err(new Error('Invalid reaction emoji.'));
    try {
      const existing = await this.requestWithTimeout(this.client.from('message_reactions').select('message_id').eq('message_id', messageId).eq('user_id', userId).eq('emoji', value).maybeSingle());
      if (existing.error) return err(existing.error);
      if (existing.data) {
        const removed = await this.requestWithTimeout(this.client.from('message_reactions').delete().eq('message_id', messageId).eq('user_id', userId).eq('emoji', value).select('message_id').maybeSingle());
        if (removed.error) return err(removed.error);
        if (!removed.data) return err(new Error('Не удалось снять реакцию. Обновите переписку и повторите попытку.'));
        return ok({ active: false, emoji: value });
      }
      const inserted = await this.requestWithTimeout(this.client.from('message_reactions').insert({ message_id: messageId, user_id: userId, emoji: value }));
      if (inserted.error) {
        if (record(inserted.error) && inserted.error.code === '23505') return ok({ active: true, emoji: value });
        return err(inserted.error);
      }
      return ok({ active: true, emoji: value });
    } catch (error) { return err(error); }
  }
}
