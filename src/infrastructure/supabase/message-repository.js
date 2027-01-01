import { Err, Ok } from "../../core/result.js";
import { createClientMessageId, normalizeClientMessageId } from "../../domain/message.js";
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const MESSAGE_FIELDS = "id,conversation_id,sender_id,body,image_path,reply_to_message_id,created_at,edited_at,sticker_id,topic_id,forwarded_from_user_id,forwarded_from_message_id,forwarded_hide_sender,client_message_id,encryption_version,encrypted_payload,deleted_at";
const SEARCH_FIELDS = "id,conversation_id,sender_id,body,created_at,edited_at,deleted_at";
const MUTATION_FIELDS = [
  "conversation_id",
  "sender_id",
  "client_message_id",
  "body",
  "image_path",
  "reply_to_message_id",
  "sticker_id",
  "topic_id",
  "forwarded_from_user_id",
  "forwarded_from_message_id",
  "forwarded_hide_sender",
  "encryption_version",
  "encrypted_payload"
];
function normalizeLimit(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return DEFAULT_PAGE_SIZE;
  return Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(number)));
}
function isMessageRow(value) {
  return typeof value === "object" && value !== null && "id" in value && (typeof value.id === "string" || typeof value.id === "number") && "created_at" in value && typeof value.created_at === "string";
}
function rowsFrom(value) {
  return Array.isArray(value) ? value : [];
}
function asDatabaseError(error) {
  if (error instanceof Error) return error;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = String(error.message || "\u041E\u0448\u0438\u0431\u043A\u0430 \u0431\u0430\u0437\u044B \u0434\u0430\u043D\u043D\u044B\u0445.");
    return Object.assign(new Error(message), error);
  }
  return new Error(String(error || "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430 \u0431\u0430\u0437\u044B \u0434\u0430\u043D\u043D\u044B\u0445."));
}
function canonical(value) {
  if (value === void 0 || value === null) return null;
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, canonical(value[key])])
    );
  }
  return value;
}
function safeCursorId(value) {
  return String(value ?? "").replace(/[^a-zA-Z0-9-]/g, "");
}
function messageCursor(message) {
  if (!message?.created_at || !message?.id) return null;
  return Object.freeze({ created_at: message.created_at, id: String(message.id) });
}
function mergeMessageEvent(rows, payload) {
  const event = payload?.eventType || payload?.event;
  const record = event === "DELETE" ? payload?.old : payload?.new;
  if (!record?.id) return rows;
  const index = rows.findIndex((item) => String(item.id) === String(record.id));
  if (event === "DELETE") {
    return index < 0 ? rows : rows.filter((item) => String(item.id) !== String(record.id));
  }
  if (index < 0) return event === "INSERT" ? [...rows, record].sort(compareMessages) : rows;
  const next = rows.slice();
  next[index] = { ...next[index], ...record };
  return next.sort(compareMessages);
}
function compareMessages(a, b) {
  const time = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  if (time) return time;
  return String(a.id).localeCompare(String(b.id));
}
class MessageRepository {
  client;
  pageSize;
  requestTimeoutMs;
  constructor(client, options = {}) {
    const { pageSize = DEFAULT_PAGE_SIZE, requestTimeoutMs = 12e3 } = options;
    this.client = client;
    this.pageSize = normalizeLimit(pageSize);
    const timeout = Number(requestTimeoutMs);
    this.requestTimeoutMs = Number.isFinite(timeout) && timeout > 0 ? Math.max(1, Math.trunc(timeout)) : 12e3;
  }
  async requestWithTimeout(query, timeoutMs = this.requestTimeoutMs) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const abortableQuery = query;
    const request = controller && typeof abortableQuery?.abortSignal === "function" ? abortableQuery.abortSignal(controller.signal) : query;
    let timer;
    try {
      return await Promise.race([
        request,
        new Promise((_resolve, reject) => {
          timer = setTimeout(() => {
            controller?.abort?.();
            reject(Object.assign(new Error("\u0418\u0441\u0442\u0435\u043A\u043B\u043E \u0432\u0440\u0435\u043C\u044F \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u044F \u0441\u0435\u0440\u0432\u0435\u0440\u0430 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u0435 \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443."), { code: "TIMEOUT" }));
          }, timeoutMs);
        })
      ]);
    } finally {
      if (timer !== void 0) clearTimeout(timer);
    }
  }
  async getLatest(conversationId, { limit = this.pageSize } = {}) {
    if (!conversationId) return Err(new Error("conversationId is required"));
    const query = this.client.from("chat_messages").select(MESSAGE_FIELDS).eq("conversation_id", conversationId).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(normalizeLimit(limit));
    let response;
    try {
      response = await this.requestWithTimeout(query);
    } catch (error) {
      return Err(asDatabaseError(error));
    }
    if (response.error) return Err(response.error);
    return Ok(rowsFrom(response.data).reverse());
  }
  async getBefore(conversationId, cursor, { limit = this.pageSize } = {}) {
    if (!conversationId || !cursor?.created_at || !cursor?.id) return Err(new Error("A valid conversation and message cursor are required"));
    const stamp = new Date(cursor.created_at);
    if (!Number.isFinite(stamp.getTime())) return Err(new Error("Invalid message cursor timestamp"));
    const safeId = safeCursorId(cursor.id);
    if (!safeId) return Err(new Error("Invalid message cursor id"));
    const query = this.client.from("chat_messages").select(MESSAGE_FIELDS).eq("conversation_id", conversationId).or(`created_at.lt.${stamp.toISOString()},and(created_at.eq.${stamp.toISOString()},id.lt.${safeId})`).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(normalizeLimit(limit));
    let response;
    try {
      response = await this.requestWithTimeout(query);
    } catch (error) {
      return Err(asDatabaseError(error));
    }
    if (response.error) return Err(response.error);
    return Ok(rowsFrom(response.data).reverse());
  }
  async getByIds(conversationId, messageIds) {
    try {
      const ids = [...new Set(messageIds.map((value) => String(value)).filter(Boolean))];
      if (!ids.length) return Ok([]);
      const rows = [];
      for (let offset = 0; offset < ids.length; offset += 100) {
        const batch = ids.slice(offset, offset + 100);
        const query = this.client.from("chat_messages").select(MESSAGE_FIELDS).eq("conversation_id", conversationId).in("id", batch);
        const response = await this.requestWithTimeout(query);
        if (response.error) return Err(response.error);
        rows.push(...rowsFrom(response.data));
      }
      return Ok(rows);
    } catch (error) {
      return Err(asDatabaseError(error));
    }
  }
  async getAfter(conversationId, cursor, { limit = this.pageSize } = {}) {
    if (!conversationId || !cursor?.created_at || !cursor?.id) return Err(new Error("A valid conversation and message cursor are required"));
    const stamp = new Date(cursor.created_at);
    if (!Number.isFinite(stamp.getTime())) return Err(new Error("Invalid message cursor timestamp"));
    const safeId = safeCursorId(cursor.id);
    if (!safeId) return Err(new Error("Invalid message cursor id"));
    const query = this.client.from("chat_messages").select(MESSAGE_FIELDS).eq("conversation_id", conversationId).or(`created_at.gt.${stamp.toISOString()},and(created_at.eq.${stamp.toISOString()},id.gt.${safeId})`).order("created_at", { ascending: true }).order("id", { ascending: true }).limit(normalizeLimit(limit));
    let response;
    try {
      response = await this.requestWithTimeout(query);
    } catch (error) {
      return Err(asDatabaseError(error));
    }
    if (response.error) return Err(response.error);
    return Ok(rowsFrom(response.data));
  }
  /** Resolve an ambiguous send outcome without creating a duplicate or deleting a referenced upload. */
  async getByClientMessageId(clientMessageId, senderId, conversationId) {
    if (!clientMessageId || !senderId || !conversationId) {
      return Err(new Error("clientMessageId, senderId and conversationId are required"));
    }
    const query = this.client.from("chat_messages").select(MESSAGE_FIELDS).eq("client_message_id", clientMessageId).eq("sender_id", senderId).eq("conversation_id", conversationId).maybeSingle();
    let response;
    try {
      response = await this.requestWithTimeout(query);
    } catch (error) {
      return Err(asDatabaseError(error));
    }
    if (response.error) return Err(response.error);
    return Ok(response.data);
  }
  async getById(conversationId, messageId) {
    if (!conversationId || !messageId) return Err(new Error("conversationId and messageId are required"));
    const query = this.client.from("chat_messages").select(MESSAGE_FIELDS).eq("conversation_id", conversationId).eq("id", messageId).maybeSingle();
    let response;
    try {
      response = await this.requestWithTimeout(query);
    } catch (error) {
      return Err(asDatabaseError(error));
    }
    if (response.error) return Err(response.error);
    if (!response.data) return Err(new Error("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E \u0432 \u044D\u0442\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435."));
    return Ok(response.data);
  }
  async searchInConversation(conversationId, rawQuery, { limit = 30 } = {}) {
    const search = String(rawQuery ?? "").trim().slice(0, 100);
    if (!conversationId || search.length < 2) return Err(new Error("\u0414\u043B\u044F \u043F\u043E\u0438\u0441\u043A\u0430 \u043D\u0443\u0436\u043D\u043E \u043D\u0435 \u043C\u0435\u043D\u0435\u0435 \u0434\u0432\u0443\u0445 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432."));
    let scope;
    try {
      scope = await this.requestWithTimeout(this.client.from("conversations").select("id,e2e_mode").eq("id", conversationId).maybeSingle());
    } catch (error) {
      return Err(asDatabaseError(error));
    }
    if (scope.error) return Err(scope.error);
    const scopeData = scope.data;
    if (!scopeData || scopeData.e2e_mode !== "off") {
      return Err(new Error("\u041F\u043E\u0438\u0441\u043A \u043F\u043E \u0442\u0435\u043A\u0441\u0442\u0443 \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435 \u043E\u0442\u043A\u043B\u044E\u0447\u0451\u043D \u0434\u043B\u044F E2E-\u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A. \u041B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0439 E2E-\u043F\u043E\u0438\u0441\u043A \u0435\u0449\u0451 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D."));
    }
    const literal = search.replace(/[\\%_]/g, "\\$&");
    const query = this.client.from("chat_messages").select(SEARCH_FIELDS).eq("conversation_id", conversationId).ilike("body", `%${literal}%`).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(normalizeLimit(limit));
    let response;
    try {
      response = await this.requestWithTimeout(query);
    } catch (error) {
      return Err(asDatabaseError(error));
    }
    if (response.error) return Err(response.error);
    return Ok(rowsFrom(response.data));
  }
  async getAround(conversationId, target, { limit = 25 } = {}) {
    if (!conversationId || !target?.created_at || !target?.id) return Err(new Error("\u0414\u043B\u044F \u043F\u0435\u0440\u0435\u0445\u043E\u0434\u0430 \u043A \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044E \u043D\u0435 \u0445\u0432\u0430\u0442\u0430\u0435\u0442 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440\u0430 \u0438\u043B\u0438 \u0434\u0430\u0442\u044B."));
    if (target.conversation_id && String(target.conversation_id) !== String(conversationId)) {
      return Err(new Error("\u041D\u0430\u0439\u0434\u0435\u043D\u043D\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043E\u0442\u043D\u043E\u0441\u0438\u0442\u0441\u044F \u043A \u0434\u0440\u0443\u0433\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435."));
    }
    const stamp = new Date(target.created_at);
    if (!Number.isFinite(stamp.getTime())) return Err(new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u0430\u044F \u0434\u0430\u0442\u0430 \u043D\u0430\u0439\u0434\u0435\u043D\u043D\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F."));
    const safeId = safeCursorId(target.id);
    if (!safeId) return Err(new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 \u043D\u0430\u0439\u0434\u0435\u043D\u043D\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F."));
    const bounded = normalizeLimit(limit);
    const beforeQuery = this.client.from("chat_messages").select(MESSAGE_FIELDS).eq("conversation_id", conversationId).or(`created_at.lt.${stamp.toISOString()},and(created_at.eq.${stamp.toISOString()},id.lt.${safeId})`).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(bounded);
    const afterQuery = this.client.from("chat_messages").select(MESSAGE_FIELDS).eq("conversation_id", conversationId).or(`created_at.gt.${stamp.toISOString()},and(created_at.eq.${stamp.toISOString()},id.gt.${safeId})`).order("created_at", { ascending: true }).order("id", { ascending: true }).limit(bounded);
    let before;
    let after;
    try {
      [before, after] = await Promise.all([
        this.requestWithTimeout(beforeQuery),
        this.requestWithTimeout(afterQuery)
      ]);
    } catch (error) {
      return Err(asDatabaseError(error));
    }
    if (before.error) return Err(before.error);
    if (after.error) return Err(after.error);
    const beforeRows = rowsFrom(before.data);
    const afterRows = rowsFrom(after.data);
    const rows = [...beforeRows.reverse(), target, ...afterRows];
    return Ok({ rows, hasOlder: beforeRows.length === bounded, hasNewer: afterRows.length === bounded });
  }
  async insert(payload) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return Err(new TypeError("Message payload must be an object."));
    let clientMessageId;
    try {
      clientMessageId = normalizeClientMessageId(payload.client_message_id || createClientMessageId());
    } catch (error) {
      return Err(error instanceof Error ? error : new TypeError(String(error)));
    }
    const operation = { ...payload, client_message_id: clientMessageId };
    const defaults = { body: "", forwarded_hide_sender: false };
    const matchesOperation = (row) => {
      if (!row || typeof row !== "object") return false;
      const record = row;
      return MUTATION_FIELDS.every((field) => {
        const expected = operation[field] == null ? Object.prototype.hasOwnProperty.call(defaults, field) ? defaults[field] : null : operation[field];
        const actual = record[field] == null ? Object.prototype.hasOwnProperty.call(defaults, field) ? defaults[field] : null : record[field];
        return JSON.stringify(canonical(actual)) === JSON.stringify(canonical(expected));
      });
    };
    const conflict = () => Err(Object.assign(
      new Error("\u042D\u0442\u043E\u0442 client_message_id \u0443\u0436\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D \u0434\u043B\u044F \u0434\u0440\u0443\u0433\u043E\u0439 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u0438. \u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u0431\u044B\u043B\u043E \u043F\u0435\u0440\u0435\u0437\u0430\u043F\u0438\u0441\u0430\u043D\u043E."),
      { code: "CLIENT_MESSAGE_ID_REUSED" }
    ));
    let response;
    try {
      response = await this.requestWithTimeout(this.client.from("chat_messages").upsert(operation, { onConflict: "sender_id,client_message_id", ignoreDuplicates: true }).select(MESSAGE_FIELDS).maybeSingle());
    } catch (error) {
      return Err(asDatabaseError(error));
    }
    if (response.error) return Err(response.error);
    if (response.data) return matchesOperation(response.data) ? Ok(response.data) : conflict();
    let existing;
    try {
      existing = await this.requestWithTimeout(this.client.from("chat_messages").select(MESSAGE_FIELDS).eq("sender_id", operation.sender_id).eq("client_message_id", clientMessageId).single());
    } catch (error) {
      return Err(asDatabaseError(error));
    }
    if (existing.error) return Err(existing.error);
    return matchesOperation(existing.data) ? Ok(existing.data) : conflict();
  }
  async update(messageId, userId, body, conversationId) {
    try {
      let query = this.client.from("chat_messages").update({ body }).eq("id", messageId).eq("sender_id", userId);
      if (conversationId) query = query.eq("conversation_id", conversationId);
      const response = await this.requestWithTimeout(query.select("id,body,edited_at,deleted_at").maybeSingle());
      if (response.error) return Err(response.error);
      if (!response.data) return Err(new Error("Message was not found or cannot be edited"));
      return Ok(response.data);
    } catch (error) {
      return Err(asDatabaseError(error));
    }
  }
  async remove(messageId, userId, conversationId) {
    try {
      let storagePaths = [];
      if (this.client.storage?.from) {
        let messageMetaQuery = this.client.from("chat_messages").select("image_path").eq("id", messageId).eq("sender_id", userId);
        if (conversationId) messageMetaQuery = messageMetaQuery.eq("conversation_id", conversationId);
        const messageMeta = await this.requestWithTimeout(messageMetaQuery.maybeSingle());
        if (messageMeta.error) return Err(messageMeta.error);
        const metadata = typeof messageMeta.data === "object" && messageMeta.data !== null ? messageMeta.data : null;
        if (!metadata) return Err(new Error("Message was not found or cannot be deleted"));
        const attachments = await this.requestWithTimeout(
          this.client.from("chat_message_attachments").select("storage_path").eq("message_id", messageId)
        );
        if (attachments.error) return Err(attachments.error);
        const rawPaths = [
          metadata.image_path,
          ...rowsFrom(attachments.data).map((row) => row.storage_path)
        ];
        storagePaths = [...new Set(rawPaths.filter(
          (value) => typeof value === "string" && value.length > 0 && value.split("/")[0] === userId && !/^https?:\/\//i.test(value) && !value.split("/").includes("..")
        ))];
      }
      let query = this.client.from("chat_messages").update({ deleted_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", messageId).eq("sender_id", userId);
      if (conversationId) query = query.eq("conversation_id", conversationId);
      const response = await this.requestWithTimeout(query.select("id,deleted_at").maybeSingle());
      if (response.error) return Err(response.error);
      if (!response.data) return Err(new Error("Message was not found or cannot be deleted"));
      let storageCleanupPending = false;
      if (storagePaths.length && this.client.storage?.from) {
        try {
          const cleanup = await this.requestWithTimeout(this.client.storage.from("chat-files").remove(storagePaths));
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
  async react({ messageId, userId, emoji }) {
    if (!messageId || !userId || !emoji) return Err(new Error("Reaction requires message, user and emoji."));
    const value = String(emoji).trim();
    if (!value || value.length > 16) return Err(new Error("Invalid reaction emoji."));
    try {
      const existing = await this.requestWithTimeout(this.client.from("message_reactions").select("message_id").eq("message_id", messageId).eq("user_id", userId).eq("emoji", value).maybeSingle());
      if (existing.error) return Err(existing.error);
      if (existing.data) {
        const removed = await this.requestWithTimeout(this.client.from("message_reactions").delete().eq("message_id", messageId).eq("user_id", userId).eq("emoji", value).select("message_id").maybeSingle());
        if (removed.error) return Err(removed.error);
        if (!removed.data) return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043D\u044F\u0442\u044C \u0440\u0435\u0430\u043A\u0446\u0438\u044E. \u041E\u0431\u043D\u043E\u0432\u0438\u0442\u0435 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443 \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443."));
        return Ok({ active: false, emoji: value });
      }
      const inserted = await this.requestWithTimeout(this.client.from("message_reactions").insert({
        message_id: messageId,
        user_id: userId,
        emoji: value
      }));
      if (inserted.error) {
        if (inserted.error.code === "23505") return Ok({ active: true, emoji: value });
        return Err(inserted.error);
      }
      return Ok({ active: true, emoji: value });
    } catch (error) {
      return Err(asDatabaseError(error));
    }
  }
}
export {
  MessageRepository,
  compareMessages,
  mergeMessageEvent,
  messageCursor
};
