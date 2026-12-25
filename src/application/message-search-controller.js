import { escapeHtml } from "../core/html.js";
function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}
class MessageSearchController {
  repository;
  e2eMessageStore;
  getConversation;
  timeline;
  document;
  window;
  logger;
  root = null;
  sequence = 0;
  timer = null;
  disposed = false;
  constructor({
    repository,
    e2eMessageStore = null,
    getConversation,
    timeline,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null
  }) {
    this.repository = repository;
    this.e2eMessageStore = e2eMessageStore;
    this.getConversation = getConversation;
    this.timeline = timeline;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
  }
  #isCurrent(sequence, conversationId) {
    return sequence === this.sequence && Boolean(this.root) && String(this.getConversation?.()?.id ?? "") === conversationId;
  }
  open() {
    if (this.disposed || !this.document?.body) return;
    const conversation = this.getConversation?.();
    if (!conversation?.id) {
      this.window?.toast?.("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u043E\u0442\u043A\u0440\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443.");
      return;
    }
    this.close();
    const root = this.document.createElement("section");
    root.className = "rim-chat-search";
    root.innerHTML = `<div class="rim-chat-search-backdrop" data-rim-search-close="1"></div>
      <div class="rim-chat-search-panel" role="dialog" aria-modal="true" aria-label="\u041F\u043E\u0438\u0441\u043A \u043F\u043E \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435">
        <header><b>\u041F\u043E\u0438\u0441\u043A \u043F\u043E \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435</b><button type="button" class="icon-btn" data-rim-search-close="1" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C">\xD7</button></header>
        <input class="field" id="rimConversationSearchInput" maxlength="100" autocomplete="off" placeholder="\u041D\u0430\u0439\u0442\u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435\u2026">
        <div class="rim-chat-search-hint">\u041F\u043E\u0438\u0441\u043A \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D \u0442\u0435\u043A\u0443\u0449\u0435\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u043E\u0439. \u0412 \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0445 \u0447\u0430\u0442\u0430\u0445 \u043F\u043E\u0438\u0441\u043A \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E \u043D\u0430 \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435.</div>
        <div class="rim-chat-search-results" id="rimConversationSearchResults"><div class="empty-state">\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043C\u0438\u043D\u0438\u043C\u0443\u043C \u0434\u0432\u0430 \u0441\u0438\u043C\u0432\u043E\u043B\u0430.</div></div>
      </div>`;
    this.document.body.append(root);
    this.root = root;
    root.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest("[data-rim-search-close]")) this.close();
      const hit = target.closest("[data-rim-search-hit]");
      if (hit) void this.openHit(hit.dataset.rimSearchHit || "");
    });
    const input = root.querySelector("#rimConversationSearchInput");
    input?.addEventListener("input", () => this.schedule());
    input?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        this.schedule(0);
      }
    });
    input?.focus();
  }
  schedule(delay = 300) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run();
    }, delay);
  }
  async run() {
    if (this.disposed || !this.root) return;
    const sequence = ++this.sequence;
    const query = String(this.root.querySelector("#rimConversationSearchInput")?.value || "").trim();
    const out = this.root.querySelector("#rimConversationSearchResults");
    if (!out) return;
    if (query.length < 2) {
      out.innerHTML = '<div class="empty-state">\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043C\u0438\u043D\u0438\u043C\u0443\u043C \u0434\u0432\u0430 \u0441\u0438\u043C\u0432\u043E\u043B\u0430.</div>';
      return;
    }
    out.innerHTML = '<div class="notice">\u041F\u043E\u0438\u0441\u043A\u2026</div>';
    const conversation = this.getConversation?.();
    if (!conversation?.id) {
      out.innerHTML = '<div class="notice">\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0443\u0436\u0435 \u0437\u0430\u043A\u0440\u044B\u0442\u0430.</div>';
      return;
    }
    const conversationId = String(conversation.id);
    try {
      const protectedScope = conversation.is_secret === true || conversation.e2e_mode === "required";
      let rows;
      if (protectedScope) {
        if (typeof this.e2eMessageStore?.searchConversation !== "function") {
          throw new Error("\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0439 \u043F\u043E\u0438\u0441\u043A E2E-\u0438\u0441\u0442\u043E\u0440\u0438\u0438 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
        }
        rows = await this.e2eMessageStore.searchConversation(conversation.id, query, { limit: 30 });
      } else {
        const result = await this.repository.searchInConversation(conversation.id, query, { limit: 30 });
        if (!result.ok) throw result.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u044B\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u043F\u043E\u0438\u0441\u043A.");
        rows = result.value || [];
      }
      if (!this.#isCurrent(sequence, conversationId)) return;
      out.innerHTML = rows.length ? rows.map((row) => {
        const id = row.id || row.messageId || "";
        const createdAt = row.created_at || new Date(row.timestamp || Date.now()).toISOString();
        return '<button type="button" class="rim-chat-search-hit" data-rim-search-hit="' + escapeHtml(id) + '"><span>' + escapeHtml(new Date(createdAt).toLocaleString("ru-RU", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })) + "</span><b>" + escapeHtml(row.body || "\u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435") + "</b></button>";
      }).join("") : '<div class="empty-state">\u0421\u043E\u0432\u043F\u0430\u0434\u0435\u043D\u0438\u0439 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E.</div>';
    } catch (error) {
      if (!this.#isCurrent(sequence, conversationId)) return;
      this.logger?.warn?.("messages.search.failed", { message: messageOf(error) });
      out.innerHTML = `<div class="notice">${escapeHtml(messageOf(error))}</div>`;
    }
  }
  async openHit(messageId) {
    const conversation = this.getConversation?.();
    if (!conversation?.id || !messageId || !this.root) return;
    const sequence = this.sequence;
    const conversationId = String(conversation.id);
    const query = String(this.root.querySelector("#rimConversationSearchInput")?.value || "").trim();
    const protectedScope = conversation.is_secret === true || conversation.e2e_mode === "required";
    try {
      let target;
      if (protectedScope) {
        const rows = await this.e2eMessageStore?.searchConversation?.(conversation.id, query, { limit: 500 }) || [];
        const match = rows.find((item) => String(item.messageId || item.id) === String(messageId));
        if (match) target = {
          ...match,
          id: String(match.messageId || match.id),
          conversation_id: String(match.conversationId || conversation.id),
          created_at: new Date(Number(match.timestamp || Date.now())).toISOString()
        };
      } else {
        const results = await this.repository.searchInConversation(conversation.id, query, { limit: 30 });
        if (!results.ok) throw results.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u043D\u0430\u0439\u0434\u0435\u043D\u043D\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435.");
        target = results.value?.find((item) => String(item.id) === String(messageId));
      }
      if (!this.#isCurrent(sequence, conversationId)) return;
      if (!target) {
        this.window?.toast?.("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0431\u043E\u043B\u044C\u0448\u0435 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E \u0432 \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0439 \u0438\u0441\u0442\u043E\u0440\u0438\u0438.");
        return;
      }
      await this.timeline.loadAround(target);
      if (!this.#isCurrent(sequence, conversationId)) return;
      this.close();
      const safeId = this.window?.CSS?.escape?.(messageId) || messageId.replace(/[^a-zA-Z0-9_-]/g, "");
      const node = this.document?.querySelector(`.message[data-id="${safeId}"]`);
      node?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      node?.classList?.add("rim-search-hit-active");
      setTimeout(() => node?.classList?.remove("rim-search-hit-active"), 2200);
    } catch (error) {
      if (!this.#isCurrent(sequence, conversationId)) return;
      this.logger?.warn?.("messages.search.open_hit.failed", { message: messageOf(error) });
      this.window?.toast?.(messageOf(error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0435\u0440\u0435\u0439\u0442\u0438 \u043A \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044E.");
    }
  }
  close() {
    this.sequence += 1;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.root?.remove();
    this.root = null;
  }
  dispose() {
    this.disposed = true;
    this.close();
  }
}
export {
  MessageSearchController
};
