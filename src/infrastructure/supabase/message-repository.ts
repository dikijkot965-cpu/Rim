import { Err, Ok } from '../../core/result.js';
import { createClientMessageId, normalizeClientMessageId } from '../../domain/message.js';

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const MESSAGE_FIELDS = 'id,conversation_id,sender_id,body,image_path,reply_to_message_id,created_at,edited_at,sticker_id,topic_id,forwarded_from_user_id,forwarded_from_message_id,forwarded_hide_sender,client_message_id,encryption_version,encrypted_payload,deleted_at';
const SEARCH_FIELDS = 'id,conversation_id,sender_id,body,created_at,edited_at,deleted_at';
const MUTATION_FIELDS = [
  'conversation_id', 'sender_id', 'client_message_id', 'body', 'image_path',
  'reply_to_message_id', 'sticker_id', 'topic_id', 'forwarded_from_user_id',
  'forwarded_from_message_id', 'forwarded_hide_sender', 'encryption_version',
  'encrypted_payload'
] as const;

export interface MessageCursor {
  readonly created_at: string;
  readonly id: string;
}

export interface MessageRow {
  readonly id: string | number;
  readonly created_at: string;
  readonly conversation_id?: string;
  readonly sender_id?: string;
  readonly body?: string;
  readonly deleted_at?: string | null;
  readonly [field: string]: unknown;
}

export interface MessageEventPayload {
  readonly eventType?: string;
  readonly event?: string;
  readonly old?: MessageRow | null;
  readonly new?: MessageRow | null;
}

export interface MessageWindow {
  readonly rows: MessageRow[];
  readonly hasOlder: boolean;
  readonly hasNewer: boolean;
}

export interface MessageReactionInput {
  readonly messageId: string;
  readonly userId: string;
  readonly emoji: string;
}

export interface MessageRepositoryOptions {
  readonly pageSize?: number;
  readonly requestTimeoutMs?: number;
}

interface DatabaseError extends Error {
  readonly code?: string;
  readonly details?: string;
  readonly hint?: string;
}

interface DatabaseResponse {
  readonly data: unknown;
  readonly error: DatabaseError | null;
}

interface QueryBuilder extends PromiseLike<DatabaseResponse> {
  select(columns: string): QueryBuilder;
  eq(column: string, value: unknown): QueryBuilder;
  in(column: string, values: readonly unknown[]): QueryBuilder;
  or(filters: string): QueryBuilder;
  order(column: string, options: { readonly ascending: boolean }): QueryBuilder;
  limit(count: number): QueryBuilder;
  maybeSingle(): QueryBuilder;
  single(): QueryBuilder;
  ilike(column: string, pattern: string): QueryBuilder;
  upsert(values: Record<string, unknown>, options: { readonly onConflict: string; readonly ignoreDuplicates: boolean }): QueryBuilder;
  update(values: Record<string, unknown>): QueryBuilder;
  delete(): QueryBuilder;
  insert(values: Record<string, unknown>): QueryBuilder;
  abortSignal?(signal: AbortSignal): QueryBuilder;
}

export interface MessageRepositoryClient {
  from(table: 'chat_messages' | 'conversations' | 'message_reactions' | 'chat_message_attachments'): QueryBuilder;
  storage?: { from(bucket: string): { remove(paths: string[]): Promise<{ readonly data: unknown; readonly error: DatabaseError | null }> } };
}

function normalizeLimit(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return DEFAULT_PAGE_SIZE;
  return Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(number)));
}

function isMessageRow(value: unknown): value is MessageRow {
  return typeof value === 'object' && value !== null
    && 'id' in value && (typeof value.id === 'string' || typeof value.id === 'number')
    && 'created_at' in value && typeof value.created_at === 'string';
}

function rowsFrom(value: unknown): MessageRow[] {
  return Array.isArray(value) ? value as MessageRow[] : [];
}

function asDatabaseError(error: unknown): DatabaseError {
  if (error instanceof Error) return error as DatabaseError;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = String(error.message || 'Ошибка базы данных.');
    return Object.assign(new Error(message), error) as DatabaseError;
  }
  return new Error(String(error || 'Неизвестная ошибка базы данных.'));
}

function canonical(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value).sort().map(key => [key, canonical((value as Record<string, unknown>)[key])])
    );
  }
  return value;
}

function safeCursorId(value: unknown): string {
  return String(value ?? '').replace(/[^a-zA-Z0-9-]/g, '');
}

