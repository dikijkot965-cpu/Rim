import { Err, Ok } from '../../core/result.js';
import { createClientMessageId, normalizeClientMessageId } from '../../domain/message.js';

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

function normalizeLimit(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return DEFAULT_PAGE_SIZE;
  return Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(number)));
}

export function messageCursor(message) {
  if (!message?.created_at || !message?.id) return null;
  return Object.freeze({ created_at: message.created_at, id: String(message.id) });
}

export function mergeMessageEvent(rows, payload) {
  const event = payload?.eventType || payload?.event;
  const record = event === 'DELETE' ? payload?.old : payload?.new;
  if (!record?.id) return rows;
  const index = rows.findIndex(item => String(item.id) === String(record.id));
  if (event === 'DELETE') return index < 0 ? rows : rows.filter(item => String(item.id) !== String(record.id));
  if (index < 0) return event === 'INSERT' ? [...rows, record].sort(compareMessages) : rows;
  const next = rows.slice();
  next[index] = { ...next[index], ...record };
  return next.sort(compareMessages);
}

export function compareMessages(a, b) {
  const time = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  if (time) return time;
  return String(a.id).localeCompare(String(b.id));
}

export class MessageRepository {
  constructor(client, { pageSize = DEFAULT_PAGE_SIZE, requestTimeoutMs = 12000 } = {}) {
    this.client = client;
    this.pageSize = normalizeLimit(pageSize);
    const timeout = Number(requestTimeoutMs);
    this.requestTimeoutMs = Number.isFinite(timeout) && timeout > 0
      ? Math.max(1, Math.trunc(timeout))
      : 12000;
  }

