import { Err, Ok } from "../core/result.js";
import { createClientMessageId } from "../domain/message.js";
function isRecord(value) {
  return typeof value === "object" && value !== null;
}
function isIdentifier(value) {
  return typeof value === "string" || typeof value === "number";
}
function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}
class ForwardMessageService {
  constructor({
    client,
    e2eScopeRepository = null,
    getUser,
    getMessages = () => [],
    getConversations = () => [],
    getActiveConversation = () => null,
    notify = () => {
    },
    closeModal = null,
    showModal = null,
    reloadMessages = async () => {
    },
    windowRef = globalThis.window,
    documentRef = globalThis.document,
    logger = null
  } = {}) {
    this.client = client;
    this.e2eScopeRepository = e2eScopeRepository;
    this.getUser = getUser;
    this.getMessages = getMessages;
    this.getConversations = getConversations;
    this.getActiveConversation = getActiveConversation;
    this.notify = notify;
    this.closeModal = closeModal || (() => this.window?.closeModal?.());
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.reloadMessages = reloadMessages;
    this.window = windowRef;
    this.document = documentRef;
    this.logger = logger;
    this.inFlight = /* @__PURE__ */ new Set();
    this.boundModalRoot = null;
    this.handleModalSearch = (event) => {
      const target = event.target;
      const input = target?.closest?.("#rimForwardSearch");
      if (!input) return;
      const query = String(input.value || "").trim().toLocaleLowerCase("ru");
      const list = this.document?.getElementById?.("rimForwardChatList");
      for (const node of list?.querySelectorAll?.("[data-rim-forward-item]") || []) {
        const item = node;
        item.hidden = Boolean(query) && !String(item.textContent || "").toLocaleLowerCase("ru").includes(query);
      }
    };
    this.handleModalAction = (event) => {
      const target = event.target;
      const button = target?.closest?.("[data-rim-forward-action]");
      if (!button) return;
      if (button.dataset?.rimForwardAction === "choose") {
        const hideSender = Boolean(this.document?.getElementById?.("rimForwardHideSender")?.checked);
        const caption = String(this.document?.getElementById?.("rimForwardCaption")?.value || "").trim().slice(0, 1e3);
        this.window?.rimForwardMessage?.(button.dataset.messageId || "", button.dataset.conversationId || "", hideSender, caption);
      }
    };
  }
  #detachModalListeners() {
    const root = this.boundModalRoot;
    if (!root) return;
    root.removeEventListener?.("click", this.handleModalAction);
    root.removeEventListener?.("input", this.handleModalSearch);
    this.boundModalRoot = null;
  }
  dispose() {
    this.#detachModalListeners();
  }
  #show(html) {
    this.showModal(html);
    const root = this.document?.getElementById?.("modalRoot");
    if (this.boundModalRoot && this.boundModalRoot !== root) this.#detachModalListeners();
    if (!root) return;
    root.removeEventListener?.("click", this.handleModalAction);
    root.removeEventListener?.("input", this.handleModalSearch);
    root.addEventListener?.("click", this.handleModalAction);
    root.addEventListener?.("input", this.handleModalSearch);
    this.boundModalRoot = root;
  }
  async exclusive(key, operation) {
    if (this.inFlight.has(key)) return Err(new Error("\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u0443\u0436\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F."));
    this.inFlight.add(key);
    try {
      return await operation();
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.inFlight.delete(key);
    }
  }
  chooseTarget(messageId) {
    const activeId = this.getActiveConversation?.()?.id;
    const chats = (this.getConversations?.() || []).filter((c) => ["direct", "group"].includes(String(c?.type || "")) && String(c.id) !== String(activeId));
    const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[ch] || ch);
    const id = esc(messageId);
    const list = chats.map((c) => {
      const peer = c.other_profile || c.peer_profile || null;
      const rawTitle = c.type === "direct" ? peer?.display_name?.trim() || peer?.username?.trim() || c.title?.trim() || "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u0431\u0435\u0437 \u0438\u043C\u0435\u043D\u0438" : c.title?.trim() || "\u0413\u0440\u0443\u043F\u043F\u0430 \u0431\u0435\u0437 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F";
      const title = esc(rawTitle);
      const kind = c.type === "group" ? "\u0413\u0440\u0443\u043F\u043F\u043E\u0432\u0430\u044F \u0431\u0435\u0441\u0435\u0434\u0430" : peer?.username ? "\u041B\u0438\u0447\u043D\u044B\u0439 \u0447\u0430\u0442 \xB7 @" + esc(peer.username) : "\u041B\u0438\u0447\u043D\u044B\u0439 \u0447\u0430\u0442";
      const lastMessage = c.last_message && typeof c.last_message === "object" ? c.last_message.body || c.last_message.preview || "" : c.last_message_preview || c.last_message_body || "";
      const preview = esc(lastMessage || "\u041D\u0435\u0442 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439");
      const activity = c.last_message_at || c.last_message?.created_at || c.updated_at || null;
      let time = "";
      if (activity) {
        const date = new Date(activity);
        if (Number.isFinite(date.getTime())) time = date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
      }
      const unread = Math.max(0, Number(c.unread_count || c.unread || 0) || 0);
      const initial = esc(String(rawTitle).trim().slice(0, 1).toLocaleUpperCase("ru") || "\u0420");
      return `<article class="rim-forward-chat-row" data-rim-forward-item>
        <button class="rim-forward-chat-target" type="button" data-rim-forward-action="choose" data-message-id="${id}" data-conversation-id="${esc(c.id)}">
          <span class="rim-forward-chat-avatar" aria-hidden="true">${initial}</span>
          <span class="rim-forward-chat-copy"><b>${title}</b><small>${kind}${time ? " \xB7 " + esc(time) : ""}</small><span>${preview}</span></span>
          ${unread ? `<span class="rim-forward-chat-unread">${Math.min(unread, 99)}${unread > 99 ? "+" : ""}</span>` : ""}
          <span class="rim-forward-chat-arrow" aria-hidden="true">\u203A</span>
        </button>
      </article>`;
    }).join("") || '<div class="empty-state">\u041D\u0435\u0442 \u0434\u0440\u0443\u0433\u0438\u0445 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A.</div>';
    this.#show(`<div class="rim-forward-picker">
      <h2 class="modal-title">\u041F\u0435\u0440\u0435\u0441\u043B\u0430\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435</h2>
      <input id="rimForwardSearch" class="field rim-forward-search" type="search" placeholder="\u041F\u043E\u0438\u0441\u043A \u043F\u043E \u0447\u0430\u0442\u0430\u043C\u2026" aria-label="\u041F\u043E\u0438\u0441\u043A \u043F\u043E \u0447\u0430\u0442\u0430\u043C">
      <div class="rim-forward-composer">
        <label class="rim-forward-hide"><input type="checkbox" id="rimForwardHideSender"> \u0421\u043A\u0440\u044B\u0442\u044C \u0438\u043C\u044F \u0438\u0441\u0445\u043E\u0434\u043D\u043E\u0433\u043E \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u0435\u043B\u044F</label>
        <label class="rim-forward-caption-label" for="rimForwardCaption">\u041F\u043E\u0434\u043F\u0438\u0441\u044C \u043F\u0435\u0440\u0435\u0434 \u043F\u0435\u0440\u0435\u0441\u043B\u0430\u043D\u043D\u044B\u043C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435\u043C</label>
        <textarea id="rimForwardCaption" class="field rim-forward-caption" rows="2" maxlength="1000" placeholder="\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0439\u2026"></textarea>
        <div class="rim-update-muted">\u0418\u043C\u044F \u0430\u0432\u0442\u043E\u0440\u0430 \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u0435\u0442\u0441\u044F \u043F\u043E \u0443\u043C\u043E\u043B\u0447\u0430\u043D\u0438\u044E. \u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u043F\u043E\u043B\u0443\u0447\u0430\u0442\u0435\u043B\u044F \u0438\u0437 \u0441\u043F\u0438\u0441\u043A\u0430 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A.</div>
      </div>
      <div id="rimForwardChatList" class="rim-forward-chat-list" aria-label="\u0421\u043F\u0438\u0441\u043E\u043A \u0447\u0430\u0442\u043E\u0432">${list}</div>
    </div>`);
  }
  async forward(messageId, conversationId, hideSender = false, caption = "") {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    if (!messageId || !conversationId) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0438\u043B\u0438 \u0447\u0430\u0442."));
    return this.exclusive(`forward:${messageId}:${conversationId}`, async () => {
      const source = (this.getMessages?.() || []).find((row) => String(row.id) === String(messageId));
      if (!source) return Err(new Error("\u0418\u0441\u0445\u043E\u0434\u043D\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E."));
      if (source.deleted_at) return Err(new Error("\\u0423\\u0434\\u0430\\u043B\\u0451\\u043D\\u043D\\u043E\\u0435 \\u0441\\u043E\\u043E\\u0431\\u0449\\u0435\\u043D\\u0438\\u0435 \\u043D\\u0435\\u043B\\u044C\\u0437\\u044F \\u043F\\u0435\\u0440\\u0435\\u0441\\u043B\\u0430\\u0442\\u044C."));
      if (!this.client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u043F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0438 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
      const sourceConversation = this.getActiveConversation?.();
      if (!sourceConversation?.id || source.conversation_id != null && String(source.conversation_id) !== String(sourceConversation.id)) {
        return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0438\u0441\u0445\u043E\u0434\u043D\u0443\u044E \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443; \u043F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
      }
      if (source._rimLocalOnly === true || source._rimE2E === true || source._rimEncrypted === true || source.encryption_version != null || source.encrypted_payload != null || sourceConversation.is_secret === true || ["pending", "required"].includes(String(sourceConversation.e2e_mode || ""))) {
        return Err(new Error("\u041F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0430 E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u043F\u043E\u043A\u0430 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0430; \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u0431\u0443\u0434\u0435\u0442 \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D \u0432 \u0434\u0440\u0443\u0433\u0443\u044E \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443."));
      }
      const e2eScopeRepository = this.e2eScopeRepository;
      if (typeof e2eScopeRepository?.getScope !== "function") {
        return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C E2E \u0438\u0441\u0445\u043E\u0434\u043D\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438; \u043F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
      }
      let sourceScopeInput = null;
      if (sourceConversation.type === "direct") {
        sourceScopeInput = { type: "direct", id: String(sourceConversation.id) };
      } else if (sourceConversation.type === "group" && typeof sourceConversation.is_private === "boolean") {
        sourceScopeInput = { type: "group", id: String(sourceConversation.id), is_private: sourceConversation.is_private };
      } else if (sourceConversation.type !== "channel") {
        return Err(new Error("\u0422\u0438\u043F \u0438\u0441\u0445\u043E\u0434\u043D\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u043D\u0435 \u0440\u0430\u0441\u043F\u043E\u0437\u043D\u0430\u043D; \u043F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
      }
      if (sourceScopeInput) {
        const sourceScope = await e2eScopeRepository.getScope(sourceScopeInput, user.id);
        if (!sourceScope?.ok) return Err(sourceScope?.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C E2E \u0438\u0441\u0445\u043E\u0434\u043D\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
        if (typeof sourceScope.value?.enabled !== "boolean") return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0440\u0435\u0436\u0438\u043C E2E \u0438\u0441\u0445\u043E\u0434\u043D\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438; \u043F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
        if (sourceScope.value.enabled || sourceScope.value.pendingActivation === true) {
          return Err(new Error("\u0418\u0441\u0445\u043E\u0434\u043D\u0430\u044F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0442\u0440\u0435\u0431\u0443\u0435\u0442 E2E. \u041F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0430 \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u043C \u0441\u0435\u0440\u0432\u0435\u0440\u043D\u044B\u043C \u043C\u0435\u0445\u0430\u043D\u0438\u0437\u043C\u043E\u043C \u0437\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u0430."));
        }
      }
      const { data: member, error: me } = await this.client.from("conversation_members").select("conversation_id").eq("conversation_id", conversationId).eq("user_id", user.id).maybeSingle();
      if (me) return Err(me);
      if (!member) return Err(new Error("\u041D\u0435\u0442 \u0434\u043E\u0441\u0442\u0443\u043F\u0430 \u043A \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u043E\u043C\u0443 \u0447\u0430\u0442\u0443."));
      if (typeof e2eScopeRepository?.getScope !== "function") {
        return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C E2E \u0446\u0435\u043B\u0435\u0432\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438; \u043F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
      }
      const targetResult = await this.client.from("conversations").select("id,type,is_private").eq("id", conversationId).maybeSingle();
      if (targetResult.error) return Err(targetResult.error);
      if (!targetResult.data) return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0440\u0435\u0436\u0438\u043C \u0446\u0435\u043B\u0435\u0432\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
      if (!isRecord(targetResult.data) || !isIdentifier(targetResult.data.id)) return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0440\u0435\u0436\u0438\u043C \u0446\u0435\u043B\u0435\u0432\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
      const target = targetResult.data;
      if (typeof target.type !== "string" || !["direct", "group"].includes(target.type)) return Err(new Error("\u0422\u0438\u043F \u0446\u0435\u043B\u0435\u0432\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u043D\u0435 \u0440\u0430\u0441\u043F\u043E\u0437\u043D\u0430\u043D; \u043F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
      if (target.type === "group" && typeof target.is_private !== "boolean") return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u043E\u0441\u0442\u044C \u0446\u0435\u043B\u0435\u0432\u043E\u0439 \u0433\u0440\u0443\u043F\u043F\u044B; \u043F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
      const scopeInput = target.type === "direct" ? { type: "direct", id: String(target.id) } : { type: "group", id: String(target.id), is_private: target.is_private };
      const scope = await e2eScopeRepository.getScope(scopeInput, user.id);
      if (!scope?.ok) return Err(scope?.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C E2E \u0446\u0435\u043B\u0435\u0432\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
      if (typeof scope.value?.enabled !== "boolean") return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0440\u0435\u0436\u0438\u043C E2E \u0446\u0435\u043B\u0435\u0432\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438; \u043F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
      if (scope.value.enabled || scope.value.pendingActivation === true) return Err(new Error("\u0426\u0435\u043B\u0435\u0432\u0430\u044F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0442\u0440\u0435\u0431\u0443\u0435\u0442 E2E. \u041F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0430 \u0447\u0435\u0440\u0435\u0437 \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0441\u0435\u0440\u0432\u0435\u0440\u043D\u044B\u0439 \u043C\u0435\u0445\u0430\u043D\u0438\u0437\u043C \u0437\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u0430."));
      const captionText = String(caption || "").trim().slice(0, 1e3);
      const payload = {
        conversation_id: conversationId,
        sender_id: user.id,
        body: source.body || "",
        sticker_id: source.sticker_id || null,
        forwarded_from_user_id: source.forwarded_from_user_id || source.sender_id,
        forwarded_from_message_id: source.forwarded_from_message_id || source.id,
        forwarded_hide_sender: !!hideSender,
        client_message_id: createClientMessageId()
      };
      const copiedPaths = [];
      const fileExt = (name) => {
        const x = String(name || "file").split(".").pop()?.toLowerCase() || "";
        return /^[a-z0-9]{1,8}$/.test(x) ? x : "bin";
      };
      const clonePath = async (path, name) => {
        if (!path) return null;
        const sourcePath = String(path);
        const objectId = globalThis.crypto?.randomUUID?.();
        if (!objectId) throw new Error("\u0411\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u044B\u0439 \u0433\u0435\u043D\u0435\u0440\u0430\u0442\u043E\u0440 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440\u043E\u0432 \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0439 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
        const target2 = `${user.id}/${conversationId}/${objectId}.${fileExt(name || path)}`;
        const { error: copyError } = await this.client.storage.from("chat-files").copy(sourcePath, target2);
        if (copyError) throw copyError;
        copiedPaths.push(target2);
        return target2;
      };
      let insertedMessageId = null;
      let captionMessageId = null;
      try {
        if (captionText) {
          const { data: captionData, error: captionError } = await this.client.from("chat_messages").insert({ conversation_id: conversationId, sender_id: user.id, body: captionText, client_message_id: createClientMessageId() }).select("id").single();
          if (captionError) throw captionError;
          if (!isRecord(captionData) || !isIdentifier(captionData.id)) throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0443 \u043F\u043E\u0434\u043F\u0438\u0441\u0438 \u043A \u043F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0435.");
          captionMessageId = captionData.id;
        }
        if (source.image_path) {
          payload.image_path = await clonePath(source.image_path, source.image_path);
        }
        if (source.attachment_path) {
          payload.attachment_path = await clonePath(source.attachment_path, source.attachment_name || source.attachment_path);
          for (const key of ["attachment_name", "attachment_mime_type", "attachment_size", "attachment_kind", "duration_seconds", "width", "height"]) {
            if (source[key] !== void 0 && source[key] !== null) payload[key] = source[key];
          }
        }
        const { data, error } = await this.client.from("chat_messages").insert(payload).select("id,conversation_id,created_at").single();
        if (error) throw error;
        if (!isRecord(data) || !isIdentifier(data.id)) throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0441\u043E\u0437\u0434\u0430\u043D\u0438\u0435 \u043F\u0435\u0440\u0435\u0441\u043B\u0430\u043D\u043D\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F.");
        insertedMessageId = data.id;
        const { data: rows, error: attError } = await this.client.from("chat_message_attachments").select("*").eq("message_id", source.id);
        if (attError) throw attError;
        if (!Array.isArray(rows)) throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u044F \u0438\u0441\u0445\u043E\u0434\u043D\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F.");
        for (const value of rows) {
          if (!isRecord(value)) throw new Error("\u041C\u0435\u0442\u0430\u0434\u0430\u043D\u043D\u044B\u0435 \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u044F \u0438\u043C\u0435\u044E\u0442 \u043D\u0435\u0432\u0435\u0440\u043D\u044B\u0439 \u0444\u043E\u0440\u043C\u0430\u0442.");
          const row = value;
          if (!row.storage_path) throw new Error("\u0423 \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u044F \u043E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 \u043F\u0443\u0442\u044C \u0432 \u0445\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435; \u043F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0430 \u043E\u0442\u043C\u0435\u043D\u0435\u043D\u0430.");
          const storagePath = await clonePath(row.storage_path, row.file_name);
          if (!storagePath) throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0435; \u043F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0430 \u043E\u0442\u043C\u0435\u043D\u0435\u043D\u0430.");
          const { error: metaError } = await this.client.from("chat_message_attachments").insert({
            message_id: data.id,
            storage_path: storagePath,
            file_name: row.file_name,
            mime_type: row.mime_type,
            media_kind: row.media_kind,
            byte_size: row.byte_size,
            duration_seconds: row.duration_seconds,
            width: row.width,
            height: row.height
          });
          if (metaError) throw metaError;
        }
        this.#detachModalListeners();
        this.closeModal?.();
        this.notify(hideSender ? "\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043F\u0435\u0440\u0435\u0441\u043B\u0430\u043D\u043E \u0431\u0435\u0437 \u0438\u043C\u0435\u043D\u0438 \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u0435\u043B\u044F." : "\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043F\u0435\u0440\u0435\u0441\u043B\u0430\u043D\u043E.");
        if (String(this.getActiveConversation?.()?.id) === String(conversationId)) {
          await this.reloadMessages();
        }
        return Ok(data);
      } catch (error) {
        let messageCleanupSucceeded = !insertedMessageId;
        if (insertedMessageId) {
          try {
            const attachmentCleanup = await this.client.from("chat_message_attachments").delete().eq("message_id", insertedMessageId);
            if (attachmentCleanup.error) throw attachmentCleanup.error;
            const { data: deletedMessage, error: cleanupError } = await this.client.from("chat_messages").update({ deleted_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", insertedMessageId).eq("sender_id", user.id).select("id").maybeSingle();
            if (cleanupError) throw cleanupError;
            if (!isRecord(deletedMessage) || String(deletedMessage.id || "") !== String(insertedMessageId)) {
              throw new Error("\\u041D\\u0435 \\u0443\\u0434\\u0430\\u043B\\u043E\\u0441\\u044C \\u043F\\u043E\\u0434\\u0442\\u0432\\u0435\\u0440\\u0434\\u0438\\u0442\\u044C \\u0443\\u0434\\u0430\\u043B\\u0435\\u043D\\u0438\\u0435 \\u0447\\u0430\\u0441\\u0442\\u0438\\u0447\\u043D\\u043E \\u0441\\u043E\\u0437\\u0434\\u0430\\u043D\\u043D\\u043E\\u0433\\u043E \\u0441\\u043E\\u043E\\u0431\\u0449\\u0435\\u043D\\u0438\\u044F; \\u043A\\u043E\\u043F\\u0438\\u0438 \\u0432\\u043B\\u043E\\u0436\\u0435\\u043D\\u0438\\u0439 \\u0441\\u043E\\u0445\\u0440\\u0430\\u043D\\u0435\\u043D\\u044B.");
            }
            messageCleanupSucceeded = true;
          } catch (cleanupError) {
            this.logger?.error?.("message.forward.rollback.failed", { messageId: String(insertedMessageId), message: errorText(cleanupError) });
          }
        }
        if (captionMessageId) {
          try {
            const { data: deletedCaption, error: captionCleanupError } = await this.client.from("chat_messages").update({ deleted_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", captionMessageId).eq("sender_id", user.id).select("id").maybeSingle();
            if (captionCleanupError || !isRecord(deletedCaption) || String(deletedCaption.id || "") !== String(captionMessageId)) {
              throw captionCleanupError || new Error("\\u041D\\u0435 \\u0443\\u0434\\u0430\\u043B\\u043E\\u0441\\u044C \\u043F\\u043E\\u0434\\u0442\\u0432\\u0435\\u0440\\u0434\\u0438\\u0442\\u044C \\u0443\\u0434\\u0430\\u043B\\u0435\\u043D\\u0438\\u0435 \\u043F\\u043E\\u0434\\u043F\\u0438\\u0441\\u0438.");
            }
          } catch (captionCleanupError) {
            this.logger?.error?.("message.forward.caption_rollback.failed", { messageId: String(captionMessageId), message: errorText(captionCleanupError) });
          }
        }
        if (messageCleanupSucceeded && copiedPaths.length) {
          try {
            const { error: storageCleanupError } = await this.client.storage.from("chat-files").remove(copiedPaths);
            if (storageCleanupError) {
              this.logger?.error?.("message.forward.storage_cleanup.failed", {
                message: storageCleanupError.message || String(storageCleanupError),
                copiedCount: copiedPaths.length
              });
            }
          } catch (cleanupError) {
            this.logger?.error?.("message.forward.storage_cleanup.failed", {
              message: errorText(cleanupError),
              copiedCount: copiedPaths.length
            });
          }
        }
        return Err(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }
}
export {
  ForwardMessageService
};
