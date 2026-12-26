/**
 * Owns reply-bar UI and reply target selection for the composer.
 * State is written through the legacy compatibility setters when provided.
 */
export class ReplyTargetController {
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
    if (text) text.textContent = "Ответ: " + (message.body || "Вложение");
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
