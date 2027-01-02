const htmlEscapes = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};
class FavoritesWorkspace {
  db;
  getUser;
  writer;
  logger;
  document;
  window;
  root = null;
  tab = "notes";
  loadSequence = 0;
  constructor({
    db,
    getUser,
    writer,
    logger,
    documentRef = globalThis.document,
    windowRef = globalThis.window
  } = {}) {
    this.db = db;
    this.getUser = getUser;
    this.writer = writer;
    this.logger = logger;
    this.document = documentRef;
    this.window = windowRef;
  }
  mount() {
    if (!this.root) {
      this.root = this.document.createElement("div");
      this.root.id = "rimFavoritesWorkspace";
      this.root.className = "rim-workspace-overlay";
      this.document.body.append(this.root);
    }
    this.renderShell();
    void this.openTab("notes");
  }
  renderShell() {
    const root = this.root;
    if (!root) return;
    root.innerHTML = `<section class="rim-favorites-app"><header class="rim-favorites-head"><div><div class="rim-favorites-kicker">\u041B\u0418\u0427\u041D\u041E\u0415 \u041F\u0420\u041E\u0421\u0422\u0420\u0410\u041D\u0421\u0422\u0412\u041E</div><h1>\u2B50 \u0418\u0437\u0431\u0440\u0430\u043D\u043D\u043E\u0435</h1><p>\u0421\u043E\u0445\u0440\u0430\u043D\u0451\u043D\u043D\u043E\u0435, \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u044B \u0438 \u043F\u0435\u0440\u0435\u0441\u043B\u0430\u043D\u043D\u044B\u0435 \u0441\u044E\u0434\u0430 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F</p></div><button class="icon-btn" data-close aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C">\xD7</button></header><nav class="rim-favorites-tabs"><button data-tab="notes" class="active">\u0417\u0430\u043C\u0435\u0442\u043A\u0438</button><button data-tab="writer">Lite Writer</button><button data-tab="messages">\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u0438\u0437 \u0420\u0418\u041C\u0430</button></nav><main class="rim-favorites-content" id="rimFavoritesContent"><div class="loading">\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430\u2026</div></main></section>`;
    root.querySelector("[data-close]")?.addEventListener("click", () => this.close());
    root.querySelectorAll("[data-tab]").forEach((button) => {
      button.addEventListener("click", () => void this.openTab(button.dataset.tab || "notes"));
    });
  }
  close({ restoreChatList = true } = {}) {
    this.loadSequence += 1;
    this.root?.remove();
    this.root = null;
    if (!restoreChatList) return;
    const chatWindow = this.document?.getElementById?.("chatWindow");
    const sidebar = this.document?.getElementById?.("sidebar");
    const mobileShellWasOpen = chatWindow?.classList?.contains?.("mobile-active") || sidebar?.classList?.contains?.("mobile-hidden");
    if (mobileShellWasOpen) {
      chatWindow?.classList?.remove?.("open", "mobile-active");
      sidebar?.classList?.remove?.("mobile-hidden");
    }
  }
  #isCurrentUser(userId) {
    try {
      return Boolean(userId) && String(this.getUser?.()?.id ?? "") === String(userId);
    } catch {
      return false;
    }
  }
  #logError(event, error) {
    try {
      this.logger?.error?.(event, error);
    } catch {
    }
  }
  #alert(message) {
    try {
      if (typeof this.window?.alert === "function") this.window.alert(message);
      else globalThis.alert?.(message);
    } catch {
    }
  }
  #confirm(message) {
    try {
      if (typeof this.window?.confirm === "function") return this.window.confirm(message) === true;
      return globalThis.confirm?.(message) === true;
    } catch {
      return false;
    }
  }
  async #deleteItem(button, userId, { tab, eventName, confirmMessage = null, alertOnError = false }) {
    if (!this.#isCurrentUser(userId)) return false;
    if (confirmMessage && !this.#confirm(confirmMessage)) return false;
    try {
      const { error } = await this.db.from("rim_favorite_items").delete().eq("id", button?.dataset?.delete).eq("user_id", userId);
      if (error) throw error;
      if (this.tab === tab && this.#isCurrentUser(userId)) await this.openTab(tab);
      return true;
    } catch (error) {
      this.#logError(eventName, error);
      if (alertOnError) this.#alert("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0443\u0434\u0430\u043B\u0438\u0442\u044C \u043C\u0430\u0442\u0435\u0440\u0438\u0430\u043B.");
      return false;
    }
  }
  async openTab(tab) {
    const allowedTabs = /* @__PURE__ */ new Set(["notes", "writer", "messages"]);
    const activeTab = allowedTabs.has(tab) ? tab : "notes";
    const sequence = ++this.loadSequence;
    this.tab = activeTab;
    this.root?.querySelectorAll("[data-tab]").forEach((button) => {
      button.classList.toggle("active", button.dataset.tab === activeTab);
    });
    const out = this.root?.querySelector("#rimFavoritesContent");
    if (!out) return;
    if (activeTab === "writer") {
      out.innerHTML = `<div class="rim-writer-launch"><div class="rim-writer-launch-icon">\u2712</div><h2>Lite Writer</h2><p>\u041F\u043E\u043B\u043D\u043E\u044D\u043A\u0440\u0430\u043D\u043D\u044B\u0439 \u0442\u0435\u043A\u0441\u0442\u043E\u0432\u044B\u0439 \u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440. \u041F\u0430\u043D\u0435\u043B\u044C \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u043E\u0432 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430 \u043F\u043E \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u043E\u0439 \u043A\u043D\u043E\u043F\u043A\u0435 \u0432\u043D\u0443\u0442\u0440\u0438 \u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440\u0430.</p><button class="primary-btn" id="rimLaunchWriter">\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440</button></div>`;
      out.querySelector("#rimLaunchWriter")?.addEventListener("click", async () => {
        this.close({ restoreChatList: false });
        try {
          if (typeof this.writer === "function") await this.writer();
          else if (typeof this.window?.rimOpenWriter === "function") await this.window.rimOpenWriter();
          else {
            this.logger?.warn?.("writer.not.available");
            this.#alert("Lite Writer \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
          }
        } catch (error2) {
          this.#logError("favorites.writer.open.failed", error2);
          this.#alert("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C Lite Writer.");
        }
      });
      return;
    }
    const user = this.getUser?.();
    if (!user?.id) {
      out.textContent = "\u0412\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442.";
      return;
    }
    const userId = String(user.id);
    out.innerHTML = '<div class="loading">\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430\u2026</div>';
    const types = activeTab === "notes" ? ["text", "link"] : ["message"];
    let response;
    try {
      response = await this.db.from("rim_favorite_items").select("id,item_type,title,body,metadata,created_at").eq("user_id", userId).in("item_type", types).order("created_at", { ascending: false }).limit(200);
    } catch (error2) {
      if (sequence !== this.loadSequence || this.tab !== activeTab || !this.root || !this.#isCurrentUser(userId)) return;
      this.#logError("favorites.load.exception", error2);
      out.textContent = "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043C\u0430\u0442\u0435\u0440\u0438\u0430\u043B\u044B. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443.";
      return;
    }
    if (sequence !== this.loadSequence || this.tab !== activeTab || !this.root || !this.#isCurrentUser(userId)) return;
    const { data, error } = response || {};
    if (error) {
      this.#logError("favorites.load.failed", error);
      out.textContent = "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043C\u0430\u0442\u0435\u0440\u0438\u0430\u043B\u044B. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443.";
      return;
    }
    const rows = Array.isArray(data) ? data : [];
    if (activeTab === "notes") this.renderNotes(out, rows, userId);
    else this.renderMessages(out, rows, userId);
  }
  renderNotes(out, rows, userId = String(this.getUser?.()?.id ?? "")) {
    out.innerHTML = `<form class="rim-favorite-note-form"><input class="field" name="title" maxlength="160" placeholder="\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0437\u0430\u043C\u0435\u0442\u043A\u0438"><textarea class="field" name="body" rows="4" maxlength="20000" placeholder="\u0422\u0435\u043A\u0441\u0442 \u0437\u0430\u043C\u0435\u0442\u043A\u0438 \u0438\u043B\u0438 \u0441\u0441\u044B\u043B\u043A\u0430"></textarea><button class="primary-btn">\uFF0B \u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0437\u0430\u043C\u0435\u0442\u043A\u0443</button></form><div class="rim-favorite-items">${rows.map((item) => `<article class="rim-favorite-item"><header><b>${this.escape(item.title || "\u0417\u0430\u043C\u0435\u0442\u043A\u0430")}</b><time>${new Date(item.created_at).toLocaleString("ru-RU")}</time></header><div>${this.escape(item.body || "")}</div><button class="action-btn danger-btn" data-delete="${this.escape(item.id)}">\u0423\u0434\u0430\u043B\u0438\u0442\u044C</button></article>`).join("") || '<div class="empty-state">\u0417\u0430\u043C\u0435\u0442\u043E\u043A \u043F\u043E\u043A\u0430 \u043D\u0435\u0442.</div>'}</div>`;
    const form = out.querySelector("form");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!this.#isCurrentUser(userId)) return;
      const activeForm = event.currentTarget;
      const data = new FormData(activeForm);
      const body = String(data.get("body") || "").trim();
      if (!body) return;
      const activeUserId = String(this.getUser?.()?.id ?? "");
      if (!activeUserId || activeUserId !== userId) return;
      const submit = activeForm.querySelector('button[type="submit"], button:not([type])');
      if (submit?.disabled) return;
      if (submit) submit.disabled = true;
      try {
        const { error } = await this.db.from("rim_favorite_items").insert({
          user_id: activeUserId,
          item_type: /^https?:\/\//i.test(body) ? "link" : "text",
          title: String(data.get("title") || "").trim() || "\u0417\u0430\u043C\u0435\u0442\u043A\u0430",
          body,
          metadata: {}
        });
        if (error) throw error;
        if (this.tab === "notes" && this.#isCurrentUser(userId)) await this.openTab("notes");
      } catch (error) {
        this.#logError("favorites.save.failed", error);
        this.#alert("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0437\u0430\u043C\u0435\u0442\u043A\u0443.");
      } finally {
        if (submit?.isConnected) submit.disabled = false;
      }
    });
    out.querySelectorAll("[data-delete]").forEach((button) => {
      button.addEventListener("click", () => this.#deleteItem(button, userId, {
        tab: "notes",
        eventName: "favorites.delete.failed",
        confirmMessage: "\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0437\u0430\u043C\u0435\u0442\u043A\u0443?",
        alertOnError: true
      }));
    });
  }
  renderMessages(out, rows, userId = String(this.getUser?.()?.id ?? "")) {
    out.innerHTML = `<div class="rim-favorite-items">${rows.map((item) => `<article class="rim-favorite-item"><header><b>${this.escape(item.title || "\u0421\u043E\u0445\u0440\u0430\u043D\u0451\u043D\u043D\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435")}</b><time>${new Date(item.created_at).toLocaleString("ru-RU")}</time></header><div>${this.escape(item.body || "")}</div><button class="action-btn danger-btn" data-delete="${this.escape(item.id)}">\u0423\u0431\u0440\u0430\u0442\u044C \u0438\u0437 \u0438\u0437\u0431\u0440\u0430\u043D\u043D\u043E\u0433\u043E</button></article>`).join("") || '<div class="empty-state">\u0417\u0434\u0435\u0441\u044C \u043F\u043E\u044F\u0432\u044F\u0442\u0441\u044F \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F, \u043A\u043E\u0442\u043E\u0440\u044B\u0435 \u0432\u044B \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u0435 \u0438\u0437 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A.</div>'}</div>`;
    out.querySelectorAll("[data-delete]").forEach((button) => {
      button.addEventListener("click", () => this.#deleteItem(button, userId, {
        tab: "messages",
        eventName: "favorites.message.delete.failed"
      }));
    });
  }
  async saveMessage(message) {
    const user = this.getUser?.();
    if (!user?.id || !message?.id) return false;
    try {
      const { error } = await this.db.from("rim_favorite_items").insert({
        user_id: user.id,
        item_type: "message",
        title: "\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0438\u0437 \u0420\u0418\u041C\u0430",
        body: message.body || "",
        metadata: {
          message_id: message.id,
          conversation_id: message.conversation_id,
          sender_id: message.sender_id,
          created_at: message.created_at
        }
      });
      if (error) throw error;
      this.#alert("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E \u0432 \u0418\u0437\u0431\u0440\u0430\u043D\u043D\u043E\u0435.");
      return true;
    } catch (error) {
      this.#logError("favorites.message.save.failed", error);
      this.#alert("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435.");
      return false;
    }
  }
  escape(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => htmlEscapes[character] ?? character);
  }
}
export {
  FavoritesWorkspace
};
