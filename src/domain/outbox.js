import { createClientMessageId, normalizeClientMessageId } from "./message.js";
const OUTBOX_STATUSES = Object.freeze(["pending", "sending", "sent", "failed"]);
function errorText(error, fallback) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}
function createOutboxItem(input = {}) {
  const conversationId = String(input.conversationId || "").trim();
  const body = String(input.body || "").trim();
  const userId = String(input.userId || "").trim();
  if (!userId) return { ok: false, error: "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430 \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439." };
  if (!conversationId) return { ok: false, error: "\u041D\u0435\u0442 conversationId \u0434\u043B\u044F outbox." };
  if (!body) return { ok: false, error: "\u041F\u0443\u0441\u0442\u043E\u0435 \u0442\u0435\u043B\u043E \u043D\u0435\u043B\u044C\u0437\u044F \u0441\u0442\u0430\u0432\u0438\u0442\u044C \u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u044C." };
  let id;
  try {
    id = normalizeClientMessageId(input.clientMessageId || input.id || `obx_${createClientMessageId()}`);
  } catch (error) {
    return { ok: false, error: errorText(error, "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u044B\u0439 ID \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F.") };
  }
  return {
    ok: true,
    value: Object.freeze({
      id,
      userId,
      conversationId,
      conversationType: String(input.conversationType || "").trim(),
      conversationIsPrivate: typeof input.conversationIsPrivate === "boolean" ? input.conversationIsPrivate : null,
      body,
      replyToMessageId: input.replyToMessageId ? String(input.replyToMessageId) : null,
      topicId: input.topicId ? String(input.topicId) : null,
      clientCreatedAt: Number(input.clientCreatedAt) || Date.now(),
      status: "pending",
      attempts: 0,
      lastError: null
    })
  };
}
function markOutboxSending(item) {
  if (!item?.id) return { ok: false, error: "\u041D\u0435\u0442 \u044D\u043B\u0435\u043C\u0435\u043D\u0442\u0430 outbox." };
  if (item.status === "sent") return { ok: false, error: "\u0423\u0436\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E." };
  return {
    ok: true,
    value: Object.freeze({ ...item, status: "sending", attempts: Number(item.attempts || 0) + 1 })
  };
}
function markOutboxSent(item) {
  if (!item?.id) return { ok: false, error: "\u041D\u0435\u0442 \u044D\u043B\u0435\u043C\u0435\u043D\u0442\u0430 outbox." };
  return {
    ok: true,
    value: Object.freeze({ ...item, status: "sent", lastError: null, sentAt: Date.now() })
  };
}
function markOutboxFailed(item, errorMessage) {
  if (!item?.id) return { ok: false, error: "\u041D\u0435\u0442 \u044D\u043B\u0435\u043C\u0435\u043D\u0442\u0430 outbox." };
  return {
    ok: true,
    value: Object.freeze({
      ...item,
      status: "failed",
      lastError: String(errorMessage || "\u041E\u0448\u0438\u0431\u043A\u0430 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438"),
      nextAttemptAt: Date.now() + Math.min(15 * 60 * 1e3, 1e3 * 2 ** Math.min(Number(item.attempts || 1), 10))
    })
  };
}
function listRetryable(items, now = Date.now()) {
  return (items || []).filter(
    (item) => item && (item.status === "pending" || item.status === "failed" && Number(item.nextAttemptAt || 0) <= now)
  );
}
function isNetworkLikeError(error) {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String(error.code || "").toUpperCase();
    if (["TIMEOUT", "ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "NETWORK_ERROR", "FETCH_ERROR"].includes(code)) return true;
  }
  const candidate = error instanceof Error ? error.message : String(error ?? "");
  const msg = candidate.toLowerCase();
  if (!msg) return false;
  return /network|fetch|offline|failed to fetch|timeout|время ожидания|истекло время|ожидания сервера|econn|socket|temporar|503|502|504/.test(msg);
}
export {
  OUTBOX_STATUSES,
  createOutboxItem,
  isNetworkLikeError,
  listRetryable,
  markOutboxFailed,
  markOutboxSending,
  markOutboxSent
};
