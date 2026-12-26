import { Ok, Err } from "../core/result.js";
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function hasIdentifier(value) {
  return (typeof value === "string" || typeof value === "number") && String(value).trim() !== "";
}
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
function isThenable(value) {
  return (typeof value === "object" || typeof value === "function") && value !== null && typeof value.then === "function";
}
class ConversationOpenService {
  constructor({
    getUser,
    getConversations,
    setConversations,
    resolveConversation,
    beginNavigation,
    isNavigationCurrent,
    commitSelection,
    shell,
    loadMessages,
    subscribeMessages,
    markRead,
    cancelReply,
    notify,
    trackOpen,
    renderConversationList,
    documentRef = globalThis.document,
    logger = null
  } = {}) {
    this.getUser = getUser;
    this.getConversations = getConversations || (() => []);
    this.setConversations = setConversations || (() => {
    });
    this.resolveConversation = resolveConversation;
    this.beginNavigation = beginNavigation;
    this.isNavigationCurrent = isNavigationCurrent;
    this.commitSelection = commitSelection;
    this.shell = shell;
    this.loadMessages = loadMessages;
    this.subscribeMessages = subscribeMessages;
    this.markRead = markRead;
    this.cancelReply = cancelReply;
    this.notify = (message) => {
      try {
        notify?.(message);
      } catch {
      }
    };
    this.trackOpen = trackOpen;
    this.renderConversationList = renderConversationList;
    this.document = documentRef;
    this.logger = logger;
  }
  #stale() {
    return Ok({ cancelled: true, stale: true });
  }
  #isCurrent(token, userId) {
    try {
      return (!token || !this.isNavigationCurrent || this.isNavigationCurrent(token)) && String(this.getUser?.()?.id ?? "") === userId;
    } catch {
      return false;
    }
  }
  #warn(event, context) {
    try {
      this.logger?.warn?.(event, context);
    } catch {
    }
  }
  async open(id) {
    let userId = "";
    let token = null;
    const isCurrent = () => Boolean(userId) && this.#isCurrent(token, userId);
    try {
      const user = this.getUser?.();
      const host = this.document?.getElementById?.("chatWindow");
      if (!user || !hasIdentifier(id) || !hasIdentifier(user.id) || !host) {
        this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u0447\u0430\u0442: \u043E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u0438\u043B\u0438 \u0441\u0435\u0441\u0441\u0438\u044F.");
        return Err(new Error("open.preconditions"));
      }
      userId = String(user.id);
      token = this.beginNavigation?.(id) ?? null;
      const listValue = this.getConversations?.() ?? [];
      if (!Array.isArray(listValue)) throw new TypeError("Conversation list adapter must return an array.");
      const list = [...listValue];
      let chat = list.find((row) => isRecord(row) && hasIdentifier(row.id) && String(row.id) === String(id));
      if (!chat && this.resolveConversation) {
        const resolved = await this.resolveConversation(id, user.id);
        if (!isCurrent()) return this.#stale();
        if (resolved !== null && resolved !== void 0) {
          if (!isRecord(resolved) || !hasIdentifier(resolved.id) || String(resolved.id) !== String(id)) {
            throw new Error("Conversation resolver returned a mismatched or invalid conversation.");
          }
          chat = resolved;
          const next = [chat, ...list.filter((row) => String(row.id) !== String(chat.id))];
          this.setConversations(next);
        }
      }
      if (!chat) throw new Error("\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430 \u0438\u043B\u0438 \u0443 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430 \u043D\u0435\u0442 \u0434\u043E\u0441\u0442\u0443\u043F\u0430.");
      if (!isCurrent()) return this.#stale();
      try {
        this.cancelReply?.();
      } catch (error) {
        this.#warn("chat.open.reply_cleanup.failed", { conversationId: id, message: errorMessage(error) });
      }
      if (!isCurrent()) return this.#stale();
      if (token !== null && token !== void 0) {
        if (!this.commitSelection) throw new Error("Navigation token cannot be committed: commitSelection adapter is missing.");
        if (this.commitSelection(token, chat) === false) return this.#stale();
      }
      try {
        if (typeof this.shell?.applyAfterSelection === "function") {
          const result = this.shell.applyAfterSelection(chat, { isCurrent, renderList: false });
          if (isThenable(result)) Promise.resolve(result).catch((error) => this.#warn("chat.open.shell_setup.failed", { conversationId: id, message: errorMessage(error) }));
        } else {
          this.shell?.paintProvisionalHeader?.(chat);
          this.shell?.openMobileShell?.();
          this.shell?.ensureDirectHeaderActions?.();
          this.shell?.ensureGroupSettingsButton?.(chat);
          if (chat.type === "group" && chat.avatar_path) {
            const avatar = this.shell?.applyGroupAvatar?.(chat, { isCurrent });
            if (isThenable(avatar)) Promise.resolve(avatar).catch((error) => this.#warn("chat.open.group_avatar.failed", { conversationId: id, message: errorMessage(error) }));
          }
        }
      } catch (error) {
        this.#warn("chat.open.shell_setup.failed", { conversationId: id, message: errorMessage(error) });
        try {
          this.shell?.paintProvisionalHeader?.(chat);
        } catch {
        }
        try {
          this.shell?.openMobileShell?.();
        } catch {
        }
      }
      try {
        const rendered = this.renderConversationList?.();
        if (isThenable(rendered)) Promise.resolve(rendered).catch((error) => this.#warn("chat.open.list_refresh.failed", { conversationId: id, message: errorMessage(error) }));
      } catch (error) {
        this.#warn("chat.open.list_refresh.failed", { conversationId: id, message: errorMessage(error) });
      }
      if (typeof this.loadMessages !== "function") throw new Error("\u041C\u043E\u0434\u0443\u043B\u044C \u0438\u0441\u0442\u043E\u0440\u0438\u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D.");
      await this.loadMessages(chat);
      if (!isCurrent()) return this.#stale();
      try {
        await this.subscribeMessages?.({ force: true });
      } catch (error) {
        this.#warn("chat.open.realtime_subscribe.failed", { conversationId: id, message: errorMessage(error) });
      }
      if (!isCurrent()) return this.#stale();
      try {
        await this.markRead?.();
      } catch (error) {
        this.#warn("chat.open.mark_read.failed", { conversationId: id, message: errorMessage(error) });
      }
      if (!isCurrent()) return this.#stale();
      try {
        await this.trackOpen?.({ conversation_id: id, type: chat.type });
      } catch {
      }
      if (!isCurrent()) return this.#stale();
      return Ok({ conversation: chat });
    } catch (error) {
      if (userId && !isCurrent()) return this.#stale();
      try {
        this.logger?.error?.("chat.open.modular.failed", error, { conversationId: id });
      } catch {
      }
      this.notify(`\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u0447\u0430\u0442: ${errorMessage(error)}`);
      return Err(error);
    }
  }
}
export {
  ConversationOpenService
};
