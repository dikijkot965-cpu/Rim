import { DirectChatService } from "../application/direct-chat-service.js";
import { ReportService } from "../application/report-service.js";
import { ForwardMessageService } from "../application/forward-message-service.js";
import { bindOwnedGlobal } from "../core/global-lease.js";
function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return String(error ?? "");
}
const htmlEscapes = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => htmlEscapes[character] ?? character);
function bindSocialSurface({
  client,
  e2eScopeRepository = null,
  getUser,
  getMessages,
  getConversations,
  getActiveConversation,
  notify,
  logger,
  container,
  lifecycle,
  documentRef = globalThis.document,
  windowRef = globalThis.window
} = {}) {
  const win = windowRef;
  const doc = documentRef;
  const globalCleanups = [];
  const bindGlobal = (key, handler) => {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  };
  const directChat = new DirectChatService({
    client,
    getUser: getUser ? () => getUser() ?? null : void 0,
    notify,
    showProfile: (profile) => {
      if (typeof win.showUserProfile === "function") return win.showUserProfile(profile);
      const name = profile.display_name || profile.username || "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C";
      win.showModal?.(`<h2 class="modal-title">\u041F\u0440\u043E\u0444\u0438\u043B\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F</h2>
      <div class="profile-block"><div class="avatar profile-avatar">${profile.avatar_url ? `<img src="${escapeHtml(profile.avatar_url)}">` : escapeHtml(String(name).slice(0, 1))}</div>
      <div><strong>${escapeHtml(name)}</strong><div class="muted">@${escapeHtml(profile.username || "")}</div></div></div>
      <p>${escapeHtml(profile.bio || "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043F\u043E\u043A\u0430 \u043D\u0435 \u0434\u043E\u0431\u0430\u0432\u0438\u043B \u043E\u043F\u0438\u0441\u0430\u043D\u0438\u0435.")}</p>
      <div class="modal-actions"><button class="action-btn" onclick="closeModal()">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>
      <button class="primary-btn" onclick="closeModal();startChatWith('${escapeHtml(profile.id)}')">\u041D\u0430\u043F\u0438\u0441\u0430\u0442\u044C</button>
      <button class="action-btn" onclick="closeModal();startSecretChatWith('${escapeHtml(profile.id)}')">\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442 E2E</button></div>`);
    },
    reloadConversations: async () => {
      await win.loadConversations?.();
    },
    openConversation: async (id) => {
      await win.openConversation?.(id);
    },
    logger
  });
  container?.value?.("directChat", directChat);
  const showUserProfile = async (profile) => {
    if (typeof win.openUserProfile === "function" && profile?.id) return win.openUserProfile(profile.id);
    const name = profile?.display_name || profile?.username || "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C";
    let birthdayMarkup = "";
    if (profile?.id && client?.rpc) {
      try {
        const { data, error } = await client.rpc("rim_get_profile_birthday", { p_user_id: profile.id });
        if (!error && typeof data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data)) {
          const birthday = /* @__PURE__ */ new Date(data + "T00:00:00");
          if (!Number.isNaN(birthday.getTime())) {
            birthdayMarkup = '<p class="feature-small">\u0414\u0430\u0442\u0430 \u0440\u043E\u0436\u0434\u0435\u043D\u0438\u044F: ' + escapeHtml(birthday.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })) + "</p>";
          }
        }
      } catch (error) {
        logger?.warn?.("profile.birthday.visibility_lookup_failed", {
          message: error instanceof Error ? error.message : String(error)
        });
      }
    }
    return win.showModal?.(`<h2 class="modal-title">\u041F\u0440\u043E\u0444\u0438\u043B\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F</h2>
      <div class="profile-block"><div class="avatar profile-avatar">${profile?.avatar_url ? `<img src="${escapeHtml(profile.avatar_url)}">` : escapeHtml(String(name).slice(0, 1))}</div>
      <div><strong>${escapeHtml(name)}</strong><div class="muted">@${escapeHtml(profile?.username || "")}</div></div></div>
      <p>${escapeHtml(profile?.bio || "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043F\u043E\u043A\u0430 \u043D\u0435 \u0434\u043E\u0431\u0430\u0432\u0438\u043B \u043E\u043F\u0438\u0441\u0430\u043D\u0438\u0435.")}</p>
      ${birthdayMarkup}
      <div class="modal-actions"><button class="action-btn" onclick="closeModal()">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>
      <button class="primary-btn" onclick="closeModal();startChatWith('${escapeHtml(profile?.id)}')">\u041D\u0430\u043F\u0438\u0441\u0430\u0442\u044C</button>
      <button class="action-btn" onclick="closeModal();startSecretChatWith('${escapeHtml(profile?.id)}')">\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442 E2E</button><button class="action-btn" onclick="closeModal();rimOpenAddUserToGroup('${escapeHtml(profile?.id)}','${escapeHtml(profile?.username || "")}')">\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0432 \u0433\u0440\u0443\u043F\u043F\u0443</button></div>`);
  };
  bindGlobal("showUserProfile", showUserProfile);
  const findUserByName = async (username) => {
    const result = await directChat.findByUsername(username);
    if (!result.ok) notify?.(errorMessage(result.error) || "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.");
    return result;
  };
  bindGlobal("findUserByName", findUserByName);
  const rimOpenAddUserToGroup = async (userId, username) => {
    const groups = (getConversations?.() || []).filter((row) => row?.type === "group");
    if (!groups.length) {
      notify?.("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0441\u043E\u0437\u0434\u0430\u0439\u0442\u0435 \u0433\u0440\u0443\u043F\u043F\u0443 \u0438\u043B\u0438 \u0432\u0441\u0442\u0443\u043F\u0438\u0442\u0435 \u0432 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u044E\u0449\u0443\u044E.");
      return null;
    }
    const rows = groups.map((group) => `<button type="button" class="rim-search-result-card" style="width:100%;color:var(--text)" onclick="rimGroupAddMember('` + escapeHtml(group.id) + "','" + escapeHtml(username) + `')"><span class="grow"><b>` + escapeHtml(group.title || "\u0413\u0440\u0443\u043F\u043F\u0430") + '</b><small class="rim-update-muted">\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C @' + escapeHtml(username) + "</small></span><span>\u203A</span></button>").join("");
    win.showModal?.('<h2 class="modal-title">\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0432 \u0433\u0440\u0443\u043F\u043F\u0443</h2><p class="feature-small">\u041F\u0440\u0430\u0432\u0430 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0430 \u043F\u0440\u043E\u0432\u0435\u0440\u044F\u044E\u0442\u0441\u044F \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435.</p>' + rows + '<button class="action-btn" style="width:100%;margin-top:10px" onclick="closeModal()">\u041E\u0442\u043C\u0435\u043D\u0430</button>');
    return { userId, username };
  };
  bindGlobal("rimOpenAddUserToGroup", rimOpenAddUserToGroup);
  const startChatWith = async (userId) => {
    const result = await directChat.startWith(userId);
    if (!result.ok) notify?.(errorMessage(result.error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043D\u0430\u0447\u0430\u0442\u044C \u0447\u0430\u0442.");
    return result;
  };
  bindGlobal("startChatWith", startChatWith);
  const startSecretChatWith = async (userId) => {
    const result = await directChat.startSecretWith(userId);
    if (!result.ok) notify?.(errorMessage(result.error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442.");
    else notify?.("\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442 \u0441\u043E\u0437\u0434\u0430\u043D. \u0421\u043A\u0432\u043E\u0437\u043D\u043E\u0435 \u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u0432\u043A\u043B\u044E\u0447\u0430\u0435\u0442\u0441\u044F \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0438; \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 \u043B\u0438\u0447\u043D\u043E\u0441\u0442\u0438 \u0441\u043E\u0431\u0435\u0441\u0435\u0434\u043D\u0438\u043A\u0430 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430 \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u043E.");
    return result;
  };
  bindGlobal("startSecretChatWith", startSecretChatWith);
  const secretDirectPickerRoot = doc?.getElementById?.("modalRoot") || null;
  const openSecretDirectPicker = () => {
    if (typeof win.showModal !== "function") {
      notify?.("\u041C\u043E\u0434\u0443\u043B\u044C \u043E\u043A\u043E\u043D \u0435\u0449\u0451 \u043D\u0435 \u0433\u043E\u0442\u043E\u0432.");
      return false;
    }
    return win.showModal(
      '<h2 class="modal-title">\u041D\u043E\u0432\u044B\u0439 \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442</h2><p class="feature-small">\u041D\u0430\u0439\u0434\u0438 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u043F\u043E username. \u0427\u0430\u0442 \u0441\u043E\u0437\u0434\u0430\u0451\u0442\u0441\u044F \u0441\u0440\u0430\u0437\u0443, \u0431\u0435\u0437 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u044F \u0441\u043E\u0431\u0435\u0441\u0435\u0434\u043D\u0438\u043A\u0430.</p><label class="field-label" for="rimSecretDirectUsername">Username \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F</label><input class="field" id="rimSecretDirectUsername" maxlength="64" autocomplete="off" placeholder="@username"><button class="primary-btn" type="button" style="width:100%;margin-top:10px" data-rim-secret-direct-search>\u041D\u0430\u0439\u0442\u0438 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F</button><button class="action-btn" type="button" style="width:100%;margin-top:8px" data-rim-secret-direct-cancel>\u041E\u0442\u043C\u0435\u043D\u0430</button>'
    );
  };
  const lookupSecretDirectUser = async (button) => {
    const input = doc?.getElementById?.("rimSecretDirectUsername");
    const username = String(input?.value || "").trim();
    if (!username) {
      notify?.("\u0423\u043A\u0430\u0436\u0438 username \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F.");
      input?.focus?.();
      return;
    }
    if (button) {
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
    }
    try {
      const result = await directChat.findByUsername(username);
      if (!result.ok) notify?.(errorMessage(result.error) || "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.");
    } finally {
      if (button?.isConnected) {
        button.disabled = false;
        button.removeAttribute("aria-busy");
      }
    }
  };
  const handleSecretDirectPickerClick = (event) => {
    const target = event.target;
    const find = target?.closest?.("[data-rim-secret-direct-search]");
    if (find && secretDirectPickerRoot?.contains?.(find)) {
      event.preventDefault();
      void lookupSecretDirectUser(find);
      return;
    }
    const cancel = target?.closest?.("[data-rim-secret-direct-cancel]");
    if (cancel && secretDirectPickerRoot?.contains?.(cancel)) {
      event.preventDefault();
      win.closeModal?.();
    }
  };
  const handleSecretDirectPickerKeydown = (event) => {
    const target = event.target;
    if (target?.id !== "rimSecretDirectUsername" || event.key !== "Enter") return;
    event.preventDefault();
    const button = secretDirectPickerRoot?.querySelector("[data-rim-secret-direct-search]");
    if (button) void lookupSecretDirectUser(button);
  };
  secretDirectPickerRoot?.addEventListener?.("click", handleSecretDirectPickerClick);
  secretDirectPickerRoot?.addEventListener?.("keydown", handleSecretDirectPickerKeydown);
  bindGlobal("newSecretDirectChat", openSecretDirectPicker);
  const reportService = new ReportService({
    client,
    getUser,
    notify,
    logger
  });
  container?.value?.("reports", reportService);
  bindGlobal("__RIM_REPORTS_OWNED", true);
  const openReportForm = (prefill = {}) => reportService.openForm(prefill);
  const submitReport = async () => {
    const result = await reportService.submitFromDom();
    if (!result.ok) notify?.(errorMessage(result.error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u0436\u0430\u043B\u043E\u0431\u0443");
    return result;
  };
  const submitStructuredReport = async (type, messageId, conversationId, channelId, commentId) => {
    const details = doc.getElementById("rimReportDetails")?.value;
    const reason = doc.getElementById("rimReportReason")?.value;
    const result = await reportService.submitStructured({
      type,
      messageId,
      conversationId,
      channelId,
      commentId,
      reason,
      details
    });
    if (!result.ok) notify?.(errorMessage(result.error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u0436\u0430\u043B\u043E\u0431\u0443");
    return result;
  };
  bindGlobal("openReportForm", openReportForm);
  bindGlobal("submitReport", submitReport);
  bindGlobal("rimSubmitReport", submitStructuredReport);
  const forwardMessages = new ForwardMessageService({
    client,
    e2eScopeRepository,
    getUser,
    getMessages,
    getConversations,
    getActiveConversation,
    notify,
    reloadMessages: async () => {
      await win.loadMessages?.();
    },
    logger
  });
  container?.value?.("forwardMessages", forwardMessages);
  bindGlobal("__RIM_FORWARD_OWNED", true);
  const rimForwardChoose = (id) => forwardMessages.chooseTarget(id);
  const rimForwardMessage = async (id, targetId, hideSender, caption = "") => {
    const hide = typeof hideSender === "boolean" ? hideSender : doc.getElementById("rimForwardHideSender")?.checked === true;
    const result = await forwardMessages.forward(id, targetId, hide, String(caption || ""));
    if (!result.ok) notify?.("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0435\u0440\u0435\u0441\u043B\u0430\u0442\u044C: " + (errorMessage(result.error) || "\\u043D\\u0435\\u0438\\u0437\\u0432\\u0435\\u0441\\u0442\\u043D\\u0430\\u044F \\u043E\\u0448\\u0438\\u0431\\u043A\\u0430"));
    return result;
  };
  const rimDoForward = (id, conversationId, hideSender = false, caption = "") => forwardMessages.forward(id, conversationId, hideSender, String(caption || ""));
  bindGlobal("rimForwardChoose", rimForwardChoose);
  bindGlobal("rimForwardMessage", rimForwardMessage);
  bindGlobal("rimDoForward", rimDoForward);
  bindGlobal("rimForward", rimForwardChoose);
  lifecycle?.add?.(() => {
    secretDirectPickerRoot?.removeEventListener?.("click", handleSecretDirectPickerClick);
    secretDirectPickerRoot?.removeEventListener?.("keydown", handleSecretDirectPickerKeydown);
    reportService.dispose();
    forwardMessages.dispose();
    for (const cleanup of globalCleanups.reverse()) cleanup();
  });
  logger?.info?.("composition.socialSurface.bound", {});
  return { directChat, reportService, forwardMessages };
}
export {
  bindSocialSurface
};

