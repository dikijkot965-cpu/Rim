function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") return error.message;
  return String(error);
}
import { escapeHtml } from "../core/html.js";
function renderGroupSettingsModal(projection, currentUserId) {
  const { group, members, profileById, isCreator } = projection;
  const id = escapeHtml(group.id);
  const title = escapeHtml(group.title || "");
  const description = escapeHtml(group.description || "");
  const isPrivate = group.is_private !== false;
  const inviteCode = group.invite_code ? escapeHtml(group.invite_code) : "";
  const memberRows = (members || []).map((member) => {
    const memberId = String(member.user_id);
    const profile = profileById[memberId] || {};
    const displayName = escapeHtml(profile.display_name || profile.username || "\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A");
    const username = escapeHtml(profile.username || "\u2014");
    const role = escapeHtml(member.role || "member");
    const isOwner = member.role === "owner";
    const roleControls = isOwner ? "" : `<div class="row">
          <select class="field" id="rimGroupRole-${escapeHtml(memberId)}" data-rim-group-role-select="${escapeHtml(memberId)}">
            <option value="member" ${member.role === "member" ? "selected" : ""}>\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A</option>
            <option value="admin" ${member.role === "admin" ? "selected" : ""}>\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440</option>
          </select>
          <button class="action-btn" type="button" data-rim-group-action="set-role" data-group-id="${id}" data-user-id="${escapeHtml(memberId)}">\u0420\u043E\u043B\u044C</button>
          <button class="action-btn danger-btn" type="button" data-rim-group-action="remove-member" data-group-id="${id}" data-user-id="${escapeHtml(memberId)}">\u0423\u0434\u0430\u043B\u0438\u0442\u044C</button>
        </div>`;
    return `<div class="rim-group-member">
      <div>
        <b>${displayName}</b>
        <div class="rim-update-muted">@${username} \xB7 ${role}</div>
      </div>
      ${roleControls}
    </div>`;
  }).join("");
  const inviteBlock = inviteCode ? `<button class="action-btn" type="button" data-rim-group-action="copy-invite" data-invite-code="${inviteCode}">\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043A\u043E\u0434</button>
       <button class="action-btn danger-btn" type="button" data-rim-group-action="revoke-invite" data-group-id="${id}">\u041E\u0442\u043E\u0437\u0432\u0430\u0442\u044C \u0441\u0441\u044B\u043B\u043A\u0443</button>` : "";
  const inviteStatus = inviteCode ? `\u041A\u043E\u0434 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F: ${inviteCode}` : "\u0421\u0441\u044B\u043B\u043A\u0430 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F \u043F\u043E\u043A\u0430 \u043D\u0435 \u0441\u043E\u0437\u0434\u0430\u043D\u0430.";
  const transferButton = isCreator ? `<button class="action-btn" type="button" style="width:100%;margin-top:10px" data-rim-group-action="transfer-owner" data-group-id="${id}">\u041F\u0435\u0440\u0435\u0434\u0430\u0442\u044C \u0432\u043B\u0430\u0434\u0435\u043D\u0438\u0435</button>` : "";
  return `<div style="max-height:78vh;overflow:auto" data-rim-group-settings="${id}">
    <h2 class="modal-title">\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0433\u0440\u0443\u043F\u043F\u044B</h2>
    <label>\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435</label>
    <input id="rimGroupTitle" class="field" maxlength="100" value="${title}"/>
    <label>\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435</label>
    <textarea id="rimGroupDesc" class="field" rows="3" maxlength="1000">${description}</textarea>
    <label class="settings-row"><span>\u0417\u0430\u043A\u0440\u044B\u0442\u0430\u044F \u0433\u0440\u0443\u043F\u043F\u0430</span>
      <input id="rimGroupPrivate" type="checkbox" ${isPrivate ? "checked" : ""}>
    </label>
    <div class="row" style="flex-wrap:wrap">
      <button class="primary-btn" type="button" data-rim-group-action="save" data-group-id="${id}">\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C</button>
      <button class="action-btn" type="button" data-rim-group-action="pick-avatar" data-group-id="${id}">\u0410\u0432\u0430\u0442\u0430\u0440</button>
      <input id="rimGroupAvatarFile" type="file" accept="image/jpeg,image/png,image/webp" hidden data-rim-group-action="upload-avatar" data-group-id="${id}">
    </div>
    <div class="row" style="flex-wrap:wrap;margin:10px 0">
      <button class="action-btn" type="button" data-rim-group-action="make-invite" data-group-id="${id}">\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0441\u0441\u044B\u043B\u043A\u0443-\u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435</button>
      ${inviteBlock}
    </div>
    <div class="rim-update-muted">${inviteStatus}</div>
    <h3>\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430</h3>
    <div class="rim-search-panel">
      <input id="rimGroupAddUsername" class="field" placeholder="@username">
      <button class="action-btn" type="button" data-rim-group-action="add-member" data-group-id="${id}">\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C</button>
    </div>
    <button class="action-btn" type="button" style="width:100%;margin-top:8px" data-rim-group-action="add-zladen" data-group-id="${id}">\u2726 \u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0417\u043B\u044B\u0434\u044E \u043A \u0433\u0440\u0443\u043F\u043F\u0435</button>
    <button class="action-btn" type="button" style="width:100%;margin-top:8px" data-rim-group-action="zladen-console" data-group-id="${id}">\u2699 \u0426\u0435\u043D\u0442\u0440 \u0443\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u044F \u0417\u043B\u044B\u0434\u0435\u0439</button>
    <div class="rim-update-muted">\u041F\u043E\u0441\u043B\u0435 \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u0438\u044F \u0417\u043B\u044B\u0434\u044F \u043F\u0440\u0435\u0434\u0441\u0442\u0430\u0432\u0438\u0442\u0441\u044F \u0432 \u0447\u0430\u0442\u0435 \u0438 \u043F\u043E\u043A\u0430\u0436\u0435\u0442 /menu. \u0412 \u0433\u0440\u0443\u043F\u043F\u0430\u0445 \u0441 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u044B\u043C E2E \u043E\u043D \u043D\u0435 \u0447\u0438\u0442\u0430\u0435\u0442 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u0438 \u043D\u0435 \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442.</div>
    <h3>\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438 \xB7 ${members.length}</h3>
    ${memberRows}
    ${transferButton}
    <button class="action-btn danger-btn" type="button" style="width:100%;margin-top:8px" data-rim-group-action="leave" data-group-id="${id}">\u041F\u043E\u043A\u0438\u043D\u0443\u0442\u044C \u0433\u0440\u0443\u043F\u043F\u0443</button>
  </div>`;
}
class GroupSettingsController {
  repository;
  getUser;
  document;
  window;
  logger;
  showModal;
  notify;
  requestSequence = 0;
  modalClickHandler;
  modalChangeHandler;
  boundRoot = null;
  constructor({
    repository,
    getUser,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null,
    showModal = null,
    notify = null
  }) {
    this.repository = repository;
    this.getUser = getUser;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.notify = notify || ((message) => {
      const fn = this.window?.toast || this.window?.notify || this.window?.notifyMsg;
      if (typeof fn === "function") fn(String(message ?? "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430"));
      else console.info(String(message ?? "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430"));
    });
    this.modalClickHandler = this.#onModalClick.bind(this);
    this.modalChangeHandler = this.#onModalChange.bind(this);
  }
  #say(message) {
    this.notify(message);
  }
  #onModalClick(event) {
    const target = event.target;
    const actionEl = target?.closest?.("[data-rim-group-action]");
    if (!actionEl || !this.boundRoot?.contains?.(actionEl)) return;
    const action = actionEl.dataset.rimGroupAction;
    const groupId = actionEl.dataset.groupId;
    const userId = actionEl.dataset.userId;
    const inviteCode = actionEl.dataset.inviteCode;
    if (action === "upload-avatar") return;
    switch (action) {
      case "save":
        this.window?.rimSaveGroupSettings?.(groupId);
        break;
      case "pick-avatar":
        this.document?.getElementById?.("rimGroupAvatarFile")?.click();
        break;
      case "make-invite":
        this.window?.rimGroupMakeInvite?.(groupId);
        break;
      case "copy-invite":
        this.window?.rimCopyGroupInvite?.(inviteCode);
        break;
      case "revoke-invite":
        this.window?.rimGroupRevokeInvite?.(groupId);
        break;
      case "add-member":
        this.window?.rimGroupAddMember?.(groupId);
        break;
      case "add-zladen":
        this.window?.rimGroupAddZladen?.(groupId);
        break;
      case "zladen-console":
        this.window?.rimOpenZladenConsole?.(groupId);
        break;
      case "set-role":
        this.window?.rimGroupSetRole?.(groupId, userId);
        break;
      case "remove-member":
        this.window?.rimGroupRemoveMember?.(groupId, userId);
        break;
      case "transfer-owner":
        this.window?.rimGroupTransferOwner?.(groupId);
        break;
      case "leave":
        this.window?.rimGroupLeave?.(groupId);
        break;
      default:
        break;
    }
  }
  #onModalChange(event) {
    const input = event.target;
    if (!input || input.id !== "rimGroupAvatarFile") return;
    if (!this.boundRoot?.contains?.(input)) return;
    const groupId = input.dataset.groupId;
    if (groupId) this.window?.rimUploadGroupAvatar?.(groupId);
  }
  #bindModalRoot(root) {
    if (this.boundRoot === root) return;
    this.boundRoot?.removeEventListener?.("click", this.modalClickHandler);
    this.boundRoot?.removeEventListener?.("change", this.modalChangeHandler);
    this.boundRoot = root;
    this.boundRoot?.addEventListener?.("click", this.modalClickHandler);
    this.boundRoot?.addEventListener?.("change", this.modalChangeHandler);
  }
  /**
   * Loads group settings and opens the existing modal UI.
   * @param {string} conversationId
   */
  async open(conversationId) {
    const user = this.getUser?.();
    const chats = this.window?.conversations || (typeof this.window?.CHATS === "function" ? this.window.CHATS() : []);
    const chat = Array.isArray(chats) ? chats.find((item) => String(item.id) === String(conversationId)) : null;
    if (!user?.id) {
      this.#say("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F.");
      return null;
    }
    if (!chat || chat.type !== "group") {
      this.#say("\u0413\u0440\u0443\u043F\u043F\u0430 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430.");
      return null;
    }
    const sequence = ++this.requestSequence;
    try {
      const result = await this.repository.getSettingsProjection(conversationId, user.id);
      if (sequence !== this.requestSequence) return null;
      if (!result.ok) throw result.error;
      const projection = result.value;
      if (!projection.isManager) {
        this.#say("\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0443 \u0438 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0430\u043C \u0433\u0440\u0443\u043F\u043F\u044B.");
        return null;
      }
      const html = renderGroupSettingsModal(projection, user.id);
      this.showModal(html);
      const safeId = String(conversationId).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      const root = this.document?.querySelector?.(`[data-rim-group-settings="${safeId}"]`) || this.document?.querySelector?.("[data-rim-group-settings]");
      if (root) this.#bindModalRoot(root);
      return projection;
    } catch (error) {
      if (sequence !== this.requestSequence) return null;
      const message = errorMessage(error);
      try {
        this.logger?.warn?.("groups.settings.open.failed", { message, conversationId });
      } catch {
      }
      this.#say(message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0433\u0440\u0443\u043F\u043F\u044B.");
      return null;
    }
  }
  invalidate() {
    this.requestSequence += 1;
  }
  dispose() {
    this.invalidate();
    this.boundRoot?.removeEventListener?.("click", this.modalClickHandler);
    this.boundRoot?.removeEventListener?.("change", this.modalChangeHandler);
    this.boundRoot = null;
  }
}
export {
  GroupSettingsController,
  renderGroupSettingsModal
};
