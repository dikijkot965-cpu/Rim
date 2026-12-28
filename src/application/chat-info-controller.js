import { Err, Ok } from "../core/result.js";
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[ch]);
}
class ChatInfoController {
  constructor({
    client,
    getUser = () => null,
    getActiveConversation = () => null,
    getConversationList = () => null,
    getProfiles = null,
    conversationTitle = null,
    notify = () => {
    },
    showModal = null,
    windowRef = globalThis.window,
    logger = null
  }) {
    this.client = client;
    this.getUser = getUser;
    this.getActiveConversation = getActiveConversation;
    this.getConversationList = getConversationList;
    this.getProfiles = getProfiles;
    this.conversationTitle = conversationTitle;
    this.notify = notify;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.window = windowRef;
    this.logger = logger;
    this.document = windowRef?.document || globalThis.document;
    this.handleAction = (event) => {
      const target = event.target;
      const button = target?.closest?.("[data-rim-info-action]");
      if (!button) return;
      const action = button.dataset?.rimInfoAction;
      if (action === "profile") {
        this.window?.closeModal?.();
        void this.window?.openUserProfile?.(button.dataset?.userId || "");
      } else if (action === "add-member") {
        void this.addGroupMember();
      } else if (action === "enable-group-e2e") {
        this.window?.closeModal?.();
        this.window?.rimEnableE2EScope?.("group", button.dataset.conversationId || "");
      } else if (action === "verify-e2e") {
        this.window?.closeModal?.();
        this.window?.rimVerifyE2E?.();
      } else if (action === "pinned") {
        this.window?.openPinnedMessages?.();
        this.window?.closeModal?.();
      } else if (action === "wallpaper") {
        this.window?.openPersonalWallpaper?.();
        this.window?.closeModal?.();
      } else if (action === "close") {
        this.window?.closeModal?.();
      }
    };
  }
  #title(conversation) {
    if (typeof this.conversationTitle === "function") {
      try {
        return this.conversationTitle(conversation) || "\u0427\u0430\u0442";
      } catch {
      }
    }
    return conversation?.title || (conversation.type === "direct" ? "\u041B\u0438\u0447\u043D\u0430\u044F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430" : "\u0413\u0440\u0443\u043F\u043F\u043E\u0432\u0430\u044F \u0431\u0435\u0441\u0435\u0434\u0430") || "\u0427\u0430\u0442";
  }
  async #loadProfiles(userIds) {
    if (typeof this.getProfiles === "function") {
      try {
        return await this.getProfiles(userIds) || {};
      } catch {
      }
    }
    if (!userIds.length) return {};
    const { data, error } = await this.client.from("profiles").select("id,username,display_name").in("id", userIds);
    if (error) return {};
    const map = {};
    for (const row of data || []) {
      if (row.id) map[row.id] = row;
    }
    return map;
  }
  async open() {
    const conversation = this.getActiveConversation?.();
    if (!conversation?.id) return Err(new Error("\u041D\u0435\u0442 \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0433\u043E \u0447\u0430\u0442\u0430."));
    const { data: members, error } = await this.client.from("conversation_members").select("user_id").eq("conversation_id", conversation.id);
    if (error) {
      this.notify?.(error.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432");
      return Err(error);
    }
    const profiles = await this.#loadProfiles((members || []).map((member) => member.user_id));
    const title = escapeHtml(this.#title(conversation));
    const kind = conversation.type === "group" ? "\u0413\u0440\u0443\u043F\u043F\u043E\u0432\u0430\u044F \u0431\u0435\u0441\u0435\u0434\u0430" : "\u041B\u0438\u0447\u043D\u0430\u044F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430";
    const rows = (members || []).map((member) => {
      const profile = profiles[member.user_id] || {};
      const name = escapeHtml(profile.display_name || profile.username || "\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A");
      const username = escapeHtml(profile.username || "\u2014");
      const glyph = escapeHtml((profile.display_name || profile.username || "?").slice(0, 1).toUpperCase());
      return `<button class="rim-info-member rim-info-member-button" type="button" data-rim-info-action="profile" data-user-id="${escapeHtml(member.user_id)}" aria-label="\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u043F\u0440\u043E\u0444\u0438\u043B\u044C ${name}">
        <div class="rim-info-avatar">${glyph}</div>
        <div class="rim-info-member-copy">
          <div class="rim-info-member-name">${name}</div>
          <div class="rim-info-member-user">@${username}</div>
        </div>
        <span class="rim-info-member-chevron" aria-hidden="true">\u203A</span>
      </button>`;
    }).join("") || '<div class="empty-state">\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u044B.</div>';
    const groupAction = conversation.type === "group" ? `<button class="action-btn rim-info-btn" type="button" data-rim-info-action="add-member">\uFF0B \u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430</button>` : "";
    const groupE2ELabel = conversation.e2e_mode === "required" ? "\u041F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u0443\u044E \u0441\u0432\u044F\u0437\u044C \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432" : conversation.e2e_mode === "pending" ? "\u0417\u0430\u0432\u0435\u0440\u0448\u0438\u0442\u044C \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0443 E2E" : "\u0412\u043A\u043B\u044E\u0447\u0438\u0442\u044C E2E";
    const e2eAction = conversation.type === "group" && conversation.is_private === true ? '<button class="action-btn rim-info-btn rim-info-e2e" type="button" data-rim-info-action="enable-group-e2e" data-conversation-id="' + escapeHtml(conversation.id) + '">' + groupE2ELabel + "</button>" : conversation.type === "direct" && conversation.is_secret === true && conversation.e2e_mode === "required" ? '<button class="action-btn rim-info-btn rim-info-e2e" type="button" data-rim-info-action="verify-e2e">\u041F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u0443\u044E \u0441\u0432\u044F\u0437\u044C</button>' : "";
    const e2eInfo = conversation.type === "group" && conversation.e2e_mode === "pending" ? '<div class="rim-info-e2e-note"><b>\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430 E2E \u043D\u0435 \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u0430</b><br>\u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043E\u0442\u043A\u0440\u044B\u0442\u043E\u0433\u043E \u0442\u0435\u043A\u0441\u0442\u0430 \u0438 \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0439 \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u0430 \u0434\u043E \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u0438\u044F \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u0439 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0434\u043B\u044F \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432 \u0433\u0440\u0443\u043F\u043F\u044B.</div>' : conversation.type === "direct" && conversation.is_secret === true && conversation.e2e_mode !== "required" ? '<div class="rim-info-e2e-note"><b>\u26A0 \u0421\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u043D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u043E</b><br>\u041E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E\u0435 E2E \u043D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u043E. \u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u043E\u0441\u0442\u0430\u0451\u0442\u0441\u044F \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u0439; \u041E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0435\u0442\u0441\u044F.</div>' : conversation.e2e_mode === "required" ? '<div class="rim-info-e2e-note"><b>E2E-\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E</b><br>\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u044E\u0442\u0441\u044F \u0447\u0435\u0440\u0435\u0437 Signal \u0432 \u0437\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u043C \u0432\u0438\u0434\u0435 \u0438 \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u044E\u0442\u0441\u044F \u043A\u0430\u043A \u043E\u0431\u044B\u0447\u043D\u044B\u0439 \u0442\u0435\u043A\u0441\u0442. \u0414\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C\u043D\u0430\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 \u0441\u0432\u044F\u0437\u0438 \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432 \u043D\u0435 \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0434\u043B\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 \u043F\u0435\u0440\u0432\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u0438 \u043D\u0435 \u0437\u0430\u043C\u0435\u043D\u044F\u0435\u0442 \u0441\u0432\u0435\u0440\u043A\u0443 \u043A\u0440\u0438\u043F\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u043E\u0433\u043E \u043E\u0442\u043F\u0435\u0447\u0430\u0442\u043A\u0430 \u0441\u043E\u0431\u0435\u0441\u0435\u0434\u043D\u0438\u043A\u0430.</div>' : "";
    this.showModal(`
  <div class="rim-info-card">
    <div class="rim-info-hero">
      <div class="rim-info-hero-avatar">${conversation.type === "group" ? "\u2667" : "\u269C"}</div>
      <h2 class="rim-info-title">${title}</h2>
      <div class="rim-info-sub">${kind} \xB7 ${(members || []).length} \u0443\u0447.</div>
    </div>
    ${e2eInfo}
    <div class="rim-info-section-label">\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438</div>
    <div class="rim-info-members">${rows}</div>
    <div class="rim-info-actions">
      <button class="action-btn rim-info-btn" type="button" data-rim-info-action="pinned">\u{1F4CC} \u0417\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u044B\u0435</button>
      <button class="action-btn rim-info-btn" type="button" data-rim-info-action="wallpaper">\u{1F5BC} \u041E\u0431\u043E\u0438 \u0447\u0430\u0442\u0430</button>
      ${e2eAction}
      ${groupAction}
      <button class="primary-btn rim-info-btn" type="button" data-rim-info-action="close">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>
    </div>
  </div>
    `);
    const modalCard = this.document?.getElementById?.("modalRoot")?.querySelector?.(".rim-info-card") || this.document?.querySelector?.("#modalRoot .rim-info-card");
    modalCard?.addEventListener?.("click", this.handleAction);
    this.logger?.info?.("chatInfo.opened", { conversationId: conversation.id, members: (members || []).length });
    return Ok({ conversationId: conversation.id, memberCount: (members || []).length });
  }
  async addGroupMember() {
    const conversation = this.getActiveConversation?.();
    if (!conversation?.id || conversation.type !== "group") {
      return Err(new Error("\u0414\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E \u0442\u043E\u043B\u044C\u043A\u043E \u0432 \u0433\u0440\u0443\u043F\u043F\u0435."));
    }
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    const raw = this.window?.prompt?.("Username \u043D\u043E\u0432\u043E\u0433\u043E \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430:");
    if (raw === null) return Ok({ cancelled: true });
    const username = String(raw || "").trim().replace(/^@/, "");
    if (!username) return Ok({ cancelled: true });
    const { data: profile, error } = await this.client.from("profiles").select("id").eq("username", username).maybeSingle();
    if (error || !profile) {
      this.notify?.("\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.");
      return Err(error || new Error("\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D."));
    }
    const { error: addError } = await this.client.from("conversation_members").insert({
      conversation_id: conversation.id,
      user_id: profile.id
    });
    if (addError) {
      this.notify?.("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0434\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430: " + (addError.message || ""));
      return Err(addError);
    }
    this.notify?.("\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D.");
    await this.open();
    return Ok({ userId: profile.id });
  }
}
export {
  ChatInfoController
};