  async requestWithTimeout(query, timeoutMs = this.requestTimeoutMs) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const request = controller && typeof query?.abortSignal === 'function' ? query.abortSignal(controller.signal) : query;
    let timer;
    try {
      return await Promise.race([
        request,
        new Promise((_, reject) => { timer = setTimeout(() => { controller?.abort?.(); reject(new Error('Истекло время ожидания сервера переписок. Проверьте соединение и повторите попытку.')); }, timeoutMs); })
      ]);
    } finally { clearTimeout(timer); }
  }

  async getLatest(conversationId, { limit = this.pageSize } = {}) {
    if (!conversationId) return Err(new Error('conversationId is required'));
    const query = this.client.from('chat_messages')
      .select('id,conversation_id,sender_id,body,image_path,reply_to_message_id,created_at,edited_at,sticker_id,topic_id,forwarded_from_user_id,forwarded_from_message_id,forwarded_hide_sender,client_message_id,encryption_version,encrypted_payload')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(normalizeLimit(limit));
    let response;
    try { response = await this.requestWithTimeout(query); } catch (error) { return Err(error); }
    if (response.error) return Err(response.error);
    return Ok((response.data || []).slice().reverse());
  }

  async getBefore(conversationId, cursor, { limit = this.pageSize } = {}) {
    if (!conversationId || !cursor?.created_at || !cursor?.id) return Err(new Error('A valid conversation and message cursor are required'));
    const stamp = new Date(cursor.created_at);
    if (!Number.isFinite(stamp.getTime())) return Err(new Error('Invalid message cursor timestamp'));
    const safeId = String(cursor.id).replace(/[^a-zA-Z0-9-]/g, '');
    if (!safeId) return Err(new Error('Invalid message cursor id'));
    const query = this.client.from('chat_messages')
      .select('id,conversation_id,sender_id,body,image_path,reply_to_message_id,created_at,edited_at,sticker_id,topic_id,forwarded_from_user_id,forwarded_from_message_id,forwarded_hide_sender,client_message_id,encryption_version,encrypted_payload')
      .eq('conversation_id', conversationId)
      .or(`created_at.lt.${stamp.toISOString()},and(created_at.eq.${stamp.toISOString()},id.lt.${safeId})`)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(normalizeLimit(limit));
    let response;
    try { response = await this.requestWithTimeout(query); } catch (error) { return Err(error); }
    if (response.error) return Err(response.error);
    return Ok((response.data || []).slice().reverse());
  }

  async getAfter(conversationId, cursor, { limit = this.pageSize } = {}) {
    if (!conversationId || !cursor?.created_at || !cursor?.id) return Err(new Error('A valid conversation and message cursor are required'));
    const stamp = new Date(cursor.created_at);
    if (!Number.isFinite(stamp.getTime())) return Err(new Error('Invalid message cursor timestamp'));
    const safeId = String(cursor.id).replace(/[^a-zA-Z0-9-]/g, '');
    if (!safeId) return Err(new Error('Invalid message cursor id'));
    const query = this.client.from('chat_messages')
      .select('id,conversation_id,sender_id,body,image_path,reply_to_message_id,created_at,edited_at,sticker_id,topic_id,forwarded_from_user_id,forwarded_from_message_id,forwarded_hide_sender,client_message_id,encryption_version,encrypted_payload')
      .eq('conversation_id', conversationId)
      .or(`created_at.gt.${stamp.toISOString()},and(created_at.eq.${stamp.toISOString()},id.gt.${safeId})`)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(normalizeLimit(limit));
    let response;
    try { response = await this.requestWithTimeout(query); } catch (error) { return Err(error); }
    if (response.error) return Err(response.error);
    return Ok(response.data || []);
  }

  async getById(conversationId, messageId) {
    if (!conversationId || !messageId) return Err(new Error('conversationId and messageId are required'));
    const query = this.client.from('chat_messages')
      .select('id,conversation_id,sender_id,body,image_path,reply_to_message_id,created_at,edited_at,sticker_id,topic_id,forwarded_from_user_id,forwarded_from_message_id,forwarded_hide_sender,client_message_id,encryption_version,encrypted_payload')
      .eq('conversation_id', conversationId)
      .eq('id', messageId)
      .maybeSingle();
    let response;
    try { response = await this.requestWithTimeout(query); } catch (error) { return Err(error); }
    if (response.error) return Err(response.error);
    if (!response.data) return Err(new Error('Сообщение не найдено в этой переписке.'));
    return Ok(response.data);
  }

  async searchInConversation(conversationId, rawQuery, { limit = 30 } = {}) {
    const search = String(rawQuery ?? '').trim().slice(0, 100);
    if (!conversationId || search.length < 2) return Err(new Error('Для поиска нужно не менее двух символов.'));

    // Fail closed: server-side body search is allowed only while the scope is
    // explicitly plaintext. E2E/pending/unknown modes must never query body.
    let scope;
    try {
      scope = await this.requestWithTimeout(this.client.from('conversations')
        .select('id,e2e_mode').eq('id', conversationId).maybeSingle());
    } catch (error) { return Err(error); }
    if (scope.error) return Err(scope.error);
    if (!scope.data || scope.data.e2e_mode !== 'off') {
      return Err(new Error('Поиск по тексту на сервере отключён для E2E-переписок. Локальный E2E-поиск ещё не подключён.'));
    }

    // Escape SQL LIKE wildcards so the query is a literal substring search.
    const literal = search.replace(/[\\%_]/g, '\\$&');
    const query = this.client.from('chat_messages')
      .select('id,conversation_id,sender_id,body,created_at,edited_at')
      .eq('conversation_id', conversationId)
      .ilike('body', `%${literal}%`)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(normalizeLimit(limit));
    let response;
    try { response = await this.requestWithTimeout(query); } catch (error) { return Err(error); }
    if (response.error) return Err(response.error);
    return Ok(response.data || []);
  }

  async getAround(conversationId, target, { limit = 25 } = {}) {
    if (!conversationId || !target?.created_at || !target?.id) return Err(new Error('Для перехода к сообщению не хватает идентификатора или даты.'));
    if (target.conversation_id && String(target.conversation_id) !== String(conversationId)) return Err(new Error('Найденное сообщение относится к другой переписке.'));
    const stamp = new Date(target.created_at);
    if (!Number.isFinite(stamp.getTime())) return Err(new Error('Некорректная дата найденного сообщения.'));
    const safeId = String(target.id).replace(/[^a-zA-Z0-9-]/g, '');
    if (!safeId) return Err(new Error('Некорректный идентификатор найденного сообщения.'));
    const fields = 'id,conversation_id,sender_id,body,image_path,reply_to_message_id,created_at,edited_at,sticker_id,topic_id,forwarded_from_user_id,forwarded_from_message_id,forwarded_hide_sender,client_message_id,encryption_version,encrypted_payload';
    const bounded = normalizeLimit(limit);
    const beforeQuery = this.client.from('chat_messages').select(fields)
      .eq('conversation_id', conversationId)
      .or(`created_at.lt.${stamp.toISOString()},and(created_at.eq.${stamp.toISOString()},id.lt.${safeId})`)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(bounded);
    const afterQuery = this.client.from('chat_messages').select(fields)
      .eq('conversation_id', conversationId)
      .or(`created_at.gt.${stamp.toISOString()},and(created_at.eq.${stamp.toISOString()},id.gt.${safeId})`)
      .order('created_at', { ascending: true }).order('id', { ascending: true }).limit(bounded);
    let before, after;
    try {
      [before, after] = await Promise.all([
        this.requestWithTimeout(beforeQuery),
        this.requestWithTimeout(afterQuery)
      ]);
    } catch (error) { return Err(error); }
    if (before.error) return Err(before.error);
    if (after.error) return Err(after.error);
    const rows = [...(before.data || []).slice().reverse(), target, ...(after.data || [])];
    return Ok({ rows, hasOlder: (before.data || []).length === bounded, hasNewer: (after.data || []).length === bounded });
  }

  async insert(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return Err(new TypeError('Message payload must be an object.'));
    let clientMessageId;
    try { clientMessageId = normalizeClientMessageId(payload.client_message_id || createClientMessageId()); }
    catch (error) { return Err(error instanceof Error ? error : new TypeError(String(error))); }
    const operation = { ...payload, client_message_id: clientMessageId };
    const selection = 'id,conversation_id,sender_id,body,image_path,reply_to_message_id,created_at,edited_at,sticker_id,topic_id,forwarded_from_user_id,forwarded_from_message_id,forwarded_hide_sender,client_message_id,encryption_version,encrypted_payload';
    const defaults = { body: '', forwarded_hide_sender: false };
    const fields = ['conversation_id','sender_id','client_message_id','body','image_path','reply_to_message_id','sticker_id','topic_id','forwarded_from_user_id','forwarded_from_message_id','forwarded_hide_sender','encryption_version','encrypted_payload'];
    const canonical = value => {
      if (value === undefined || value === null) return null;
      if (Array.isArray(value)) return value.map(canonical);
      if (typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
      return value;
    };
    const matchesOperation = row => fields.every(field => {
      const expected = operation[field] == null ? (Object.prototype.hasOwnProperty.call(defaults, field) ? defaults[field] : null) : operation[field];
      const actual = row?.[field] == null ? (Object.prototype.hasOwnProperty.call(defaults, field) ? defaults[field] : null) : row[field];
      return JSON.stringify(canonical(actual)) === JSON.stringify(canonical(expected));
    });
    const conflict = () => Err(Object.assign(new Error('Этот client_message_id уже использован для другой операции. Сообщение не было перезаписано.'), { code: 'CLIENT_MESSAGE_ID_REUSED' }));
    let response;
    try {
      response = await this.requestWithTimeout(this.client.from('chat_messages')
        .upsert(operation, { onConflict: 'sender_id,client_message_id', ignoreDuplicates: true })
        .select(selection).maybeSingle());
    } catch (error) { return Err(error); }
    if (response.error) return Err(response.error);
    if (response.data) return matchesOperation(response.data) ? Ok(response.data) : conflict();
    let existing;
    try {
      existing = await this.requestWithTimeout(this.client.from('chat_messages').select(selection)
        .eq('sender_id', operation.sender_id).eq('client_message_id', clientMessageId).single());
    } catch (error) { return Err(error); }
    if (existing.error) return Err(existing.error);
    return matchesOperation(existing.data) ? Ok(existing.data) : conflict();
  }

  async update(messageId, userId, body, conversationId) {
    try {
      let query = this.client.from('chat_messages').update({ body, edited_at: new Date().toISOString() }).eq('id', messageId).eq('sender_id', userId);
      if (conversationId) query = query.eq('conversation_id', conversationId);
      const response = await this.requestWithTimeout(query.select('id,body,edited_at').maybeSingle());
      if (response.error) return Err(response.error);
      if (!response.data) return Err(new Error('Message was not found or cannot be edited'));
      return Ok(response.data);
    } catch (error) { return Err(error); }
  }

  async remove(messageId, userId, conversationId) {
    try {
      let query = this.client.from('chat_messages').delete().eq('id', messageId).eq('sender_id', userId);
      if (conversationId) query = query.eq('conversation_id', conversationId);
      const response = await this.requestWithTimeout(query.select('id').maybeSingle());
      if (response.error) return Err(response.error);
      if (!response.data) return Err(new Error('Message was not found or cannot be deleted'));
      return Ok(response.data);
    } catch (error) { return Err(error); }
  }

  async react({ messageId, userId, emoji }) {
    if (!messageId || !userId || !emoji) {
      return Err(new Error('Reaction requires message, user and emoji.'));
    }
    const value = String(emoji).trim();
    if (!value || value.length > 16) return Err(new Error('Invalid reaction emoji.'));

    try {
      const existing = await this.requestWithTimeout(this.client.from('message_reactions').select('message_id')
        .eq('message_id', messageId)
        .eq('user_id', userId)
        .eq('emoji', value)
        .maybeSingle());
      if (existing.error) return Err(existing.error);
      if (existing.data) {
        const removed = await this.requestWithTimeout(this.client.from('message_reactions').delete()
          .eq('message_id', messageId)
          .eq('user_id', userId)
          .eq('emoji', value)
          .select('message_id')
          .maybeSingle());
        if (removed.error) return Err(removed.error);
        if (!removed.data) return Err(new Error('Не удалось снять реакцию. Обновите переписку и повторите попытку.'));
        return Ok({ active: false, emoji: value });
      }

      const inserted = await this.requestWithTimeout(this.client.from('message_reactions').insert({
        message_id: messageId,
        user_id: userId,
        emoji: value
      }));
      if (inserted.error) {
        // A concurrent tap may have inserted the same unique tuple. Treat that
        // race as an already-active reaction; never turn it into a chat reload.
        if (inserted.error.code === '23505') return Ok({ active: true, emoji: value });
        return Err(inserted.error);
      }
      return Ok({ active: true, emoji: value });
    } catch (error) { return Err(error); }
  }
}
