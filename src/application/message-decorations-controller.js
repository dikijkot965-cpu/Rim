import { findElementByDataValue } from "./message-list-renderer.js";
class MessageDecorationsController {
  client;
  getUser;
  getMessages;
  document;
  window;
  logger;
  sequence = 0;
  disposed = false;
  reactionRoot = null;
  reactionUserId = null;
  reactionClickHandler;
  constructor({
    client,
    getUser,
    getMessages,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getMessages = getMessages;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.reactionClickHandler = (event) => {
      const target = event.target;
      const button = target?.closest("[data-rim-reaction]");
      if (!button || !this.reactionRoot?.contains(button)) return;
      const messageId = button.dataset.messageId || "";
      const emoji = button.dataset.emoji || "";
      if (messageId && emoji) void this.window?.reactToMessage?.(messageId, emoji);
    };
  }
  invalidate() {
    this.sequence += 1;
  }
  async decorate(root = null) {
    if (this.disposed) return;
    const sequence = ++this.sequence;
    const box = root || this.document?.getElementById("messages") || null;
    if (!box) {
      this.#bindReactionRoot(null);
      return;
    }
    const userId = this.#currentUserId();
    this.#decorateAdvancedActions(box);
    this.#decorateForwardLabels(box);
    await this.#decorateReactions(box, sequence, userId);
    await this.#decorateAttachments(box, sequence, userId);
  }
  #currentUserId() {
    try {
      const id = this.getUser?.()?.id;
      return id === null || id === void 0 ? "" : String(id);
    } catch {
      return "";
    }
  }
  #bindReactionRoot(root) {
    if (this.reactionRoot === root) return;
    this.reactionRoot?.removeEventListener?.("click", this.reactionClickHandler);
    this.reactionRoot = root;
    if (!this.disposed) this.reactionRoot?.addEventListener?.("click", this.reactionClickHandler);
  }
  #syncReactionUser(box, userId) {
    if (this.reactionUserId === userId) return;
    for (const button of box.querySelectorAll(".rim-message-reaction.is-own")) {
      button.classList.remove("is-own");
      button.setAttribute("aria-pressed", "false");
    }
    this.reactionUserId = userId;
  }
  #decorateAdvancedActions(box) {
    if (!this.document) return;
    const nodes = box.querySelectorAll(".message[data-id]");
    for (const el of nodes) {
      const actions = el.querySelector(".message-actions");
      const id = el.dataset.id || "";
      if (!actions || !id) continue;
      if (!actions.querySelector("[data-pin-action]")) {
        const pin = this.document.createElement("button");
        pin.type = "button";
        pin.textContent = "\u{1F4CC}";
        pin.title = "\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0432 \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u043E\u043C";
        pin.dataset.pinAction = "1";
        pin.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.window?.pinMessage?.(id);
        });
        actions.append(pin);
      }
      if (!el.classList.contains("mine") && !actions.querySelector("[data-rim-report]")) {
        const report = this.document.createElement("button");
        report.type = "button";
        report.textContent = "\u2691";
        report.title = "\u041F\u043E\u0436\u0430\u043B\u043E\u0432\u0430\u0442\u044C\u0441\u044F";
        report.dataset.rimReport = "1";
        report.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          const rows = this.getMessages?.() || [];
          const message = rows.find((row) => String(row.id) === String(id));
          const username = message?.sender_username || "";
          this.window?.openReportForm?.({ username });
        });
        actions.append(report);
      }
      if (!actions.querySelector("[data-rim-advanced]")) {
        const button = this.document.createElement("button");
        button.type = "button";
        button.dataset.rimAdvanced = "1";
        button.title = "\u0414\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F";
        button.textContent = "\u22EF";
        button.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.window?.rimOpenMessageActions?.(id);
        });
        actions.append(button);
      }
    }
  }
  #decorateForwardLabels(box) {
    if (!this.document) return;
    const rows = this.getMessages?.() || [];
    for (const message of rows) {
      if (!message.forwarded_from_message_id) continue;
      const el = findElementByDataValue(box, ".message[data-id]", "id", message.id);
      if (!el) continue;
      let label = el.querySelector(".rim-forward-source");
      if (message.forwarded_hide_sender) {
        if (!label) {
          label = this.document.createElement("div");
          label.className = "rim-forward-source";
          el.insertBefore(label, el.firstChild);
        }
        label.textContent = "\u041F\u0435\u0440\u0435\u0441\u043B\u0430\u043D\u043D\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435";
      }
    }
  }
  async #decorateReactions(box, sequence, userId) {
    this.#bindReactionRoot(box);
    this.#syncReactionUser(box, userId);
    const rows = (this.getMessages?.() || []).filter(
      (message) => message?.id && message._rimLocalOnly !== true && message._rimPending !== true
    );
    if (!rows.length || typeof this.client?.from !== "function") return;
    const ids = rows.map((message) => String(message.id));
    try {
      const { data, error } = await this.client.from("message_reactions").select("message_id,user_id,emoji").in("message_id", ids);
      if (sequence !== this.sequence || this.disposed) return;
      const activeUserId = this.#currentUserId();
      if (activeUserId !== userId) {
        this.#syncReactionUser(box, activeUserId);
        return;
      }
      if (error) throw error;
      const grouped = /* @__PURE__ */ new Map();
      for (const reaction of data || []) {
        const messageId = String(reaction.message_id || "");
        const emoji = String(reaction.emoji || "");
        if (!messageId || !emoji) continue;
        if (!grouped.has(messageId)) grouped.set(messageId, /* @__PURE__ */ new Map());
        const bucket = grouped.get(messageId);
        const item = bucket.get(emoji) || { count: 0, own: false };
        item.count += 1;
        if (String(reaction.user_id) === userId) item.own = true;
        bucket.set(emoji, item);
      }
      for (const message of rows) {
        if (sequence !== this.sequence || this.disposed || this.#currentUserId() !== userId) return;
        const el = findElementByDataValue(box, ".message[data-id]", "id", message.id);
        if (!el) continue;
        let host = el.querySelector(".rim-message-reactions");
        const items = grouped.get(String(message.id));
        if (!items?.size) {
          host?.remove();
          continue;
        }
        if (!host) {
          host = this.document?.createElement("div") || null;
          if (!host) continue;
          host.className = "rim-message-reactions";
          host.setAttribute("aria-label", "\u0420\u0435\u0430\u043A\u0446\u0438\u0438 \u043D\u0430 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435");
          el.append(host);
        }
        host.innerHTML = [...items.entries()].map(
          ([emoji, item]) => '<button type="button" class="rim-message-reaction' + (item.own ? " is-own" : "") + '" data-rim-reaction="1" data-message-id="' + escapeAttr(message.id) + '" data-emoji="' + escapeAttr(emoji) + '" aria-label="' + escapeAttr(emoji) + ": " + item.count + '" aria-pressed="' + (item.own ? "true" : "false") + '"><span>' + escapeHtml(emoji) + "</span><b>" + item.count + "</b></button>"
        ).join("");
      }
    } catch (error) {
      this.logger?.warn?.("messages.reactions.load.failed", { message: errorMessage(error) });
    }
  }
  async #decorateAttachments(box, sequence, userId) {
    const storage = this.client?.storage;
    if (!storage || !this.document || typeof storage.from !== "function") return;
    const rows = (this.getMessages?.() || []).filter((message) => message?.attachment_path);
    if (!rows.length) return;
    for (const message of rows) {
      if (sequence !== this.sequence || this.disposed || this.#currentUserId() !== userId) return;
      const id = String(message.id);
      const el = findElementByDataValue(box, ".message[data-id]", "id", message.id);
      if (!el || el.querySelector(".rim-file-chip")) continue;
      try {
        const { data, error } = await storage.from("chat-files").createSignedUrl(message.attachment_path, 3600);
        if (sequence !== this.sequence || this.disposed || this.#currentUserId() !== userId) return;
        if (error) throw error;
        if (!data?.signedUrl) continue;
        const currentMessage = (this.getMessages?.() || []).find(
          (row) => String(row.id) === id && row.attachment_path === message.attachment_path
        );
        const currentElement = findElementByDataValue(box, ".message[data-id]", "id", id);
        if (!currentMessage || !currentElement || currentElement.isConnected === false || currentElement.querySelector(".rim-file-chip")) continue;
        const chip = this.document.createElement("div");
        chip.className = "rim-file-chip";
        const url = escapeAttr(data.signedUrl);
        if (message.attachment_kind === "video") {
          chip.innerHTML = '<video class="rim-chat-media" controls preload="metadata" src="' + url + '"></video>';
        } else if (message.attachment_kind === "audio") {
          chip.innerHTML = '<audio controls preload="none" src="' + url + '"></audio>';
        } else {
          const name = escapeHtml(message.attachment_name || "\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0444\u0430\u0439\u043B");
          chip.innerHTML = '<a href="' + url + '" target="_blank" rel="noopener">\u{1F4CE} ' + name + "</a>";
        }
        const meta = currentElement.querySelector(".message-meta");
        if (meta) currentElement.insertBefore(chip, meta);
        else currentElement.append(chip);
      } catch (error) {
        this.logger?.warn?.("messages.decoration.attachment.failed", {
          message: errorMessage(error),
          id
        });
      }
    }
  }
  dispose() {
    this.disposed = true;
    this.invalidate();
    this.#bindReactionRoot(null);
  }
}
function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    return String(error.message || error);
  }
  return String(error);
}
function escapeAttr(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escapeHtml(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
export {
  MessageDecorationsController
};