export function messageCursor(message: MessageRow | null | undefined): MessageCursor | null {
  if (!message?.created_at || !message?.id) return null;
  return Object.freeze({ created_at: message.created_at, id: String(message.id) });
}

export function mergeMessageEvent(
  rows: MessageRow[],
  payload: MessageEventPayload | null | undefined
): MessageRow[] {
  const event = payload?.eventType || payload?.event;
  const record = event === 'DELETE' ? payload?.old : payload?.new;
  if (!record?.id) return rows;
  const index = rows.findIndex(item => String(item.id) === String(record.id));
  if (event === 'DELETE') {
    return index < 0 ? rows : rows.filter(item => String(item.id) !== String(record.id));
  }
  if (index < 0) return event === 'INSERT' ? [...rows, record].sort(compareMessages) : rows;
  const next = rows.slice();
  next[index] = { ...next[index], ...record };
  return next.sort(compareMessages);
}

export function compareMessages(a: MessageRow, b: MessageRow): number {
  const time = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  if (time) return time;
  return String(a.id).localeCompare(String(b.id));
}

export class MessageRepository {
  readonly client: MessageRepositoryClient;
  readonly pageSize: number;
  readonly requestTimeoutMs: number;

  constructor(client: MessageRepositoryClient, options: MessageRepositoryOptions = {}) {
    const { pageSize = DEFAULT_PAGE_SIZE, requestTimeoutMs = 12000 } = options;
    this.client = client;
    this.pageSize = normalizeLimit(pageSize);
    const timeout = Number(requestTimeoutMs);
    this.requestTimeoutMs = Number.isFinite(timeout) && timeout > 0
      ? Math.max(1, Math.trunc(timeout))
      : 12000;
  }

