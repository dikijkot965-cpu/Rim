function isRecord(value) {
  return typeof value === "object" && value !== null;
}
function timestampOf(value) {
  if (value === null || value === void 0 || value === "") return null;
  const timestamp = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}
function latestPeerReadTimestamp(rows) {
  if (!Array.isArray(rows)) return null;
  return rows.reduce((latest, row) => {
    if (!isRecord(row)) return latest;
    const value = timestampOf(row.last_read_at);
    return value !== null && (latest === null || value > latest) ? value : latest;
  }, null);
}
function isOwnMessage(message, userId) {
  return userId != null && message?.sender_id != null && String(message.sender_id) === String(userId);
}
function isMessageRead(message, peerReadAt, enabled = true) {
  if (!enabled || peerReadAt === null || !Number.isFinite(peerReadAt)) return false;
  const timestamp = timestampOf(message?.created_at ?? 0);
  return timestamp !== null && peerReadAt >= timestamp;
}
class ReadReceiptController {
  client;
  getUser;
  getActiveConversation;
  getMessages;
  getPreferences;
  logger;
  document;
  window;
  channel = null;
  conversationId = null;
  boundUserId = null;
  bindSequence = 0;
  renderSequence = 0;
  lastPeerReadAt = null;
  disposed = false;
  constructor({ client, getUser, getActiveConversation, getMessages, getPreferences = () => ({}), logger, documentRef = globalThis.document, windowRef = globalThis.window }) {
    this.client = client;
    this.getUser = getUser;
    this.getActiveConversation = getActiveConversation;
    this.getMessages = getMessages;
    this.getPreferences = getPreferences;
    this.logger = logger;
    this.document = documentRef;
    this.window = windowRef;
    if (this.document && !this.document.getElementById("rim-read-receipt-style")) {
      const style = this.document.createElement("style");
      style.id = "rim-read-receipt-style";
      style.textContent = ".rim-send-check{display:inline-block;margin-left:5px;color:var(--gold,#c9a45d);font-size:12px;font-weight:800;letter-spacing:-2px}";
      this.document.head?.append(style);
    }
  }
  isReadReceiptsEnabled() {
    try {
      return this.getPreferences()?.showRead !== false;
    } catch {
      return true;
    }
  }
  async getPeerReadAt(conversationId) {
    const user = this.getUser();
    if (user?.id == null || !conversationId) return null;
    const { data, error } = await this.client.from("conversation_read_state").select("last_read_at").eq("conversation_id", conversationId).neq("user_id", user.id);
    if (error) throw error;
    return latestPeerReadTimestamp(Array.isArray(data) ? data : null);
  }
  applyTicks(peerReadAt = this.lastPeerReadAt) {
    const user = this.getUser();
    if (user?.id == null) return;
    const enabled = this.isReadReceiptsEnabled();
    try {
      this.window?.__rimMessageListRenderer?.setDeliveryContext?.({ peerReadAt, receiptsEnabled: enabled });
    } catch {
    }
    const messages = this.getMessages() || [], documentRef = this.document;
    if (!documentRef) return;
    for (const message of messages) {
      if (message?._rimLocalOnly || !isOwnMessage(message, user.id)) continue;
      const element = Array.from(documentRef.querySelectorAll(".message[data-id]")).find((item) => item.getAttribute("data-id") === String(message.id ?? ""));
      const meta = element?.querySelector(".message-meta");
      if (!meta) continue;
      let tick = meta.querySelector(".rim-send-check");
      if (!tick) {
        tick = documentRef.createElement("span");
        tick.className = "rim-send-check";
        tick.textContent = "\u2713";
        tick.title = "\u041E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E";
        meta.append(tick);
      }
      const read = isMessageRead(message, peerReadAt, enabled);
      tick.textContent = read ? "\u2713\u2713" : "\u2713";
      tick.title = read ? "\u041F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u043E" : "\u041E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E";
      tick.setAttribute("aria-label", tick.title);
      meta.querySelector(".rim-read-check")?.remove();
    }
  }
  async render() {
    const sequence = ++this.renderSequence;
    this.applyTicks(null);
    const conversation = this.getActiveConversation();
    if (!conversation?.id || !this.isReadReceiptsEnabled()) return;
    if (conversation.type === "group" || conversation.type === "channel") {
      this.lastPeerReadAt = null;
      this.applyTicks(null);
      return;
    }
    const userId = String(this.getUser()?.id ?? "");
    try {
      const peerReadAt = await this.getPeerReadAt(String(conversation.id));
      if (sequence !== this.renderSequence || String(this.getUser()?.id ?? "") !== userId || String(this.getActiveConversation()?.id) !== String(conversation.id)) return;
      this.lastPeerReadAt = peerReadAt;
      this.applyTicks(peerReadAt);
    } catch (error) {
      if (sequence !== this.renderSequence) return;
      this.logger?.warn?.("chat.read_receipts.refresh.failed", { message: error instanceof Error ? error.message : String(error), conversationId: conversation.id });
    }
  }
  async bind(conversationId) {
    const id = conversationId == null ? null : String(conversationId), userId = String(this.getUser()?.id ?? "");
    if (!this.isReadReceiptsEnabled() || !id || !userId || this.disposed) {
      await this.unbind();
      return;
    }
    if (id === this.conversationId && userId === this.boundUserId && this.channel) {
      await this.render();
      return;
    }
    const sequence = ++this.bindSequence;
    ++this.renderSequence;
    const previous = this.channel;
    this.channel = null;
    this.conversationId = null;
    this.boundUserId = null;
    this.lastPeerReadAt = null;
    if (previous) {
      try {
        await this.client.removeChannel(previous);
      } catch (error) {
        this.logger?.warn?.("chat.read_receipts.unsubscribe.failed", { message: error instanceof Error ? error.message : String(error) });
      }
    }
    if (sequence !== this.bindSequence || !id || this.disposed) return;
    this.conversationId = id;
    this.boundUserId = userId;
    try {
      const channel = this.client.channel(`rim-read-receipts-${id}`).on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "conversation_read_state",
        filter: `conversation_id=eq.${id}`
      }, async () => {
        if (sequence !== this.bindSequence || this.conversationId !== id || this.boundUserId !== userId || String(this.getUser()?.id ?? "") !== userId) return;
        await this.render();
      }).subscribe();
      if (sequence !== this.bindSequence) {
        try {
          await this.client.removeChannel(channel);
        } catch {
        }
        return;
      }
      this.channel = channel;
      await this.render();
    } catch (error) {
      if (sequence !== this.bindSequence) return;
      this.logger?.warn?.("chat.read_receipts.subscribe.failed", { message: error instanceof Error ? error.message : String(error), conversationId: id });
    }
  }
  async unbind() {
    ++this.bindSequence;
    ++this.renderSequence;
    const channel = this.channel;
    this.channel = null;
    this.conversationId = null;
    this.boundUserId = null;
    this.lastPeerReadAt = null;
    if (channel) {
      try {
        await this.client.removeChannel(channel);
      } catch (error) {
        this.logger?.warn?.("chat.read_receipts.unsubscribe.failed", { message: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  async dispose() {
    this.disposed = true;
    await this.unbind();
  }
}
export {
  ReadReceiptController,
  isMessageRead,
  isOwnMessage,
  latestPeerReadTimestamp
};
