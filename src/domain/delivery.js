const DELIVERY = Object.freeze({
  QUEUED: "queued",
  SENDING: "sending",
  SENT: "sent",
  READ: "read",
  FAILED: "failed"
});
function resolveDeliveryStatus(message, ctx = {}) {
  if (message?._rimOutboxPending || message?._rimOutboxStatus === "pending") {
    return { status: DELIVERY.QUEUED, label: "\u0412 \u043E\u0447\u0435\u0440\u0435\u0434\u0438", ticks: "\u23F3" };
  }
  if (message?._rimOutboxStatus === "sending") {
    return { status: DELIVERY.SENDING, label: "\u041E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0435\u0442\u0441\u044F", ticks: "\u2026" };
  }
  if (message?._rimOutboxStatus === "failed" || message?._rimSendFailed) {
    return { status: DELIVERY.FAILED, label: "\u041D\u0435 \u0434\u043E\u0441\u0442\u0430\u0432\u043B\u0435\u043D\u043E", ticks: "!" };
  }
  const receiptsEnabled = ctx.receiptsEnabled !== false;
  const peerReadAt = ctx.peerReadAt;
  if (receiptsEnabled && peerReadAt != null) {
    const ts = new Date(message?.created_at || 0).getTime();
    if (Number.isFinite(ts) && peerReadAt >= ts) {
      return { status: DELIVERY.READ, label: "\u041F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u043E", ticks: "\u2713\u2713" };
    }
  }
  if (message?.id && !String(message.id).startsWith("outbox:")) {
    return { status: DELIVERY.SENT, label: "\u041E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E", ticks: "\u2713" };
  }
  return { status: DELIVERY.SENT, label: "\u041E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E", ticks: "\u2713" };
}
function shouldShowDeliveryTicks(message, currentUserId) {
  if (!message) return false;
  if (message._rimOutboxPending) return true;
  return currentUserId != null && String(message.sender_id) === String(currentUserId);
}
export {
  DELIVERY,
  resolveDeliveryStatus,
  shouldShowDeliveryTicks
};
