import { CommunityCreationService } from "../application/community-creation-service.js";
function bindCommunityCreationSurface({
  client,
  groupCommands,
  channelCommands,
  notify = () => {
  },
  logger = null,
  container,
  lifecycle,
  documentRef = globalThis.document,
  windowRef = globalThis.window
} = {}) {
  const win = windowRef ?? {};
  const doc = documentRef;
  const getElement = (id) => doc?.getElementById?.(id);
  const modalRoot = getElement("modalRoot");
  const safeLog = (level, event, details = {}) => {
    try {
      logger?.[level]?.(event, details);
    } catch {
    }
  };
  const safeNotify = (message) => {
    try {
      notify(message);
    } catch (error) {
      safeLog("warn", "community.create.notify_failed", { message: error instanceof Error ? error.message : String(error) });
    }
  };
  const runExternalAction = (action, actionName, unavailableMessage) => {
    try {
      win.closeModal?.();
    } catch (error) {
      safeLog("warn", "community.create.modal_close_failed", {
        action: actionName,
        message: error instanceof Error ? error.message : String(error)
      });
    }
    if (!action) {
      safeNotify(unavailableMessage);
      return;
    }
    void Promise.resolve().then(action).catch((error) => {
      safeLog("warn", "community.create.external_action_failed", {
        action: actionName,
        message: error instanceof Error ? error.message : String(error)
      });
      safeNotify(unavailableMessage);
    });
  };

  const service = new CommunityCreationService({ groupCommands, channelCommands });
  let submitting = false;
  container?.value?.("communityCreation", service);
  const renderKind = () => {
    const kind = getElement("rimCommunityKind")?.value || "group", group = kind === "group";
    const groupFields = getElement("rimCommunityGroupFields"), channelFields = getElement("rimCommunityChannelFields");
    if (groupFields) groupFields.hidden = !group;
    if (channelFields) channelFields.hidden = group;
    const title = getElement("rimCommunityTitle");
    if (title) {
      title.placeholder = group ? "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0433\u0440\u0443\u043F\u043F\u044B" : "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u043A\u0430\u043D\u0430\u043B\u0430";
      title.maxLength = group ? 60 : 80;
    }
    const heading = getElement("rimCommunityHeading");
    if (heading) heading.textContent = group ? "\u041D\u043E\u0432\u0430\u044F \u0433\u0440\u0443\u043F\u043F\u0430" : "\u041D\u043E\u0432\u044B\u0439 \u043A\u0430\u043D\u0430\u043B";
    const button = getElement("rimCommunitySubmit");
    if (button) button.textContent = group ? "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0433\u0440\u0443\u043F\u043F\u0443" : "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u043A\u0430\u043D\u0430\u043B";
  };
  const renderVisibility = () => {
    const visibility = getElement("rimCommunityVisibility")?.value || "private";
    const hint = getElement("rimCommunityVisibilityHint");
    const hints = {
      public: "\u041E\u0431\u044A\u0435\u043A\u0442 \u0432\u0438\u0434\u0435\u043D \u0432 \u043A\u0430\u0442\u0430\u043B\u043E\u0433\u0435 \u0438 \u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u0434\u043B\u044F \u043F\u043E\u0438\u0441\u043A\u0430.",
      private: "\u041E\u0431\u044A\u0435\u043A\u0442 \u0437\u0430\u043A\u0440\u044B\u0442 \u043E\u0442 \u043F\u0443\u0431\u043B\u0438\u0447\u043D\u043E\u0433\u043E \u043A\u0430\u0442\u0430\u043B\u043E\u0433\u0430. \u0414\u043E\u0441\u0442\u0443\u043F \u0432\u044B\u0434\u0430\u0451\u0442\u0441\u044F \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430\u043C \u0438\u043B\u0438 \u043F\u043E \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044E.",
      secret: "\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0440\u0435\u0436\u0438\u043C: \u0437\u0430\u043A\u0440\u044B\u0442\u044B\u0439 \u0434\u043E\u0441\u0442\u0443\u043F \u0438 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E\u0435 \u0441\u043A\u0432\u043E\u0437\u043D\u043E\u0435 \u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435 E2E \u0441 \u043C\u043E\u043C\u0435\u043D\u0442\u0430 \u0441\u043E\u0437\u0434\u0430\u043D\u0438\u044F."
    };
    if (hint) hint.textContent = hints[visibility] || hints.private;
    const bot = getElement("rimCommunityAddZladen");
    if (bot && visibility === "secret") {
      bot.checked = false;
      bot.disabled = true;
    } else if (bot) bot.disabled = false;
  };
  const open = (kind = "group") => {
    if (typeof win?.showModal !== "function") {
      safeNotify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u0444\u043E\u0440\u043C\u0443: \u043C\u043E\u0434\u0443\u043B\u044C \u043E\u043A\u043E\u043D \u0435\u0449\u0451 \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D.");
      return false;
    }
    const initialKind = kind === "channel" ? "channel" : "group";
    const shown = win.showModal(
      '<section class="rim-community-create" aria-labelledby="rimCommunityHeading"><div class="rim-community-create-kicker">\u0421\u041E\u0417\u0414\u0410\u041D\u0418\u0415 \u0421\u041E\u041E\u0411\u0429\u0415\u0421\u0422\u0412\u0410</div><button class="action-btn rim-community-directory-open" type="button" data-rim-community-directory>\u041D\u0430\u0439\u0442\u0438 \u043F\u0443\u0431\u043B\u0438\u0447\u043D\u0443\u044E \u0433\u0440\u0443\u043F\u043F\u0443</button><h2 class="modal-title" id="rimCommunityHeading">' + (initialKind === "group" ? "\u041D\u043E\u0432\u0430\u044F \u0433\u0440\u0443\u043F\u043F\u0430" : "\u041D\u043E\u0432\u044B\u0439 \u043A\u0430\u043D\u0430\u043B") + '</h2><button class="action-btn" type="button" style="width:100%;margin-bottom:12px" data-rim-community-secret-direct>\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442 \u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u043C</button><p class="feature-small">\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u043B\u0438\u0447\u043D\u044B\u0439 \u0447\u0430\u0442 \u0441\u043E\u0437\u0434\u0430\u0451\u0442\u0441\u044F \u0441\u0440\u0430\u0437\u0443 \u0443 \u043E\u0431\u043E\u0438\u0445 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432, \u0431\u0435\u0437 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u044F \u0441\u043E\u0431\u0435\u0441\u0435\u0434\u043D\u0438\u043A\u0430.</p><label class="field-label" for="rimCommunityKind">\u0427\u0442\u043E \u0441\u043E\u0437\u0434\u0430\u0451\u043C</label><select class="field rim-community-select" id="rimCommunityKind"><option value="group" ' + (initialKind === "group" ? "selected" : "") + '>\u0413\u0440\u0443\u043F\u043F\u0430</option><option value="channel" ' + (initialKind === "channel" ? "selected" : "") + '>\u041A\u0430\u043D\u0430\u043B</option></select><label class="field-label" for="rimCommunityVisibility">\u0422\u0438\u043F \u0434\u043E\u0441\u0442\u0443\u043F\u0430</label><select class="field rim-community-select" id="rimCommunityVisibility"><option value="public">\u041F\u0443\u0431\u043B\u0438\u0447\u043D\u044B\u0439</option><option value="private" selected>\u0427\u0430\u0441\u0442\u043D\u044B\u0439</option><option value="secret">\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \xB7 E2E</option></select><p class="rim-community-visibility-hint" id="rimCommunityVisibilityHint">\u041E\u0431\u044A\u0435\u043A\u0442 \u0437\u0430\u043A\u0440\u044B\u0442 \u043E\u0442 \u043F\u0443\u0431\u043B\u0438\u0447\u043D\u043E\u0433\u043E \u043A\u0430\u0442\u0430\u043B\u043E\u0433\u0430. \u0414\u043E\u0441\u0442\u0443\u043F \u0432\u044B\u0434\u0430\u0451\u0442\u0441\u044F \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430\u043C \u0438\u043B\u0438 \u043F\u043E \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044E.</p><label class="field-label" for="rimCommunityTitle">\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435</label><input class="field" id="rimCommunityTitle" maxlength="' + (initialKind === "group" ? "60" : "80") + '" placeholder="' + (initialKind === "group" ? "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0433\u0440\u0443\u043F\u043F\u044B" : "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u043A\u0430\u043D\u0430\u043B\u0430") + '" autocomplete="off" required><div id="rimCommunityGroupFields" ' + (initialKind === "group" ? "" : "hidden") + '><label class="field-label" for="rimCommunityMembers">\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438 \u043F\u043E username (\u0447\u0435\u0440\u0435\u0437 \u0437\u0430\u043F\u044F\u0442\u0443\u044E, \u043D\u0435\u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E)</label><input class="field" id="rimCommunityMembers" maxlength="1200" placeholder="username1, username2" autocomplete="off"><label class="rim-community-zladen"><input id="rimCommunityAddZladen" type="checkbox" checked> \u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0417\u043B\u044B\u0434\u044E \u0432 \u0433\u0440\u0443\u043F\u043F\u0443</label></div><div id="rimCommunityChannelFields" ' + (initialKind === "channel" ? "" : "hidden") + '><label class="field-label" for="rimCommunityDescription">\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435 \u043A\u0430\u043D\u0430\u043B\u0430</label><textarea class="field" id="rimCommunityDescription" maxlength="1000" rows="3" placeholder="\u041E \u0447\u0451\u043C \u044D\u0442\u043E\u0442 \u043A\u0430\u043D\u0430\u043B?"></textarea><label class="field-label" for="rimCommunityUsername">\u0410\u0434\u0440\u0435\u0441 \u043A\u0430\u043D\u0430\u043B\u0430 (\u043D\u0435\u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E)</label><input class="field" id="rimCommunityUsername" maxlength="32" placeholder="channel_name" autocomplete="off"></div><label class="field-label" for="rimCommunityAvatar">\u0410\u0432\u0430\u0442\u0430\u0440 (\u043D\u0435\u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E, \u0434\u043E 3 \u041C\u0411)</label><input class="field" id="rimCommunityAvatar" type="file" accept="image/jpeg,image/png,image/webp,image/gif"><div class="rim-community-create-actions"><button class="action-btn" type="button" data-rim-community-cancel>\u041E\u0442\u043C\u0435\u043D\u0430</button><button class="primary-btn rim-community-submit" type="button" id="rimCommunitySubmit" data-rim-community-submit>' + (initialKind === "group" ? "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0433\u0440\u0443\u043F\u043F\u0443" : "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u043A\u0430\u043D\u0430\u043B") + "</button></div></section>"
    );
    if (shown === false) {
      safeNotify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u043E\u043A\u043D\u043E \u0441\u043E\u0437\u0434\u0430\u043D\u0438\u044F: \u043A\u043E\u043D\u0442\u0435\u0439\u043D\u0435\u0440 \u0434\u0438\u0430\u043B\u043E\u0433\u043E\u0432 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
      return false;
    }
    renderKind();
    renderVisibility();
    return true;
  };
  const submit = async () => {
    const kind = getElement("rimCommunityKind")?.value || "group";
    const visibility = getElement("rimCommunityVisibility")?.value || "private";
    const title = getElement("rimCommunityTitle")?.value || "";
    const memberUsernames = String(getElement("rimCommunityMembers")?.value || "").split(",").map((value) => value.trim()).filter(Boolean);
    let zladenWarning = false;
    if (kind === "group" && visibility !== "secret" && getElement("rimCommunityAddZladen")?.checked) {
      try {
        const profile = await container?.get?.("zladenBot")?.getPublicProfile?.();
        const username = profile?.ok ? profile.value?.username : null;
        if (username && client) {
          const lookup = await client.from("profiles").select("id").eq("username", username).maybeSingle();
          if (!lookup.error && lookup.data?.id) memberUsernames.push(username);
          else zladenWarning = true;
        } else zladenWarning = true;
      } catch (error) {
        safeLog("warn", "community.create.zladen_lookup_failed", { message: error instanceof Error ? error.message : String(error) });
        zladenWarning = true;
      }
    }
    const result = await service.create({
      kind,
      visibility,
      title,
      memberUsernames,
      description: getElement("rimCommunityDescription")?.value || "",
      username: getElement("rimCommunityUsername")?.value || null,
      avatarFile: getElement("rimCommunityAvatar")?.files?.[0] || null
    });
    if (!result?.ok) {
      const message = result?.error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u0441\u0442\u0432\u043E.";
      safeLog("warn", "community.create.failed", { kind, visibility, message });
      safeNotify(message);
      return result;
    }
    if (visibility === "secret") safeNotify(kind === "group" ? "\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u0430\u044F \u0433\u0440\u0443\u043F\u043F\u0430 \u0441\u043E\u0437\u0434\u0430\u043D\u0430. E2E-\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E." : "\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u043A\u0430\u043D\u0430\u043B \u0441\u043E\u0437\u0434\u0430\u043D. E2E-\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E.");
    else safeNotify((kind === "group" ? "\u0413\u0440\u0443\u043F\u043F\u0430" : "\u041A\u0430\u043D\u0430\u043B") + " \u0441\u043E\u0437\u0434\u0430\u043D" + (kind === "group" ? "\u0430." : "."));
    if (zladenWarning) safeNotify("\u0421\u043E\u043E\u0431\u0449\u0435\u0441\u0442\u0432\u043E \u0441\u043E\u0437\u0434\u0430\u043D\u043E, \u043D\u043E \u043F\u0440\u043E\u0444\u0438\u043B\u044C \u0417\u043B\u044B\u0434\u0438 \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0434\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0438.");
    return result;
  };
  const runSubmit = (button = null) => {
    if (submitting) return Promise.resolve(null);
    submitting = true;
    const target = button || getElement("rimCommunitySubmit");
    const previousText = target?.textContent;
    if (target) {
      target.disabled = true;
      target.setAttribute?.("aria-busy", "true");
      target.textContent = "\u0421\u043E\u0437\u0434\u0430\u0451\u043C\u2026";
    }
    return Promise.resolve().then(submit).catch((error) => {
      const message = error instanceof Error ? error.message : String(error ?? "");
      safeLog("error", "community.create.unhandled", { message });
      safeNotify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u0441\u0442\u0432\u043E: " + message);
      return { ok: false, error };
    }).finally(() => {
      submitting = false;
      try {
        if (target?.isConnected) {
          target.disabled = false;
          target.removeAttribute?.("aria-busy");
          target.textContent = previousText ?? "";
        }
      } catch (error) {
        safeLog("warn", "community.create.button_cleanup_failed", { message: error instanceof Error ? error.message : String(error) });
      }
    });
  };
  const onClick = (event) => {
    const target = event.target;
    const directory = target?.closest?.("[data-rim-community-directory]");
    if (directory && modalRoot?.contains?.(directory)) {
      event.preventDefault();
      runExternalAction(
        typeof win.rimOpenGroupDirectory === "function" ? () => win.rimOpenGroupDirectory?.() : void 0,
        "open_group_directory",
        "\u041a\u0430\u0442\u0430\u043b\u043e\u0433 \u0433\u0440\u0443\u043f\u043f \u0432\u0440\u0435\u043c\u0435\u043d\u043d\u043e \u043d\u0435\u0434\u043e\u0441\u0442\u0443\u043f\u0435\u043d."
      );
      return;
    }
    const secretDirect = target?.closest?.("[data-rim-community-secret-direct]");
    if (secretDirect && modalRoot?.contains?.(secretDirect)) {
      event.preventDefault();
      runExternalAction(
        typeof win.newSecretDirectChat === "function" ? () => win.newSecretDirectChat?.() : void 0,
        "new_secret_direct_chat",
        "\\u0421\\u043e\\u0437\\u0434\\u0430\\u043d\\u0438\\u0435 \\u0441\\u0435\\u043a\\u0440\\u0435\\u0442\\u043d\\u043e\\u0433\\u043e \\u0447\\u0430\\u0442\\u0430 \\u0432\\u0440\\u0435\\u043c\\u0435\\u043d\\u043d\\u043e \\u043d\\u0435\\u0434\\u043e\\u0441\\u0442\\u0443\\u043f\\u043d\\u043e."
      );
      return;
    }
    const cancel = target?.closest?.("[data-rim-community-cancel]");
    if (cancel && modalRoot?.contains?.(cancel)) {
      event.preventDefault();
      win.closeModal?.();
      return;
    }
    const button = target?.closest?.("[data-rim-community-submit]");
    if (!button || !modalRoot?.contains?.(button) || submitting) return;
    event.preventDefault();
    void runSubmit(button);
  };
  const onChange = (event) => {
    const target = event.target;
    if (target?.id === "rimCommunityKind") renderKind();
    if (target?.id === "rimCommunityVisibility") renderVisibility();
  };
  modalRoot?.addEventListener?.("click", onClick);
  modalRoot?.addEventListener?.("change", onChange);
  const routes = [
    ["rimOpenCommunityCreate", open],
    ["newGroupChat", () => open("group")],
    ["createChannel", () => open("channel")],
    ["rimCreateCommunity", () => runSubmit()]
  ];
  const previousRoutes = /* @__PURE__ */ new Map();
  for (const [key, handler] of routes) {
    previousRoutes.set(key, win[key]);
    win[key] = handler;
  }
  lifecycle?.add?.(() => {
    modalRoot?.removeEventListener?.("click", onClick);
    modalRoot?.removeEventListener?.("change", onChange);
    for (const [key, handler] of [...routes].reverse()) {
      if (win[key] !== handler) continue;
      const previous = previousRoutes.get(key);
      if (previous === void 0) delete win[key];
      else win[key] = previous;
    }
  });
  safeLog("info", "composition.communityCreation.bound", {});
  return { service, open };
}
export {
  bindCommunityCreationSurface
};
