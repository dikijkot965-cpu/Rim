function safeImageUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value);
    if (url.protocol === "https:") return url.href;
    if (url.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(url.hostname)) return url.href;
  } catch {
  }
  return null;
}
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
function peerIdentifier(conversation) {
  const peer = conversation.other_profile || conversation.peer_profile || conversation.other_user || null;
  const value = peer?.id ?? conversation.peer_user_id ?? conversation.other_user_id;
  return value == null ? "" : String(value);
}
class ConversationShellController {
  constructor({ client, documentRef = globalThis.document, windowRef = globalThis.window, logger = null } = {}) {
    this.client = client;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.avatarSequence = 0;
    this.disposed = false;
    this.activeConversation = null;
    this.longPressTimer = null;
    this.longPressTriggered = false;
    this.headerPointerOrigin = null;
    this.header = this.document?.querySelector?.("#chatWindow .chat-head") || null;
    this.headerPointerDownHandler = (event) => {
      const pointer = event;
      if (this.disposed || pointer.isPrimary === false || pointer.button != null && pointer.button !== 0) return;
      const target = event.target;
      if (target?.closest?.('button,a,input,textarea,select,[role="button"]')) return;
      const conversation = this.activeConversation;
      if (!conversation || conversation.id === null || conversation.id === void 0) return;
      this.longPressTriggered = false;
      this.clearLongPress();
      this.headerPointerOrigin = { x: Number(pointer.clientX) || 0, y: Number(pointer.clientY) || 0 };
      const conversationId = String(conversation.id);
      this.longPressTimer = setTimeout(() => {
        this.longPressTimer = null;
        if (this.disposed || String(this.activeConversation?.id ?? "") !== conversationId) return;
        this.longPressTriggered = true;
        this.window?.rimSearchInConversation?.();
      }, 520);
    };
    this.headerPointerMoveHandler = (event) => {
      const pointer = event;
      if (!this.headerPointerOrigin || this.longPressTimer == null) return;
      const dx = (Number(pointer.clientX) || 0) - this.headerPointerOrigin.x;
      const dy = (Number(pointer.clientY) || 0) - this.headerPointerOrigin.y;
      if (dx * dx + dy * dy > 100) {
        this.clearLongPress();
        this.headerPointerOrigin = null;
      }
    };
    this.headerPointerEndHandler = () => {
      this.clearLongPress();
      this.headerPointerOrigin = null;
    };
    this.headerPointerCancelHandler = () => {
      this.clearLongPress();
      this.headerPointerOrigin = null;
    };
    this.headerClickHandler = (event) => {
      if (this.longPressTriggered) {
        this.longPressTriggered = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const conversation = this.activeConversation;
      if (conversation?.type !== "direct") return;
      const target = event.target;
      if (target?.closest?.("button,a,input,textarea,select,[data-rim-header-action]")) return;
      const userId = peerIdentifier(conversation);
      if (userId) this.window?.openUserProfile?.(userId);
    };
    this.headerKeydownHandler = (event) => {
      const keyboard = event;
      if (!["Enter", " "].includes(keyboard.key)) return;
      const target = event.target;
      const targetElement = target?.closest?.("#chatHeadAvatar, #chatHeadName") || (["chatHeadAvatar", "chatHeadName"].includes(target?.id || "") ? target : null);
      if (!targetElement || this.activeConversation?.type !== "direct") return;
      keyboard.preventDefault();
      this.headerClickHandler(event);
    };
    this.headerContextMenuHandler = (event) => {
      if (this.longPressTriggered) event.preventDefault();
    };
    this.header?.addEventListener?.("pointerdown", this.headerPointerDownHandler);
    this.header?.addEventListener?.("pointerup", this.headerPointerEndHandler);
    this.header?.addEventListener?.("pointermove", this.headerPointerMoveHandler);
    this.header?.addEventListener?.("pointerleave", this.headerPointerEndHandler);
    this.header?.addEventListener?.("pointercancel", this.headerPointerCancelHandler);
    this.header?.addEventListener?.("click", this.headerClickHandler);
    this.header?.addEventListener?.("keydown", this.headerKeydownHandler);
    this.header?.addEventListener?.("contextmenu", this.headerContextMenuHandler);
  }
  clearLongPress() {
    if (this.longPressTimer !== null) clearTimeout(this.longPressTimer);
    this.longPressTimer = null;
  }
  getEl(id) {
    return this.document?.getElementById?.(id) || null;
  }
  paintProvisionalHeader(conversation) {
    if (this.disposed || !conversation) return;
    this.clearLongPress();
    this.headerPointerOrigin = null;
    this.longPressTriggered = false;
    this.activeConversation = conversation;
    const title = this.getEl("chatHeadName");
    const status = this.getEl("chatHeadStatus");
    const avatar = this.getEl("chatHeadAvatar");
    const isGroup = conversation.type === "group";
    if (title) {
      title.onclick = null;
      if (title.style) title.style.cursor = conversation.type === "direct" ? "pointer" : "";
      title.setAttribute?.("role", conversation.type === "direct" ? "button" : "heading");
      title.setAttribute?.("tabindex", conversation.type === "direct" ? "0" : "-1");
      const peer = conversation.other_profile || conversation.peer_profile || conversation.other_user || null;
      const cachedName = peer?.display_name?.trim() || peer?.username?.trim() || "";
      const fallbackTitle = String(conversation.title || "").trim();
      const genericTitle = ["\u041B\u0438\u0447\u043D\u0430\u044F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430", "\u041B\u0438\u0447\u043D\u044B\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F", "\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430"].includes(fallbackTitle);
      title.textContent = isGroup ? fallbackTitle || "\u0413\u0440\u0443\u043F\u043F\u043E\u0432\u0430\u044F \u0431\u0435\u0441\u0435\u0434\u0430" : cachedName || (!genericTitle ? fallbackTitle : "") || "\xA0";
      title.setAttribute?.("aria-label", isGroup ? fallbackTitle || "\u0413\u0440\u0443\u043F\u043F\u043E\u0432\u0430\u044F \u0431\u0435\u0441\u0435\u0434\u0430" : cachedName || fallbackTitle || "\u041B\u0438\u0447\u043D\u044B\u0439 \u0447\u0430\u0442");
    }
    if (status) {
      status.textContent = isGroup ? "\u0413\u0440\u0443\u043F\u043F\u043E\u0432\u0430\u044F \u0431\u0435\u0441\u0435\u0434\u0430" : "";
      status.hidden = !isGroup;
      status.setAttribute?.("aria-hidden", isGroup ? "false" : "true");
    }
    this.avatarSequence += 1;
    if (avatar) {
      if (avatar.style) avatar.style.cursor = conversation.type === "direct" ? "pointer" : "";
      avatar.setAttribute?.("role", conversation.type === "direct" ? "button" : "img");
      avatar.setAttribute?.("tabindex", conversation.type === "direct" ? "0" : "-1");
      avatar.setAttribute?.("aria-label", conversation.type === "direct" ? "\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u043F\u0440\u043E\u0444\u0438\u043B\u044C \u0441\u043E\u0431\u0435\u0441\u0435\u0434\u043D\u0438\u043A\u0430" : "\u0410\u0432\u0430\u0442\u0430\u0440 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438");
      const avatarScope = String(conversation.type || "chat") + ":" + String(conversation.id ?? "");
      const sameConversationAvatar = avatar.dataset?.rimAvatarScope === avatarScope;
      if (!sameConversationAvatar) {
        avatar.replaceChildren?.();
        avatar.textContent = isGroup ? "\u2667" : "\u2659";
        if (avatar.dataset) {
          avatar.dataset.rimAvatarScope = avatarScope;
          avatar.dataset.rimAvatarPeerId = String(
            conversation.other_profile?.id || conversation.peer_profile?.id || conversation.other_user?.id || conversation.id || ""
          );
          delete avatar.dataset.rimAvatarSignature;
          delete avatar.dataset.rimAvatarReady;
          delete avatar.dataset.rimAvatarAppliedSignature;
          delete avatar.dataset.rimAvatarPendingSignature;
          delete avatar.dataset.rimAvatarPendingSequence;
        }
      }
    }
  }
  ensureDirectHeaderActions() {
    if (this.activeConversation?.type !== "direct") return;
    const rail = this.getEl("rimChatHeadActionsRight");
    const legacyRail = this.getEl("rimChatHeadActionsLeft");
    if (!rail) return;
    const chatHead = rail.closest?.(".chat-head") || this.header;
    for (const button of chatHead?.querySelectorAll?.("button") || []) {
      const descriptor = [button.id, button.className, button.title, button.getAttribute?.("aria-label"), button.dataset?.action, button.dataset?.rimHeaderAction, button.textContent].join(" ");
      if (/(?:pinned|pushpin|(?:^|[\s_-])pin(?:$|[\s_-])|закреп|📌)/i.test(descriptor)) button.remove?.();
    }
    const more = this.getEl("rimChatMoreBtn");
    const search = this.getEl("rimChatSearchButton") || legacyRail?.querySelector?.('button[onclick="rimSearchInConversation()"]') || rail.querySelector?.('button[onclick="rimSearchInConversation()"]');
    if (more) more.hidden = false;
    if (search && more && search.parentNode !== rail) rail.insertBefore(search, more);
    if (search && more && search.nextSibling !== more) rail.insertBefore(search, more);
    legacyRail?.querySelector?.('button[onclick="openChatInfo()"], button[aria-label="\u0418\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0438\u044F \u043E \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435"], button[title="\u0418\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0438\u044F \u043E \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435"]')?.remove();
    legacyRail?.querySelectorAll?.("[data-rim-pinned-shortcut], .rim-pinned-shortcut, #pinnedShortcut")?.forEach((node) => node.remove?.());
    legacyRail?.remove?.();
    const call = this.getEl("rimChatCallPlaceholder");
    if (call) {
      call.disabled = true;
      call.setAttribute?.("aria-disabled", "true");
      call.title = "\u0417\u0432\u043E\u043D\u043A\u0438 \u0441\u043A\u043E\u0440\u043E \u043F\u043E\u044F\u0432\u044F\u0442\u0441\u044F";
      call.setAttribute?.("aria-label", "\u0417\u0432\u043E\u043D\u043A\u0438 \u043F\u043E\u043A\u0430 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B");
    }
  }
  openMobileShell() {
    if (this.disposed) return;
    this.getEl("app")?.classList?.add("rim-chat-focus");
    this.getEl("chatWindow")?.classList?.add("open", "mobile-active");
    this.getEl("sidebar")?.classList?.add("mobile-hidden");
  }
  closeMobileShell() {
    if (this.disposed) return;
    this.avatarSequence += 1;
    this.clearLongPress();
    this.headerPointerOrigin = null;
    this.longPressTriggered = false;
    this.activeConversation = null;
    this.getEl("app")?.classList?.remove("rim-chat-focus");
    this.getEl("chatWindow")?.classList?.remove("open", "mobile-active");
    this.getEl("sidebar")?.classList?.remove("mobile-hidden");
  }
  ensureGroupSettingsButton(conversation) {
    if (this.disposed) return;
    this.getEl("rimGroupSettingsButton")?.remove?.();
    if (!conversation || conversation.type !== "group") return;
    const documentRef = this.document;
    const head = documentRef?.getElementById?.("rimChatHeadActionsLeft") || documentRef?.querySelector?.("#chatWindow .chat-head");
    if (!head || !documentRef || typeof documentRef.createElement !== "function") return;
    const button = documentRef.createElement("button");
    button.id = "rimGroupSettingsButton";
    button.type = "button";
    button.className = "icon-btn";
    button.title = "\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0433\u0440\u0443\u043F\u043F\u044B";
    button.textContent = "\u2699";
    const conversationId = conversation.id;
    button.addEventListener?.("click", (event) => {
      event.preventDefault();
      this.window?.rimOpenGroupSettings?.(conversationId);
    });
    head.append?.(button);
  }
  async applyGroupAvatar(conversation, { isCurrent = () => true } = {}) {
    const sequence = ++this.avatarSequence;
    const avatar = this.getEl("chatHeadAvatar");
    if (this.disposed || !conversation || conversation.type !== "group" || !conversation.avatar_path || !avatar || !this.client?.storage) return null;
    try {
      const { data, error } = await this.client.storage.from("avatars").createSignedUrl(conversation.avatar_path, 1800);
      if (error) throw error;
      if (sequence !== this.avatarSequence || !isCurrent()) return null;
      const signedUrl = safeImageUrl(data?.signedUrl);
      if (!signedUrl) {
        this.logger?.warn?.("chat.shell.group_avatar.invalid_url", { conversationId: conversation.id });
        return null;
      }
      const image = this.document?.createElement?.("img");
      if (!image) return null;
      image.src = signedUrl;
      image.alt = "\u0410\u0432\u0430\u0442\u0430\u0440 \u0433\u0440\u0443\u043F\u043F\u044B";
      image.style.width = "100%";
      image.style.height = "100%";
      image.style.objectFit = "cover";
      image.style.borderRadius = "inherit";
      avatar.replaceChildren?.(image);
      return signedUrl;
    } catch (error) {
      this.logger?.warn?.("chat.shell.group_avatar.failed", { message: errorMessage(error) });
      return null;
    }
  }
  applyAfterSelection(conversation, { isCurrent = () => true, renderList = true } = {}) {
    if (this.disposed || !conversation) return null;
    this.paintProvisionalHeader(conversation);
    this.ensureDirectHeaderActions();
    this.openMobileShell();
    this.ensureGroupSettingsButton(conversation);
    const avatarTask = this.applyGroupAvatar(conversation, { isCurrent });
    if (renderList) {
      try {
        const rendered = this.window?.renderConversationList?.();
        if (rendered && typeof rendered.then === "function") {
          Promise.resolve(rendered).catch((error) => this.logger?.warn?.("chat.shell.list.refresh.failed", { message: errorMessage(error) }));
        }
      } catch (error) {
        this.logger?.warn?.("chat.shell.list.refresh.failed", { message: errorMessage(error) });
      }
    }
    return avatarTask;
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.avatarSequence += 1;
    this.clearLongPress();
    this.headerPointerOrigin = null;
    this.activeConversation = null;
    this.header?.removeEventListener?.("pointerdown", this.headerPointerDownHandler);
    this.header?.removeEventListener?.("pointerup", this.headerPointerEndHandler);
    this.header?.removeEventListener?.("pointermove", this.headerPointerMoveHandler);
    this.header?.removeEventListener?.("pointerleave", this.headerPointerEndHandler);
    this.header?.removeEventListener?.("pointercancel", this.headerPointerCancelHandler);
    this.header?.removeEventListener?.("click", this.headerClickHandler);
    this.header?.removeEventListener?.("keydown", this.headerKeydownHandler);
    this.header?.removeEventListener?.("contextmenu", this.headerContextMenuHandler);
    this.getEl("rimGroupSettingsButton")?.remove?.();
  }
}
export {
  ConversationShellController
};
