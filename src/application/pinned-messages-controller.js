import { Err, Ok } from "../core/result.js";
function isRecord(value) {
  return typeof value === "object" && value !== null;
}
function isIdentifier(value) {
  return typeof value === "string" || typeof value === "number";
}
function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[ch] || ch);
}
class PinnedMessagesController {
  constructor({
    client,
    getUser,
    getActiveConversation = () => null,
    notify = () => {
    },
    featureError = null,
    showModal = null,
    windowRef = globalThis.window,
    documentRef = globalThis.document,
    logger = null,
    unpinMessage = void 0
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getActiveConversation = getActiveConversation;
    this.notify = notify;
    this.featureError = featureError || ((msg, err) => {
      this.notify?.(msg);
      this.logger?.warn?.("pinned.featureError", { msg, error: errorText(err) });
    });
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.window = windowRef;
    this.document = documentRef;
    this.logger = logger;
    this.unpinMessage = unpinMessage;
    this.compactRefreshAt = 0;
    this.compactConversationId = null;
    this.compactMessageId = null;
    this.compactLoading = false;
    this.boundModalRoot = null;
    this.handleModalAction = async (event) => {
      const target = event.target;
      const button = target?.closest?.("[data-rim-pinned-action]");
      if (!button) return;
      const action = button.dataset?.rimPinnedAction;
      const messageId = button.dataset?.messageId || "";
      if (action === "jump") this.window?.jumpToMessage?.(messageId, button.dataset.conversationId || this.getActiveConversation?.()?.id || void 0, button.dataset.createdAt || null);
      else if (action === "unpin") {
        if (this.unpinMessage) {
          try {
            const result = await this.unpinMessage(messageId);
            if (result?.ok) await this.open();
          } catch (error) {
            this.logger?.warn?.("pinned.unpin.failed", { messageId, message: errorText(error) });
            this.notify?.("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0443\u0431\u0440\u0430\u0442\u044C \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435.");
          }
        } else {
          this.window?.unpinMessage?.(messageId);
          this.window?.openPinnedMessages?.();
        }
      } else if (action === "close") {
        this.#detachModalListeners();
        this.window?.closeModal?.();
      }
    };
  }
  #detachModalListeners() {
    const root = this.boundModalRoot;
    if (!root) return;
    root.removeEventListener?.("click", this.handleModalAction);
    this.boundModalRoot = null;
  }
  dispose() {
    this.#detachModalListeners();
  }
  #show(html) {
    this.showModal(html);
    const root = this.document?.getElementById?.("modalRoot") || this.window?.document?.getElementById?.("modalRoot");
    if (this.boundModalRoot && this.boundModalRoot !== root) this.#detachModalListeners();
    if (!root) return;
    root.removeEventListener?.("click", this.handleModalAction);
    root.addEventListener?.("click", this.handleModalAction);
    this.boundModalRoot = root;
  }
  async renderCompactBanner({ force = false } = {}) {
    const conversation = this.getActiveConversation?.();
    const user = this.getUser?.();
    const documentRef = this.document;
    if (!conversation?.id || !user?.id || !documentRef) return Err(new Error("\u041D\u0435\u0442 \u043A\u043E\u043D\u0442\u0435\u0439\u043D\u0435\u0440\u0430 \u0434\u043B\u044F \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F."));
    const messagesNode = documentRef.getElementById("messages");
    if (!messagesNode?.parentNode) return Err(new Error("\u041D\u0435\u0442 \u043A\u043E\u043D\u0442\u0435\u0439\u043D\u0435\u0440\u0430 \u0434\u043B\u044F \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F."));
    const client = this.client;
    if (!client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u044B\u0445 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
    const conversationId = String(conversation.id);
    const userId = String(user.id);
    const isCurrent = () => String(this.getActiveConversation?.()?.id || "") === conversationId && String(this.getUser?.()?.id || "") === userId;
    const now = Date.now();
    if (this.compactLoading || !force && this.compactConversationId === conversationId && now - this.compactRefreshAt < 5e3) {
      return Ok({ skipped: true });
    }
    this.compactLoading = true;
    this.compactConversationId = conversationId;
    this.compactRefreshAt = now;
    try {
      const { data, error } = await client.from("message_pins").select("message_id,chat_messages(body,sticker_id,created_at)").eq("user_id", user.id).eq("conversation_id", conversation.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) return Err(error);
      if (!isCurrent()) return Ok({ stale: true });
      const pin = isRecord(data) ? data : null;
      const previous = documentRef.getElementById("rimPinnedMessageBanner");
      if (!pin || !isIdentifier(pin.message_id)) {
        previous?.remove?.();
        this.compactMessageId = null;
        return Ok({ visible: false });
      }
      const messageId = String(pin.message_id);
      const chatMessage = isRecord(pin.chat_messages) ? pin.chat_messages : null;
      const preview = String(chatMessage?.body || chatMessage?.sticker_id || "\u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435").replace(/\s+/g, " ").trim().slice(0, 180);
      if (previous && this.compactMessageId === messageId) {
        const text = previous.querySelector?.("[data-rim-pinned-preview]");
        if (text) text.textContent = preview;
        return Ok({ visible: true, messageId, unchanged: true });
      }
      const button = documentRef.createElement("button");
      button.type = "button";
      button.id = "rimPinnedMessageBanner";
      button.className = "rim-pinned-message-banner";
      button.setAttribute("aria-label", "\u041F\u0435\u0440\u0435\u0439\u0442\u0438 \u043A \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u043E\u043C\u0443 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044E");
      const icon = documentRef.createElement("span");
      icon.className = "rim-pinned-message-icon";
      icon.textContent = "\u{1F4CC}";
      const copy = documentRef.createElement("span");
      copy.className = "rim-pinned-message-copy";
      const title = documentRef.createElement("b");
      title.textContent = "\u0417\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435";
      const body = documentRef.createElement("span");
      body.dataset.rimPinnedPreview = "1";
      body.textContent = preview;
      copy.append(title, body);
      const arrow = documentRef.createElement("span");
      arrow.className = "rim-pinned-message-arrow";
      arrow.textContent = "\u203A";
      button.append(icon, copy, arrow);
      const createdAt = typeof chatMessage?.created_at === "string" ? chatMessage.created_at : null;
      button.addEventListener("click", () => this.window?.jumpToMessage?.(messageId, conversationId, createdAt));
      previous?.remove?.();
      messagesNode.parentNode.insertBefore(button, messagesNode);
      this.compactMessageId = messageId;
      return Ok({ visible: true, messageId });
    } catch (error) {
      const normalized = error instanceof Error ? error : new Error(String(error));
      this.logger?.warn?.("pinned.compact_banner.failed", { conversationId, message: normalized.message });
      return Err(normalized);
    } finally {
      this.compactLoading = false;
    }
  }
  async open() {
    const conversation = this.getActiveConversation?.();
    const user = this.getUser?.();
    if (!conversation?.id) return Err(new Error("\u041D\u0435\u0442 \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0433\u043E \u0447\u0430\u0442\u0430."));
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    const client = this.client;
    if (!client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u044B\u0445 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
    const conversationId = String(conversation.id);
    const userId = String(user.id);
    const isCurrent = () => String(this.getActiveConversation?.()?.id || "") === conversationId && String(this.getUser?.()?.id || "") === userId;
    try {
      const { data, error } = await client.from("message_pins").select("message_id,created_at,chat_messages(id,body,sticker_id,created_at)").eq("user_id", user.id).eq("conversation_id", conversation.id).order("created_at", { ascending: false });
      if (error) {
        this.featureError("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u043E\u0435", error);
        return Err(error);
      }
      if (!isCurrent()) return Ok({ stale: true });
      const rows = Array.isArray(data) ? data.filter(isRecord) : [];
      const html = rows.map((x) => {
        const chatMessage = isRecord(x.chat_messages) ? x.chat_messages : null;
        const body = chatMessage?.body || chatMessage?.sticker_id || "\u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435";
        const messageId = escapeHtml(x.message_id);
        return `<div class="feature-comment"><div>${escapeHtml(body)}</div><div class="feature-actions"><button class="action-btn" type="button" data-rim-pinned-action="jump" data-message-id="${messageId}" data-conversation-id="${escapeHtml(conversation.id)}" data-created-at="${escapeHtml(chatMessage?.created_at || "")}">\u041F\u0435\u0440\u0435\u0439\u0442\u0438</button><button class="action-btn danger-btn" type="button" data-rim-pinned-action="unpin" data-message-id="${messageId}">\u0423\u0431\u0440\u0430\u0442\u044C</button></div></div>`;
      }).join("");
      this.#show(
        `<h2 class="modal-title">\u{1F4CC} \u0417\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u044B\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F</h2>${html || '<div class="empty-state">\u041D\u0435\u0442 \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u044B\u0445 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439.</div>'}<button class="primary-btn" style="width:100%" type="button" data-rim-pinned-action="close">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>`
      );
      this.logger?.info?.("pinnedMessages.opened", { conversationId: conversation.id, count: rows.length });
      return Ok({ conversationId: conversation.id, count: rows.length });
    } catch (error) {
      const normalized = error instanceof Error ? error : new Error(String(error));
      this.featureError("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u043E\u0435", normalized);
      return Err(normalized);
    }
  }
}
export {
  PinnedMessagesController
};

Generated JavaScript is stale: src/composition/chat-audience.js (run npm run sync:typescript)
