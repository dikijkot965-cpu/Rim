class ReplyTargetController {
  getMessages;
  setReplyTarget;
  document;
  logger;
  disposed = false;
  constructor({
    getMessages,
    setReplyTarget,
    documentRef = globalThis.document,
    logger = null
  } = {}) {
    this.getMessages = getMessages;
    this.setReplyTarget = setReplyTarget || (() => {
    });
    this.document = documentRef;
    this.logger = logger;
  }
  setReply(messageId) {
    if (this.disposed || messageId == null || String(messageId).trim() === "") return false;
    const rows = this.getMessages?.() || [];
    const requestedId = String(messageId);
    const message = rows.find((row) => row?.id != null && String(row.id) === requestedId);
    if (!message) return false;
    this.setReplyTarget(message);
    const text = this.document?.getElementById?.("replyText");
    if (text) text.textContent = "\u041E\u0442\u0432\u0435\u0442: " + (message.body || "\u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435");
    this.document?.getElementById?.("replyBar")?.classList?.remove?.("hidden");
    this.document?.getElementById?.("messageInput")?.focus?.();
    return true;
  }
  cancel() {
    if (this.disposed) return;
    this.setReplyTarget(null);
    this.document?.getElementById?.("replyBar")?.classList?.add?.("hidden");
    const text = this.document?.getElementById?.("replyText");
    if (text) text.textContent = "";
  }
  dispose() {
    this.disposed = true;
  }
}
export {
  ReplyTargetController
};
