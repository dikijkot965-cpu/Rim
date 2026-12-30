function toRimE2ETimelineMessage(message, currentUserId) {
  const id = String(message?.messageId || "");
  const conversationId = String(message?.conversationId || "");
  if (!id || !conversationId || !message) return null;
  const senderId = String(message.senderId || "");
  const timestamp = message.timestamp == null ? Date.now() : Number(message.timestamp);
  const candidateDate = new Date(Number.isFinite(timestamp) ? timestamp : Date.now());
  const date = Number.isFinite(candidateDate.getTime()) ? candidateDate : new Date(Date.now());
  return {
    id,
    conversation_id: conversationId,
    sender_id: senderId,
    body: String(message.body ?? ""),
    ...message.media ? { _rimE2EMedia: message.media } : {},
    created_at: date.toISOString(),
    reply_to_message_id: message.replyTo ? String(message.replyTo) : null,
    _rimE2E: true,
    _rimLocalOnly: true,
    _rimEncrypted: true,
    _rimE2EDirection: String(currentUserId || "") === senderId ? "outgoing" : "incoming",
    ...message.deliveryState === "pending" ? { _rimOutboxPending: true, _rimE2EOutboxPending: true } : {},
    ...message.deliveryState === "failed" ? { _rimOutboxPending: true, _rimE2EOutboxFailed: true } : {}
  };
}
function mergeRimE2ETimelineMessages(serverRows = [], localRows = [], currentUserId = "") {
  const byId = /* @__PURE__ */ new Map();
  for (const row of Array.isArray(serverRows) ? serverRows : []) {
    if (isRecord(row) && row.id != null) byId.set(String(row.id), row);
  }
  for (const raw of Array.isArray(localRows) ? localRows : []) {
    const row = toRimE2ETimelineMessage(isRecord(raw) ? raw : null, currentUserId);
    if (!row) continue;
    const existing = byId.get(String(row.id));
    byId.set(String(row.id), existing?._rimLocalOnly ? { ...existing, ...row } : row);
  }
  return [...byId.values()].sort((a, b) => {
    const delta = new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
    return delta || String(a.id).localeCompare(String(b.id));
  });
}
function isRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
export {
  mergeRimE2ETimelineMessages,
  toRimE2ETimelineMessage
};
