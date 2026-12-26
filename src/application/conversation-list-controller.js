import { displayConversationTitle, conversationSubtitle } from "../domain/conversation.js";
import { escapeHtml } from "../core/html.js";
function conversationListErrorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && error.message) return String(error.message);
  return String(error);
}
class ConversationListController {
  repository;
  getConversations;
  setConversations;
  getUser;
  getPreferences;
  getActiveConversation;
  avatarUrlFor;
  logger;
  document;
  window;
  notify;
  renderToken;
  loadSequence;
  pendingFirstPaintToken;
  pendingFirstPaintUserId;
  onPeersResolved;
  hydrateActivity;
  constructor({
    repository,
    getConversations,
    setConversations = null,
    getUser,
    getPreferences = () => ({}),
    getActiveConversation = null,
    avatarUrlFor,
    logger,
    documentRef = document,
    windowRef = globalThis.window,
    notify = null
  }) {
    this.repository = repository;
    this.getConversations = getConversations;
    this.setConversations = setConversations;
    this.getUser = getUser;
    this.getPreferences = getPreferences;
    this.getActiveConversation = getActiveConversation;
    this.avatarUrlFor = avatarUrlFor;
    this.logger = logger;
    this.document = documentRef;
    this.window = windowRef;
    this.notify = notify || ((message) => {
      const fn = this.window?.toast || this.window?.notify;
      if (typeof fn === "function") fn(String(message));
      else console.info(String(message));
    });
    this.renderToken = 0;
    this.loadSequence = 0;
    this.pendingFirstPaintToken = null;
    this.pendingFirstPaintUserId = null;
    this.onPeersResolved = null;
  }
  async resolveDirectPeers(conversations, userId, token) {
    const direct = (conversations || []).filter((chat) => chat?.type === "direct");
    if (!direct.length || !this.repository?.getDirectPeers) return;
    const result = await this.repository.getDirectPeers(direct.map((chat) => chat.id), userId, { includePresence: false });
    if (token !== this.renderToken || String(this.getUser?.()?.id ?? "") !== String(userId)) return;
    if (!result.ok) {
      this.logger?.warn?.("chat.list.peers.failed", { message: result.error?.message });
      return;
    }
    for (const chat of direct) {
      const peer = result.value[String(chat.id)];
      if (peer) {
        chat.other_profile = peer;
        if (chat.peer_profile) chat.peer_profile = peer;
      }
    }
  }
  /**
   * Loads membership-scoped conversations into the legacy list state and
   * triggers the existing renderer + avatar enrichment.
   */
  async load() {
    const list = this.document?.getElementById?.("chatList");
    const user = this.getUser?.();
    const sequence = ++this.loadSequence;
    const userId = user?.id == null ? null : String(user.id);
    if (this.pendingFirstPaintUserId !== null && this.pendingFirstPaintUserId !== userId) {
      this.pendingFirstPaintToken = null;
      this.pendingFirstPaintUserId = null;
    }
    const hasVisibleConversations = Boolean(list?.querySelector?.("[data-conversation-id]"));
    if (list && !hasVisibleConversations) {
      let loading = list.querySelector?.(".loading");
      if (!loading && typeof this.document?.createElement === "function") {
        loading = this.document.createElement("div");
        loading.className = "loading";
        loading.textContent = "\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430...";
        list.appendChild?.(loading);
      } else if (!loading) {
        list.innerHTML = '<div class="loading">\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430...</div>';
      }
    }
    if (!user?.id || !userId) {
      this.pendingFirstPaintToken = null;
      this.pendingFirstPaintUserId = null;
      if (list) list.innerHTML = '<div class="notice">\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F.</div>';
      return [];
    }
    if (typeof this.setConversations !== "function") {
      throw new Error("Conversation list load requires setConversations.");
    }
    let firstPaintToken = null;
    try {
      const result = await this.repository.listForUser(userId);
      if (sequence !== this.loadSequence || String(this.getUser?.()?.id ?? "") !== userId) return this.getConversations?.() || [];
      if (!result.ok) throw result.error;
      const previousById = new Map((this.getConversations?.() || []).map((chat) => [String(chat.id), chat]));
      for (const chat of result.value || []) {
        if (chat?.type !== "direct" || chat.other_profile || chat.peer_profile) continue;
        const previous = previousById.get(String(chat.id));
        const peer = previous?.other_profile || previous?.peer_profile;
        if (peer) {
          chat.other_profile = peer;
          if (previous?.peer_profile) chat.peer_profile = peer;
        }
      }
      const renderToken = ++this.renderToken;
      firstPaintToken = renderToken;
      this.pendingFirstPaintToken = renderToken;
      this.pendingFirstPaintUserId = userId;
      this.setConversations(result.value);
      const peerHydration = (async () => {
        try {
          await this.resolveDirectPeers(result.value, userId, renderToken);
        } catch (error) {
          this.logger?.warn?.("chat.list.peers.failed", { message: conversationListErrorMessage(error) });
        }
      })();
      const activityHydration = (async () => {
        if (typeof this.hydrateActivity !== "function") return;
        try {
          await this.hydrateActivity(null, { render: false });
        } catch (error) {
          this.logger?.warn?.("chat.list.activity_hydration.failed", { message: conversationListErrorMessage(error) });
        }
      })();
      await Promise.all([peerHydration, activityHydration]);
      if (sequence !== this.loadSequence || renderToken !== this.renderToken || String(this.getUser?.()?.id ?? "") !== userId) {
        if (this.pendingFirstPaintToken === renderToken) {
          this.pendingFirstPaintToken = null;
          this.pendingFirstPaintUserId = null;
        }
        return this.getConversations?.() || [];
      }
      if (this.pendingFirstPaintToken === renderToken) {
        this.pendingFirstPaintToken = null;
        this.pendingFirstPaintUserId = null;
      }
      this.paintList();
      this.ensureFavoritesRow();
      await this.refresh({ resolvePeers: false });
      if (sequence !== this.loadSequence || String(this.getUser?.()?.id ?? "") !== userId) return this.getConversations?.() || [];
      return result.value;
    } catch (error) {
      if (firstPaintToken !== null && this.pendingFirstPaintToken === firstPaintToken) {
        this.pendingFirstPaintToken = null;
        this.pendingFirstPaintUserId = null;
      }
      if (sequence !== this.loadSequence || String(this.getUser?.()?.id ?? "") !== userId) return this.getConversations?.() || [];
      this.logger?.warn?.("conversations.list.load.failed", { message: conversationListErrorMessage(error) });
      const message = conversationListErrorMessage(error);
      if (list && !list.querySelector?.("[data-conversation-id]")) {
        list.innerHTML = `<div class="notice">\u041E\u0448\u0438\u0431\u043A\u0430 \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A: ${escapeHtml(message)}</div>`;
      } else if (list) {
        this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u0441\u043F\u0438\u0441\u043E\u043A \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A. \u041F\u043E\u043A\u0430\u0437\u0430\u043D\u044B \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435.");
      }
      throw error;
    }
  }
  invalidate() {
    this.loadSequence += 1;
    this.renderToken += 1;
    this.pendingFirstPaintToken = null;
    this.pendingFirstPaintUserId = null;
  }
  conversationIdFromNode(node) {
    const id = node?.dataset?.conversationId;
    return id == null || id === "" ? null : String(id);
  }
  async paintAvatar(node, peer, title, token) {
    if (!node) return;
    const peerId = peer?.id == null ? "" : String(peer.id);
    const signature = `${peerId}:${peer?.avatar_path || ""}:${peer?.avatar_url || ""}`;
    if (node.dataset.rimAvatarSignature === signature && node.dataset.rimAvatarReady === "1") return;
    if (node.dataset.rimAvatarPendingSignature === signature && node.dataset.rimAvatarPendingToken === String(token)) return;
    node.dataset.rimAvatarSignature = signature;
    node.dataset.rimAvatarPendingSignature = signature;
    node.dataset.rimAvatarPendingToken = String(token);
    node.dataset.rimAvatarReady = "0";
    const displayedPeerId = String(node.dataset.rimPeerId || "");
    if (displayedPeerId !== peerId) {
      node.replaceChildren?.();
      node.textContent = (title || "\u041F").trim().slice(0, 1).toUpperCase();
    }
    let src = null;
    try {
      src = await this.avatarUrlFor(peer);
    } catch (error) {
      this.logger?.warn?.("chat.avatar.resolve.failed", { message: conversationListErrorMessage(error) });
    }
    if (token !== this.renderToken || !node.isConnected || node.dataset.rimAvatarSignature !== signature) {
      if (node.dataset.rimAvatarPendingSignature === signature && node.dataset.rimAvatarPendingToken === String(token)) {
        delete node.dataset.rimAvatarPendingSignature;
        delete node.dataset.rimAvatarPendingToken;
      }
      return;
    }
    if (!src) {
      if (!node.querySelector?.("img")) node.textContent = (title || "\u041F").trim().slice(0, 1).toUpperCase();
      delete node.dataset.rimAvatarPendingSignature;
      delete node.dataset.rimAvatarPendingToken;
      node.dataset.rimPeerId = peerId;
      node.dataset.rimAvatarReady = "1";
      return;
    }
    const image = this.document.createElement("img");
    image.alt = "";
    image.loading = "eager";
    image.fetchPriority = "high";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    image.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:inherit";
    const current = () => token === this.renderToken && node.isConnected && node.dataset.rimAvatarSignature === signature && node.dataset.rimAvatarPendingSignature === signature && node.dataset.rimAvatarPendingToken === String(token);
    const handleLoad = () => {
      if (!current()) return;
      node.replaceChildren(image);
      node.dataset.rimPeerId = peerId;
      node.dataset.rimAvatarReady = "1";
      delete node.dataset.rimAvatarPendingSignature;
      delete node.dataset.rimAvatarPendingToken;
    };
    image.onload = handleLoad;
    image.onerror = () => {
      if (!current()) return;
      if (!node.querySelector?.("img")) node.textContent = (title || "\u041F").trim().slice(0, 1).toUpperCase();
      node.dataset.rimPeerId = peerId;
      node.dataset.rimAvatarReady = "1";
      delete node.dataset.rimAvatarPendingSignature;
      delete node.dataset.rimAvatarPendingToken;
    };
    image.src = src;
    if (image.complete && Number(image.naturalWidth) > 0) handleLoad();
  }
  async refresh({ resolvePeers = true } = {}) {
    if (this.pendingFirstPaintToken !== null) return this.getConversations?.() || [];
    const token = ++this.renderToken;
    const conversations = this.getConversations?.() || [];
    const user = this.getUser?.();
    if (!user?.id || !conversations.length) return;
    const userId = String(user.id);
    if (resolvePeers) {
      try {
        await this.resolveDirectPeers(conversations, userId, token);
      } catch (error) {
        this.logger?.warn?.("chat.list.peers.failed", { message: conversationListErrorMessage(error) });
      }
    }
    if (token !== this.renderToken || String(this.getUser?.()?.id ?? "") !== userId) return;
    const list = this.document.getElementById("chatList");
    if (!list) return;
    const nodes = [...list.querySelectorAll(".chat-item")];
    const conversationsById = new Map(conversations.map((chat) => [String(chat.id), chat]));
    const jobs = [];
    for (const node of nodes) {
      const id = this.conversationIdFromNode(node);
      if (!id) continue;
      const chat = conversationsById.get(String(id));
      if (!chat) continue;
      const peer = chat.type === "direct" ? chat.other_profile || chat.peer_profile || null : null;
      const title = chat.type === "direct" ? peer?.display_name?.trim() || peer?.username?.trim() || chat.title?.trim() || "\u041B\u0438\u0447\u043D\u044B\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F" : chat.title?.trim() || "\u0413\u0440\u0443\u043F\u043F\u043E\u0432\u0430\u044F \u0431\u0435\u0441\u0435\u0434\u0430";
      const name = node.querySelector(".chat-item-name");
      if (name && name.textContent !== title) name.textContent = title;
      const preview = node.querySelector(".chat-item-preview");
      if (preview) {
        const value = this.previewText(chat, preview.textContent);
        if (preview.textContent !== value) preview.textContent = value;
        this.applyPreviewBlur(preview);
        const ticks = this.lastMessageTicks(chat);
        if (preview.dataset) {
          preview.dataset.rimTicks = ticks;
          preview.dataset.rimTicksState = ticks === "\u2713\u2713" ? "read" : ticks === "\u2713" ? "sent" : "";
        }
      }
      const time = this.formatLastMessageTime(chat);
      if (name?.dataset) name.dataset.rimTime = time;
      if (name?.setAttribute) name.setAttribute("title", time ? "\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435: " + time : title);
      const isSecret = chat.is_secret === true || chat.e2e_mode === "required";
      node.classList?.toggle("rim-secret-chat", isSecret);
      if (node.dataset) node.dataset.rimE2E = isSecret ? "required" : "off";
      const securityMark = node.querySelector(".rim-secret-chat-indicator");
      if (securityMark) securityMark.hidden = !isSecret;
      const unread = Math.max(0, Number(chat._rimUnreadCount) || 0);
      let badge = name?.querySelector(".feature-count");
      if (unread > 0 && name) {
        if (!badge) {
          badge = this.document.createElement("span");
          badge.className = "feature-count";
          name.append(badge);
        }
        badge.textContent = unread > 99 ? "99+" : String(unread);
        badge.setAttribute?.("aria-label", `${unread} \u043D\u0435\u043F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u043D\u044B\u0445 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439`);
      } else badge?.remove?.();
      const avatar = node.querySelector(".avatar");
      const avatarSource = chat.type === "direct" ? peer : chat;
      if (avatar) jobs.push(this.paintAvatar(avatar, avatarSource, title, token));
    }
    await Promise.all(jobs);
    if (token !== this.renderToken || String(this.getUser?.()?.id ?? "") !== userId) return;
    try {
      this.onPeersResolved?.();
    } catch {
    }
  }
  conversationTitle(chat) {
    if (!chat) return "\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430";
    const peer = chat.other_profile || chat.peer_profile || null;
    if (chat.type === "direct") {
      const hasPeerIdentity = Boolean(peer?.display_name?.trim() || peer?.username?.trim());
      const explicitTitle = String(chat.title || "").trim();
      const genericTitles = /* @__PURE__ */ new Set(["\u041B\u0438\u0447\u043D\u044B\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F", "\u041B\u0438\u0447\u043D\u0430\u044F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430", "\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430"]);
      if (!hasPeerIdentity && (!explicitTitle || genericTitles.has(explicitTitle))) {
        return "\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u0441\u043E\u0431\u0435\u0441\u0435\u0434\u043D\u0438\u043A\u0430\u2026";
      }
    }
    return displayConversationTitle(chat, peer);
  }
  /**
   * Paints the conversation list with keyed DOM reconciliation.
   * Existing rows are moved/updated in place instead of recreating the whole
   * sidebar on every preview, unread-count or active-conversation update.
   */
  paintList() {
    if (this.pendingFirstPaintToken !== null) return;
    const list = this.document?.getElementById?.("chatList");
    if (!list) return;
    const rows = this.getConversations?.() || [];
    const activeId = this.getActiveConversation?.()?.id;
    const canReconcile = typeof this.document?.createElement === "function" && typeof list.appendChild === "function" && typeof list.insertBefore === "function" && typeof list.removeChild === "function" && Array.isArray(list.children) === false;
    if (!canReconcile) {
      this.paintListLegacy(list, rows, activeId);
      this.ensureFavoritesRow();
      return;
    }
    this.bindListEvents(list);
    this.ensureFavoritesRow();
    list.querySelector?.(".loading")?.remove?.();
    list.querySelector?.(".notice")?.remove?.();
    const existing = /* @__PURE__ */ new Map();
    for (const node of Array.from(list.children || [])) {
      const id = node?.dataset?.conversationId;
      if (id != null) existing.set(String(id), node);
    }
    if (!rows.length) {
      for (const node of existing.values()) node.remove?.();
      let empty = list.querySelector?.(".empty-state");
      if (!empty) {
        empty = this.document.createElement("div");
        empty.className = "empty-state";
        empty.textContent = "\u041F\u043E\u043A\u0430 \u043D\u0435\u0442 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A. \u0421\u043E\u0437\u0434\u0430\u0439 \u043D\u043E\u0432\u044B\u0439 \u0447\u0430\u0442 \u043A\u043D\u043E\u043F\u043A\u043E\u0439 \uFF0B";
        list.appendChild(empty);
      }
      return;
    }
    list.querySelector?.(".empty-state")?.remove?.();
    let cursor = Array.from(list.children || []).find((node) => node?.dataset?.rimFavorites === "1") || null;
    for (const chat of rows) {
      const id = String(chat.id);
      if (!id || id === "undefined") continue;
      let node = existing.get(id);
      if (!node) node = this.createConversationRow(chat);
      this.updateConversationRow(node, chat, activeId);
      const next = cursor ? cursor.nextSibling : list.firstChild;
      if (node !== next) list.insertBefore(node, next || null);
      cursor = node;
      existing.delete(id);
    }
    for (const stale of existing.values()) stale.remove?.();
  }
  paintListLegacy(list, rows, activeId) {
    if (!rows.length) {
      list.innerHTML = '<div class="empty-state">\u041F\u043E\u043A\u0430 \u043D\u0435\u0442 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A.<br>\u0421\u043E\u0437\u0434\u0430\u0439 \u043D\u043E\u0432\u044B\u0439 \u0447\u0430\u0442 \u043A\u043D\u043E\u043F\u043A\u043E\u0439 \uFF0B</div>';
      return;
    }
    list.innerHTML = rows.map((chat) => {
      const active = String(chat.id) === String(activeId) ? "active" : "";
      const title = escapeHtml(this.conversationTitle(chat));
      const preview = escapeHtml(this.previewText(chat, ""));
      const time = escapeHtml(this.formatLastMessageTime(chat));
      const ticks = escapeHtml(this.lastMessageTicks(chat));
      const tickState = ticks === "\u2713\u2713" ? "read" : ticks === "\u2713" ? "sent" : "";
      const id = escapeHtml(chat.id);
      const glyph = chat.type === "group" ? "\u2667" : chat.type === "channel" ? "\u25C9" : "\u269C";
      const entityKind = chat._rimEntityKind === "channel" ? "channel" : "conversation";
      const isSecret = chat.is_secret === true || chat.e2e_mode === "required";
      return `<div class="chat-item ${active}${isSecret ? " rim-secret-chat" : ""}" data-conversation-id="${id}" data-rim-entity-kind="${entityKind}" data-rim-e2e="${isSecret ? "required" : "off"}" role="button" tabindex="0" aria-label="${isSecret ? "\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442 \u0441 E2E: " : ""}${title}">
        <div class="avatar">${glyph}</div>
        <div class="chat-item-info">
          <div class="chat-item-name" data-rim-time="${time}">${title}</div>
          <div class="chat-item-preview" data-rim-ticks="${ticks}" data-rim-ticks-state="${tickState}">${preview}</div>
        </div>
        ${isSecret ? '<span class="rim-secret-chat-indicator" role="img" aria-label="\u0421\u043A\u0432\u043E\u0437\u043D\u043E\u0435 \u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u0432\u043A\u043B\u044E\u0447\u0435\u043D\u043E" title="\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442 \xB7 \u0441\u043A\u0432\u043E\u0437\u043D\u043E\u0435 \u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435">\u{1F512}</span>' : ""}
      </div>`;
    }).join("");
  }
  createConversationRow(chat) {
    const row = this.document.createElement("div");
    row.className = "chat-item";
    row.setAttribute("role", "button");
    row.setAttribute("tabindex", "0");
    row.dataset.conversationId = String(chat.id);
    const avatar = this.document.createElement("div");
    avatar.className = "avatar";
    avatar.textContent = chat.type === "group" ? "\u2667" : chat.type === "channel" ? "\u25C9" : "\u269C";
    const info = this.document.createElement("div");
    info.className = "chat-item-info";
    const name = this.document.createElement("div");
    name.className = "chat-item-name";
    const preview = this.document.createElement("div");
    preview.className = "chat-item-preview";
    const securityMark = this.document.createElement("span");
    securityMark.className = "rim-secret-chat-indicator";
    securityMark.textContent = "\u{1F512}";
    securityMark.title = "\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442 \xB7 \u0441\u043A\u0432\u043E\u0437\u043D\u043E\u0435 \u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435";
    securityMark.setAttribute("role", "img");
    securityMark.setAttribute("aria-label", "\u0421\u043A\u0432\u043E\u0437\u043D\u043E\u0435 \u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u0432\u043A\u043B\u044E\u0447\u0435\u043D\u043E");
    securityMark.hidden = true;
    info.append(name, preview);
    row.append(avatar, info, securityMark);
    return row;
  }
  formatLastMessageTime(chat) {
    const raw = chat?._rimLastMessageCreatedAt || chat?.last_message_at;
    if (!raw) return "";
    const date = new Date(raw);
    if (!Number.isFinite(date.getTime())) return "";
    const now = /* @__PURE__ */ new Date();
    const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
    return new Intl.DateTimeFormat("ru-RU", sameDay ? { hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit" }).format(date);
  }
  isSecretConversation(chat) {
    return chat?.is_secret === true || chat?.e2e_mode === "required";
  }
  previewText(chat, currentlyVisible = "") {
    const secret = this.isSecretConversation(chat);
    const recent = chat?._rimLastMessagePreview || (!secret ? chat?.last_message_preview : "") || "";
    if (String(recent).trim()) return String(recent).replace(/\s+/g, " ").trim().slice(0, 100);
    const resolved = chat?._rimLastMessagePreviewResolved === true;
    const visible = String(currentlyVisible || "").trim();
    if (!resolved && visible && !["\u041B\u0438\u0447\u043D\u0430\u044F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430", "\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442", "\u0413\u0440\u0443\u043F\u043F\u043E\u0432\u0430\u044F \u0431\u0435\u0441\u0435\u0434\u0430", "\u041A\u0430\u043D\u0430\u043B", "\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u0441\u043E\u0431\u0435\u0441\u0435\u0434\u043D\u0438\u043A\u0430\u2026"].includes(visible) && !visible.startsWith("@")) {
      return visible.slice(0, 100);
    }
    if (secret) return "\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442";
    if (chat?.type === "direct") return "\u041B\u0438\u0447\u043D\u0430\u044F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430";
    if (chat?.type === "channel" || chat?._rimEntityKind === "channel") return "\u041A\u0430\u043D\u0430\u043B";
    if (chat?.type === "group") return "\u0413\u0440\u0443\u043F\u043F\u043E\u0432\u0430\u044F \u0431\u0435\u0441\u0435\u0434\u0430";
    return conversationSubtitle(chat) || "\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430";
  }
  applyPreviewBlur(preview) {
    if (!preview) return;
    const shouldBlur = this.getPreferences?.()?.blurLastMessagePreviews === true;
    if (preview.classList?.toggle) preview.classList.toggle("rim-preview-blurred", shouldBlur);
    else {
      const classes = new Set(String(preview.className || "").split(/\s+/).filter(Boolean));
      if (shouldBlur) classes.add("rim-preview-blurred");
      else classes.delete("rim-preview-blurred");
      preview.className = [...classes].join(" ");
    }
  }
  lastMessageTicks(chat) {
    const userId = String(this.getUser?.()?.id ?? "");
    if (!userId) return "";
    const isSecret = this.isSecretConversation(chat);
    if (isSecret) {
      if (String(chat?._rimLastMessageSenderId ?? "") !== userId) return "";
      if (chat?._rimLastMessageDeliveryState === "pending") return "\u25F7";
      if (chat?._rimLastMessageDeliveryState === "failed") return "!";
      return chat?._rimLastMessageDeliveryState === "sent" ? "\u2713" : "";
    }
    if (this.getPreferences?.()?.showRead === false) return "";
    if (chat?.type !== "direct" || String(chat?._rimLastMessageSenderId ?? "") !== userId) return "";
    return chat?._rimLastMessageRead === true ? "\u2713\u2713" : "\u2713";
  }
  updateConversationRow(node, chat, activeId) {
    const id = String(chat.id);
    node.dataset.conversationId = id;
    node.dataset.rimEntityKind = chat._rimEntityKind === "channel" ? "channel" : "conversation";
    const isSecret = chat.is_secret === true || chat.e2e_mode === "required";
    node.className = `chat-item${String(chat.id) === String(activeId) ? " active" : ""}${isSecret ? " rim-secret-chat" : ""}`;
    node.dataset.rimE2E = isSecret ? "required" : "off";
    node.setAttribute?.("aria-label", `${isSecret ? "\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442 \u0441 E2E: " : ""}${this.conversationTitle(chat)}`);
    let securityMark = node.querySelector(".rim-secret-chat-indicator");
    if (isSecret && !securityMark && this.document?.createElement) {
      securityMark = this.document.createElement("span");
      securityMark.className = "rim-secret-chat-indicator";
      securityMark.textContent = "\u{1F512}";
      securityMark.title = "\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442 \xB7 \u0441\u043A\u0432\u043E\u0437\u043D\u043E\u0435 \u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435";
      securityMark.setAttribute?.("role", "img");
      securityMark.setAttribute?.("aria-label", "\u0421\u043A\u0432\u043E\u0437\u043D\u043E\u0435 \u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u0432\u043A\u043B\u044E\u0447\u0435\u043D\u043E");
      node.append?.(securityMark);
    }
    if (securityMark) securityMark.hidden = !isSecret;
    const peer = chat.type === "direct" ? chat.other_profile || chat.peer_profile || null : null;
    const title = chat.type === "direct" ? peer?.display_name?.trim() || peer?.username?.trim() || chat.title?.trim() || "\u041B\u0438\u0447\u043D\u044B\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F" : chat.title?.trim() || (chat.type === "channel" ? "\u041A\u0430\u043D\u0430\u043B" : "\u0413\u0440\u0443\u043F\u043F\u043E\u0432\u0430\u044F \u0431\u0435\u0441\u0435\u0434\u0430");
    const preview = this.previewText(chat, node.querySelector(".chat-item-preview")?.textContent || "");
    const name = node.querySelector(".chat-item-name");
    const subtitle = node.querySelector(".chat-item-preview");
    if (name && name.textContent !== title) name.textContent = title;
    if (subtitle && subtitle.textContent !== preview) subtitle.textContent = preview;
    this.applyPreviewBlur(subtitle);
    const time = this.formatLastMessageTime(chat);
    if (name?.dataset) name.dataset.rimTime = time;
    if (name?.setAttribute) name.setAttribute("title", time ? "\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435: " + time : title);
    const ticks = this.lastMessageTicks(chat);
    if (subtitle?.dataset) {
      subtitle.dataset.rimTicks = ticks;
      subtitle.dataset.rimTicksState = ticks === "\u2713\u2713" ? "read" : ticks === "\u2713" ? "sent" : "";
    }
  }
  bindListEvents(list) {
    if (list.dataset?.rimListBound === "1") return;
    if (list.dataset) list.dataset.rimListBound = "1";
    list.addEventListener("click", (event) => {
      const item = event.target?.closest?.("[data-conversation-id]");
      if (!item || !list.contains(item)) return;
      const id = item.getAttribute("data-conversation-id");
      if (!id) return;
      if (item.dataset.rimEntityKind === "channel") this.window?.openChannel?.(id);
      else this.window?.openConversation?.(id);
    });
    list.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const item = event.target?.closest?.("[data-conversation-id]");
      if (!item || !list.contains(item)) return;
      event.preventDefault();
      const id = item.getAttribute("data-conversation-id");
      if (!id) return;
      if (item.dataset.rimEntityKind === "channel") this.window?.openChannel?.(id);
      else this.window?.openConversation?.(id);
    });
  }
  favoritesActivityTime() {
    try {
      const raw = this.window?.localStorage?.getItem?.("rim_favorites_last_activity");
      const value = raw ? new Date(raw).getTime() : 0;
      return Number.isFinite(value) ? value : 0;
    } catch {
      return 0;
    }
  }
  touchFavoritesActivity(iso = null) {
    try {
      const value = iso || (/* @__PURE__ */ new Date()).toISOString();
      this.window?.localStorage?.setItem?.("rim_favorites_last_activity", value);
    } catch {
    }
  }
  ensureFavoritesRow() {
    const list = this.document?.getElementById?.("chatList");
    if (!list || typeof this.document?.createElement !== "function") return;
    const existing = Array.from(list.querySelectorAll("#rimFavoritesRow, #rimFavoritesRowStable") || []);
    let row = existing.shift() || null;
    for (const duplicate of existing) duplicate.remove?.();
    if (row) {
      if (list.firstChild !== row) {
        if (typeof list.prepend === "function") list.prepend(row);
        else if (typeof list.insertBefore === "function") list.insertBefore(row, list.firstChild || null);
      }
      return row;
    }
    row = this.document.createElement("div");
    row.id = "rimFavoritesRow";
    row.className = "chat-item";
    row.setAttribute("role", "button");
    row.tabIndex = 0;
    if (row.dataset) row.dataset.rimFavorites = "1";
    else try {
      row.setAttribute?.("data-rim-favorites", "1");
    } catch {
    }
    row.innerHTML = `<div class="avatar">\u2605</div>
    <div class="chat-item-info">
     <div class="chat-item-name">\u0418\u0437\u0431\u0440\u0430\u043D\u043D\u043E\u0435</div>
     <div class="chat-item-preview">\u041B\u0438\u0447\u043D\u044B\u0435 \u0437\u0430\u043C\u0435\u0442\u043A\u0438 \u0438 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u044B</div>
    </div>`;
    row.addEventListener?.("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (typeof this.window?.openFavorites === "function") this.window.openFavorites();
      else this.window?.RIM?.features?.favorites?.mount?.();
    });
    row.addEventListener?.("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      if (typeof this.window?.openFavorites === "function") this.window.openFavorites();
      else this.window?.RIM?.features?.favorites?.mount?.();
    });
    if (typeof list.prepend === "function") list.prepend(row);
    else if (typeof list.insertBefore === "function") list.insertBefore(row, list.firstChild || null);
    else list.appendChild?.(row);
  }
}
export {
  ConversationListController
};