  async requestWithTimeout(query: QueryBuilder | PromiseLike<DatabaseResponse>, timeoutMs = this.requestTimeoutMs): Promise<DatabaseResponse> {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const abortableQuery = query as QueryBuilder;
    const request = controller && typeof abortableQuery?.abortSignal === 'function'
      ? abortableQuery.abortSignal(controller.signal)
      : query;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        request,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            controller?.abort?.();
            reject(Object.assign(new Error('Истекло время ожидания сервера переписок. Проверьте соединение и повторите попытку.'), { code: 'TIMEOUT' }));
          }, timeoutMs);
        })
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  async getLatest(conversationId: string, { limit = this.pageSize }: { readonly limit?: number } = {}) {
    if (!conversationId) return Err(new Error('conversationId is required'));
    const query = this.client.from('chat_messages')
      .select(MESSAGE_FIELDS)
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(normalizeLimit(limit));
    let response: DatabaseResponse;
    try { response = await this.requestWithTimeout(query); } catch (error) { return Err(asDatabaseError(error)); }
    if (response.error) return Err(response.error);
    return Ok(rowsFrom(response.data).reverse());
  }

  async getBefore(conversationId: string, cursor: MessageCursor | null, { limit = this.pageSize }: { readonly limit?: number } = {}) {
    if (!conversationId || !cursor?.created_at || !cursor?.id) return Err(new Error('A valid conversation and message cursor are required'));
    const stamp = new Date(cursor.created_at);
    if (!Number.isFinite(stamp.getTime())) return Err(new Error('Invalid message cursor timestamp'));
    const safeId = safeCursorId(cursor.id);
    if (!safeId) return Err(new Error('Invalid message cursor id'));
    const query = this.client.from('chat_messages')
      .select(MESSAGE_FIELDS)
      .eq('conversation_id', conversationId)
      .or(`created_at.lt.${stamp.toISOString()},and(created_at.eq.${stamp.toISOString()},id.lt.${safeId})`)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(normalizeLimit(limit));
    let response: DatabaseResponse;
    try { response = await this.requestWithTimeout(query); } catch (error) { return Err(asDatabaseError(error)); }
    if (response.error) return Err(response.error);
    return Ok(rowsFrom(response.data).reverse());
  }

  async getByIds(conversationId: string, messageIds: readonly (string | number)[]) {
    try {
      const ids = [...new Set(messageIds.map(value => String(value)).filter(Boolean))];
      if (!ids.length) return Ok([]);
      const rows: MessageRow[] = [];
      for (let offset = 0; offset < ids.length; offset += 100) {
        const batch = ids.slice(offset, offset + 100);
        const query = this.client.from('chat_messages')
          .select(MESSAGE_FIELDS)
          .eq('conversation_id', conversationId)
          .in('id', batch);
        const response = await this.requestWithTimeout(query);
        if (response.error) return Err(response.error);
        rows.push(...rowsFrom(response.data));
      }
      return Ok(rows);
    } catch (error) {
      return Err(asDatabaseError(error));
    }
  }

  async getAfter(conversationId: string, cursor: MessageCursor | null, { limit = this.pageSize }: { readonly limit?: number } = {}) {
    if (!conversationId || !cursor?.created_at || !cursor?.id) return Err(new Error('A valid conversation and message cursor are required'));
    const stamp = new Date(cursor.created_at);
    if (!Number.isFinite(stamp.getTime())) return Err(new Error('Invalid message cursor timestamp'));
    const safeId = safeCursorId(cursor.id);
    if (!safeId) return Err(new Error('Invalid message cursor id'));
    const query = this.client.from('chat_messages')
      .select(MESSAGE_FIELDS)
      .eq('conversation_id', conversationId)
      .or(`created_at.gt.${stamp.toISOString()},and(created_at.eq.${stamp.toISOString()},id.gt.${safeId})`)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(normalizeLimit(limit));
    let response: DatabaseResponse;
    try { response = await this.requestWithTimeout(query); } catch (error) { return Err(asDatabaseError(error)); }
    if (response.error) return Err(response.error);
    return Ok(rowsFrom(response.data));
  }

  /** Resolve an ambiguous send outcome without creating a duplicate or deleting a referenced upload. */
  async getByClientMessageId(clientMessageId: string, senderId: string, conversationId: string) {
    if (!clientMessageId || !senderId || !conversationId) {
      return Err(new Error('clientMessageId, senderId and conversationId are required'));
    }
    const query = this.client.from('chat_messages')
      .select(MESSAGE_FIELDS)
      .eq('client_message_id', clientMessageId)
      .eq('sender_id', senderId)
      .eq('conversation_id', conversationId)
      .maybeSingle();
    let response: DatabaseResponse;
    try { response = await this.requestWithTimeout(query); }
    catch (error) { return Err(asDatabaseError(error)); }
    if (response.error) return Err(response.error);
    return Ok(response.data as MessageRow | null);
  }

  async getById(conversationId: string, messageId: string) {
    if (!conversationId || !messageId) return Err(new Error('conversationId and messageId are required'));
    const query = this.client.from('chat_messages')
      .select(MESSAGE_FIELDS)
      .eq('conversation_id', conversationId)
      .eq('id', messageId)
      .maybeSingle();
    let response: DatabaseResponse;
    try { response = await this.requestWithTimeout(query); } catch (error) { return Err(asDatabaseError(error)); }
    if (response.error) return Err(response.error);
    if (!response.data) return Err(new Error('Сообщение не найдено в этой переписке.'));
    return Ok(response.data as MessageRow);
  }

  async searchInConversation(conversationId: string, rawQuery: string, { limit = 30 }: { readonly limit?: number } = {}) {
    const search = String(rawQuery ?? '').trim().slice(0, 100);
    if (!conversationId || search.length < 2) return Err(new Error('Для поиска нужно не менее двух символов.'));
    let scope: DatabaseResponse;
    try {
      scope = await this.requestWithTimeout(this.client.from('conversations')
        .select('id,e2e_mode').eq('id', conversationId).maybeSingle());
    } catch (error) { return Err(asDatabaseError(error)); }
    if (scope.error) return Err(scope.error);
    const scopeData = scope.data as { readonly id?: string; readonly e2e_mode?: string } | null;
    if (!scopeData || scopeData.e2e_mode !== 'off') {
      return Err(new Error('Поиск по тексту на сервере отключён для E2E-переписок. Локальный E2E-поиск ещё не подключён.'));
    }
    const literal = search.replace(/[\\%_]/g, '\\$&');
    const query = this.client.from('chat_messages')
      .select(SEARCH_FIELDS)
      .eq('conversation_id', conversationId)
      .ilike('body', `%${literal}%`)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(normalizeLimit(limit));
    let response: DatabaseResponse;
    try { response = await this.requestWithTimeout(query); } catch (error) { return Err(asDatabaseError(error)); }
    if (response.error) return Err(response.error);
    return Ok(rowsFrom(response.data));
  }

  async getAround(
    conversationId: string,
    target: MessageRow | null,
    { limit = 25 }: { readonly limit?: number } = {}
  ) {
    if (!conversationId || !target?.created_at || !target?.id) return Err(new Error('Для перехода к сообщению не хватает идентификатора или даты.'));
    if (target.conversation_id && String(target.conversation_id) !== String(conversationId)) {
      return Err(new Error('Найденное сообщение относится к другой переписке.'));
    }
    const stamp = new Date(target.created_at);
    if (!Number.isFinite(stamp.getTime())) return Err(new Error('Некорректная дата найденного сообщения.'));
    const safeId = safeCursorId(target.id);
    if (!safeId) return Err(new Error('Некорректный идентификатор найденного сообщения.'));
    const bounded = normalizeLimit(limit);
    const beforeQuery = this.client.from('chat_messages').select(MESSAGE_FIELDS)
      .eq('conversation_id', conversationId)
      .or(`created_at.lt.${stamp.toISOString()},and(created_at.eq.${stamp.toISOString()},id.lt.${safeId})`)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(bounded);
    const afterQuery = this.client.from('chat_messages').select(MESSAGE_FIELDS)
      .eq('conversation_id', conversationId)
      .or(`created_at.gt.${stamp.toISOString()},and(created_at.eq.${stamp.toISOString()},id.gt.${safeId})`)
      .order('created_at', { ascending: true }).order('id', { ascending: true }).limit(bounded);
    let before: DatabaseResponse;
    let after: DatabaseResponse;
    try {
      [before, after] = await Promise.all([
        this.requestWithTimeout(beforeQuery),
        this.requestWithTimeout(afterQuery)
      ]);
    } catch (error) { return Err(asDatabaseError(error)); }
    if (before.error) return Err(before.error);
    if (after.error) return Err(after.error);
    const beforeRows = rowsFrom(before.data);
    const afterRows = rowsFrom(after.data);
    const rows = [...beforeRows.reverse(), target, ...afterRows];
    return Ok({ rows, hasOlder: beforeRows.length === bounded, hasNewer: afterRows.length === bounded });
  }

  async insert(payload: Readonly<Record<string, unknown>>) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return Err(new TypeError('Message payload must be an object.'));
    let clientMessageId: string;
    try {
      clientMessageId = normalizeClientMessageId(payload.client_message_id || createClientMessageId()) as string;
    } catch (error) {
      return Err(error instanceof Error ? error : new TypeError(String(error)));
    }
    const operation: Record<string, unknown> = { ...payload, client_message_id: clientMessageId };
    const defaults: Readonly<Record<string, unknown>> = { body: '', forwarded_hide_sender: false };
    const matchesOperation = (row: unknown): boolean => {
      if (!row || typeof row !== 'object') return false;
      const record = row as Record<string, unknown>;
      return MUTATION_FIELDS.every(field => {
        const expected = operation[field] == null
          ? (Object.prototype.hasOwnProperty.call(defaults, field) ? defaults[field] : null)
          : operation[field];
        const actual = record[field] == null
          ? (Object.prototype.hasOwnProperty.call(defaults, field) ? defaults[field] : null)
          : record[field];
        return JSON.stringify(canonical(actual)) === JSON.stringify(canonical(expected));
      });
    };
    const conflict = () => Err(Object.assign(
      new Error('Этот client_message_id уже использован для другой операции. Сообщение не было перезаписано.'),
      { code: 'CLIENT_MESSAGE_ID_REUSED' }
    ));
    let response: DatabaseResponse;
    try {
      response = await this.requestWithTimeout(this.client.from('chat_messages')
        .upsert(operation, { onConflict: 'sender_id,client_message_id', ignoreDuplicates: true })
        .select(MESSAGE_FIELDS).maybeSingle());
    } catch (error) { return Err(asDatabaseError(error)); }
    if (response.error) return Err(response.error);
    if (response.data) return matchesOperation(response.data) ? Ok(response.data as MessageRow) : conflict();
    let existing: DatabaseResponse;
    try {
      existing = await this.requestWithTimeout(this.client.from('chat_messages').select(MESSAGE_FIELDS)
        .eq('sender_id', operation.sender_id).eq('client_message_id', clientMessageId).single());
    } catch (error) { return Err(asDatabaseError(error)); }
    if (existing.error) return Err(existing.error);
    return matchesOperation(existing.data) ? Ok(existing.data as MessageRow) : conflict();
  }

  async update(messageId: string, userId: string, body: string, conversationId?: string | null) {
    try {
      let query = this.client.from('chat_messages').update({ body })
        .eq('id', messageId).eq('sender_id', userId);
      if (conversationId) query = query.eq('conversation_id', conversationId);
      const response = await this.requestWithTimeout(query.select('id,body,edited_at,deleted_at').maybeSingle());
      if (response.error) return Err(response.error);
      if (!response.data) return Err(new Error('Message was not found or cannot be edited'));
      return Ok(response.data);
    } catch (error) { return Err(asDatabaseError(error)); }
  }

  async remove(messageId: string, userId: string, conversationId?: string) {
    try {
      let storagePaths: string[] = [];
      if (this.client.storage?.from) {
        let messageMetaQuery = this.client.from('chat_messages')
          .select('image_path')
          .eq('id', messageId)
          .eq('sender_id', userId);
        if (conversationId) messageMetaQuery = messageMetaQuery.eq('conversation_id', conversationId);
        const messageMeta = await this.requestWithTimeout(messageMetaQuery.maybeSingle());
        if (messageMeta.error) return Err(messageMeta.error);
        const metadata = typeof messageMeta.data === 'object' && messageMeta.data !== null
          ? messageMeta.data as Record<string, unknown> : null;
        if (!metadata) return Err(new Error('Message was not found or cannot be deleted'));

        const attachments = await this.requestWithTimeout(
          this.client.from('chat_message_attachments').select('storage_path').eq('message_id', messageId)
        );
        if (attachments.error) return Err(attachments.error);
        const rawPaths = [
          metadata.image_path,
          ...rowsFrom(attachments.data).map(row => row.storage_path)
        ];
        storagePaths = [...new Set(rawPaths.filter((value): value is string =>
          typeof value === 'string' && value.length > 0 && value.split('/')[0] === userId && !/^https?:\/\//i.test(value) && !value.split('/').includes('..')
        ))];
      }

      let query = this.client.from('chat_messages').update({ deleted_at: new Date().toISOString() })
        .eq('id', messageId).eq('sender_id', userId);
      if (conversationId) query = query.eq('conversation_id', conversationId);
      const response = await this.requestWithTimeout(query.select('id,deleted_at').maybeSingle());
      if (response.error) return Err(response.error);
      if (!response.data) return Err(new Error('Message was not found or cannot be deleted'));

      let storageCleanupPending = false;
      if (storagePaths.length && this.client.storage?.from) {
        try {
          const cleanup = await this.requestWithTimeout(this.client.storage.from('chat-files').remove(storagePaths));
          storageCleanupPending = Boolean(cleanup?.error);
        } catch {
          storageCleanupPending = true;
        }
      }
      return Ok(storageCleanupPending ? { ...response.data, storageCleanupPending: true } : response.data);
    } catch (error) {
      return Err(asDatabaseError(error));
    }
  }
  async react({ messageId, userId, emoji }: MessageReactionInput) {
    if (!messageId || !userId || !emoji) return Err(new Error('Reaction requires message, user and emoji.'));
    const value = String(emoji).trim();
    if (!value || value.length > 16) return Err(new Error('Invalid reaction emoji.'));
    try {
      const existing = await this.requestWithTimeout(this.client.from('message_reactions').select('message_id')
        .eq('message_id', messageId).eq('user_id', userId).eq('emoji', value).maybeSingle());
      if (existing.error) return Err(existing.error);
      if (existing.data) {
        const removed = await this.requestWithTimeout(this.client.from('message_reactions').delete()
          .eq('message_id', messageId).eq('user_id', userId).eq('emoji', value)
          .select('message_id').maybeSingle());
        if (removed.error) return Err(removed.error);
        if (!removed.data) return Err(new Error('Не удалось снять реакцию. Обновите переписку и повторите попытку.'));
        return Ok({ active: false, emoji: value });
      }
      const inserted = await this.requestWithTimeout(this.client.from('message_reactions').insert({
        message_id: messageId, user_id: userId, emoji: value
      }));
      if (inserted.error) {
        if (inserted.error.code === '23505') return Ok({ active: true, emoji: value });
        return Err(inserted.error);
      }
      return Ok({ active: true, emoji: value });
    } catch (error) { return Err(asDatabaseError(error)); }
  }
}
