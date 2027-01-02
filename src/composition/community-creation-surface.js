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
      win.closeModal?.();
      if (typeof win.rimOpenGroupDirectory === "function") void win.rimOpenGroupDirectory();
      else safeNotify("\u041A\u0430\u0442\u0430\u043B\u043E\u0433 \u0433\u0440\u0443\u043F\u043F \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
      return;
    }
    const secretDirect = target?.closest?.("[data-rim-community-secret-direct]");
    if (secretDirect && modalRoot?.contains?.(secretDirect)) {
      event.preventDefault();
      win.closeModal?.();
      void win.newSecretDirectChat?.();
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

##[error]Process completed with exit code 1.
##[group]Run node scripts/sync-typescript-runtime.mjs
[36;1mnode scripts/sync-typescript-runtime.mjs[0m
shell: /usr/bin/bash -e {0}
##[endgroup]
[typescript-runtime] Generated src/security/e2e/e2e-timeline-adapter.js from src/security/e2e/e2e-timeline-adapter.ts
[typescript-runtime] Generated src/security/e2e/scope-policy.js from src/security/e2e/scope-policy.ts
[typescript-runtime] Generated src/security/e2e/protocol-provider.js from src/security/e2e/protocol-provider.ts
[typescript-runtime] Generated src/security/e2e/media-crypto.js from src/security/e2e/media-crypto.ts
[typescript-runtime] Generated src/security/e2e/e2e-diagnostics-reporter.js from src/security/e2e/e2e-diagnostics-reporter.ts
[typescript-runtime] Generated src/infrastructure/supabase/e2e-scope-repository.js from src/infrastructure/supabase/e2e-scope-repository.ts
[typescript-runtime] Generated src/infrastructure/supabase/e2e-device-repository.js from src/infrastructure/supabase/e2e-device-repository.ts
[typescript-runtime] Generated src/features/android-music-bridge.js from src/features/android-music-bridge.ts
[typescript-runtime] Generated src/features/music-provider-registry.js from src/features/music-provider-registry.ts
[typescript-runtime] Generated src/features/music-media-converter.js from src/features/music-media-converter.ts
[typescript-runtime] Generated src/features/audius-catalog.js from src/features/audius-catalog.ts
[typescript-runtime] Generated src/features/youtube-music-catalog.js from src/features/youtube-music-catalog.ts
[typescript-runtime] Generated src/features/musicbrainz-metadata-catalog.js from src/features/musicbrainz-metadata-catalog.ts
[typescript-runtime] Generated src/application/rim-mcp-oauth-bridge.js from src/application/rim-mcp-oauth-bridge.ts
[typescript-runtime] Generated src/core/container.js from src/core/container.ts
[typescript-runtime] Generated src/core/errors.js from src/core/errors.ts
[typescript-runtime] Generated src/core/config.js from src/core/config.ts
[typescript-runtime] Generated src/core/auth-state-subscription.js from src/core/auth-state-subscription.ts
[typescript-runtime] Generated src/core/health.js from src/core/health.ts
[typescript-runtime] Generated src/core/html.js from src/core/html.ts
[typescript-runtime] Generated src/core/result.js from src/core/result.ts
[typescript-runtime] Generated src/core/disposable-scope.js from src/core/disposable-scope.ts
[typescript-runtime] Generated src/core/logger.js from src/core/logger.ts
[typescript-runtime] Generated src/core/global-lease.js from src/core/global-lease.ts
[typescript-runtime] Generated src/domain/auth-credentials.js from src/domain/auth-credentials.ts
[typescript-runtime] Generated src/domain/username.js from src/domain/username.ts
[typescript-runtime] Generated src/domain/recovery-phrase.js from src/domain/recovery-phrase.ts
[typescript-runtime] Generated src/domain/currency.js from src/domain/currency.ts
[typescript-runtime] Generated src/domain/banking.js from src/domain/banking.ts
[typescript-runtime] Generated src/domain/banking-operations.js from src/domain/banking-operations.ts
[typescript-runtime] Generated src/domain/exchange-order-book.js from src/domain/exchange-order-book.ts
[typescript-runtime] Generated src/domain/ledger.js from src/domain/ledger.ts
[typescript-runtime] Generated src/domain/financial-account.js from src/domain/financial-account.ts
[typescript-runtime] Generated src/core/event-bus.js from src/core/event-bus.ts
[typescript-runtime] Generated src/domain/message.js from src/domain/message.ts
[typescript-runtime] Generated src/domain/outbox.js from src/domain/outbox.ts
[typescript-runtime] Generated src/application/message-outbox-service.js from src/application/message-outbox-service.ts
[typescript-runtime] Generated src/application/offline-message-cache.js from src/application/offline-message-cache.ts
[typescript-runtime] Generated src/application/message-command-service.js from src/application/message-command-service.ts
[typescript-runtime] Generated src/application/message-send-queue-service.js from src/application/message-send-queue-service.ts
[typescript-runtime] Generated src/application/e2e-message-outbox-service.js from src/application/e2e-message-outbox-service.ts
[typescript-runtime] Generated src/application/message-search-controller.js from src/application/message-search-controller.ts
[typescript-runtime] Generated src/application/message-timeline-controller.js from src/application/message-timeline-controller.ts
[typescript-runtime] Generated src/application/forward-message-service.js from src/application/forward-message-service.ts
[typescript-runtime] Generated src/application/pinned-messages-controller.js from src/application/pinned-messages-controller.ts
[typescript-runtime] Generated src/application/read-receipt-controller.js from src/application/read-receipt-controller.ts
[typescript-runtime] Generated src/application/typing-presence-controller.js from src/application/typing-presence-controller.ts
[typescript-runtime] Generated src/application/conversation-open-service.js from src/application/conversation-open-service.ts
[typescript-runtime] Generated src/application/conversation-list-controller.js from src/application/conversation-list-controller.ts
[typescript-runtime] Generated src/application/conversation-state-controller.js from src/application/conversation-state-controller.ts
[typescript-runtime] Generated src/application/message-list-renderer.js from src/application/message-list-renderer.ts
[typescript-runtime] Generated src/application/message-decorations-controller.js from src/application/message-decorations-controller.ts
[typescript-runtime] Generated src/application/voice-message-controller.js from src/application/voice-message-controller.ts
[typescript-runtime] Generated src/application/conversation-shell-controller.js from src/application/conversation-shell-controller.ts
[typescript-runtime] Generated src/application/own-presence-controller.js from src/application/own-presence-controller.ts
[typescript-runtime] Generated src/application/connection-status-controller.js from src/application/connection-status-controller.ts
[typescript-runtime] Generated src/application/peer-avatar-service.js from src/application/peer-avatar-service.ts
[typescript-runtime] Generated src/application/paint-direct-peer-header.js from src/application/paint-direct-peer-header.ts
[typescript-runtime] Generated src/application/resolve-chat-header.js from src/application/resolve-chat-header.ts
[typescript-runtime] Generated src/application/legacy-entrypoint-registry.js from src/application/legacy-entrypoint-registry.ts
[typescript-runtime] Generated src/application/financial-recipient-resolver.js from src/application/financial-recipient-resolver.ts
[typescript-runtime] Generated src/application/shell-page-controller.js from src/application/shell-page-controller.ts
[typescript-runtime] Generated src/application/community-creation-service.js from src/application/community-creation-service.ts
[typescript-runtime] Generated src/application/feed-post-command-service.js from src/application/feed-post-command-service.ts
[typescript-runtime] Generated src/application/appearance-preferences-service.js from src/application/appearance-preferences-service.ts
[typescript-runtime] Generated src/application/block-list-service.js from src/application/block-list-service.ts
[typescript-runtime] Generated src/application/notification-preferences-service.js from src/application/notification-preferences-service.ts
[typescript-runtime] Generated src/application/privacy-settings-service.js from src/application/privacy-settings-service.ts
[typescript-runtime] Generated src/application/member-card-controller.js from src/application/member-card-controller.ts
[typescript-runtime] Generated src/application/navigation-section-controller.js from src/application/navigation-section-controller.ts
[typescript-runtime] Generated src/application/reply-target-controller.js from src/application/reply-target-controller.ts
[typescript-runtime] Generated src/application/profile-realtime-controller.js from src/application/profile-realtime-controller.ts
[typescript-runtime] Generated src/application/avatar-image-processor.js from src/application/avatar-image-processor.ts
[typescript-runtime] Generated src/application/session-lifecycle-service.js from src/application/session-lifecycle-service.ts
[typescript-runtime] Generated src/application/auth-form-controller.js from src/application/auth-form-controller.ts
[typescript-runtime] Generated src/application/auth-entrypoint.js from src/application/auth-entrypoint.ts
[typescript-runtime] Generated src/application/telegram-auth-service.js from src/application/telegram-auth-service.ts
[typescript-runtime] Generated src/application/direct-chat-service.js from src/application/direct-chat-service.ts
[typescript-runtime] Generated src/application/compose-chat-service.js from src/application/compose-chat-service.ts
[typescript-runtime] Generated src/application/report-service.js from src/application/report-service.ts
[typescript-runtime] Generated src/application/recovery-codes-service.js from src/application/recovery-codes-service.ts
[typescript-runtime] Generated src/application/channel-feed-formatters.js from src/application/channel-feed-formatters.ts
[typescript-runtime] Generated src/application/channel-settings-renderer.js from src/application/channel-settings-renderer.ts
[typescript-runtime] Generated src/application/channel-settings-controller.js from src/application/channel-settings-controller.ts
[typescript-runtime] Generated src/application/channel-feed-input-policy.js from src/application/channel-feed-input-policy.ts
[typescript-runtime] Generated src/application/channel-tab-policy.js from src/application/channel-tab-policy.ts
[typescript-runtime] Generated src/application/channel-plaintext-policy.js from src/application/channel-plaintext-policy.ts
[typescript-runtime] Generated src/application/channel-feed-render-utils.js from src/application/channel-feed-render-utils.ts
[typescript-runtime] Generated src/application/channel-media-renderer.js from src/application/channel-media-renderer.ts
[typescript-runtime] Generated src/application/channel-publication-renderer.js from src/application/channel-publication-renderer.ts
[typescript-runtime] Generated src/application/channel-create-controller.js from src/application/channel-create-controller.ts
[typescript-runtime] Generated src/application/viewport-controller.js from src/application/viewport-controller.ts
[typescript-runtime] Generated src/application/conversation-navigation-controller.js from src/application/conversation-navigation-controller.ts
[typescript-runtime] Generated src/application/conversation-open-coordinator.js from src/application/conversation-open-coordinator.ts
[typescript-runtime] Generated src/application/tabbar-controller.js from src/application/tabbar-controller.ts
[typescript-runtime] Generated src/application/profile-controller.js from src/application/profile-controller.ts
[typescript-runtime] Generated src/application/profile-controller-runtime.js from src/application/profile-controller-runtime.ts
[typescript-runtime] Generated src/application/app-bootstrap-controller.js from src/application/app-bootstrap-controller.ts
[typescript-runtime] Generated src/application/app-bootstrap-controller-runtime.js from src/application/app-bootstrap-controller-runtime.ts
[typescript-runtime] Generated src/application/device-lock-service.js from src/application/device-lock-service.ts
[typescript-runtime] Generated src/application/device-lock-service-runtime.js from src/application/device-lock-service-runtime.ts
[typescript-runtime] Generated src/application/search-controller.js from src/application/search-controller.ts
[typescript-runtime] Generated src/application/search-controller-runtime.js from src/application/search-controller-runtime.ts
[typescript-runtime] Generated src/application/channel-command-service.js from src/application/channel-command-service.ts
[typescript-runtime] Generated src/application/channel-directory-controller.js from src/application/channel-directory-controller.ts
[typescript-runtime] Generated src/application/financial-core-service.js from src/application/financial-core-service.ts
[typescript-runtime] Generated src/domain/delivery.js from src/domain/delivery.ts
[typescript-runtime] Generated src/domain/connection.js from src/domain/connection.ts
[typescript-runtime] Generated src/domain/conversation.js from src/domain/conversation.ts
[typescript-runtime] Generated src/domain/channel.js from src/domain/channel.ts
[typescript-runtime] Generated src/domain/membership.js from src/domain/membership.ts
[typescript-runtime] Generated src/infrastructure/supabase/message-repository.js from src/infrastructure/supabase/message-repository.ts
[typescript-runtime] Generated src/infrastructure/supabase/conversation-repository.js from src/infrastructure/supabase/conversation-repository.ts
[typescript-runtime] Generated src/domain/send-policy.js from src/domain/send-policy.ts
[typescript-runtime] Generated src/domain/money.js from src/domain/money.ts
[typescript-runtime] Generated src/domain/music-track.js from src/domain/music-track.ts
[typescript-runtime] Generated src/domain/music-statistics.js from src/domain/music-statistics.ts
[typescript-runtime] Generated src/domain/marketplace-product.js from src/domain/marketplace-product.ts
[typescript-runtime] Generated src/domain/username-marketplace.js from src/domain/username-marketplace.ts
[typescript-runtime] Generated src/domain/central-bank-policy.js from src/domain/central-bank-policy.ts
[typescript-runtime] Generated src/application/central-bank-policy-service.js from src/application/central-bank-policy-service.ts
[typescript-runtime] Generated src/infrastructure/supabase/central-bank-policy-repository.js from src/infrastructure/supabase/central-bank-policy-repository.ts
[typescript-runtime] Generated src/application/banking-service.js from src/application/banking-service.ts
[typescript-runtime] Generated src/infrastructure/supabase/banking-repository.js from src/infrastructure/supabase/banking-repository.ts
[typescript-runtime] Generated src/application/username-market-service.js from src/application/username-market-service.ts
[typescript-runtime] Generated src/infrastructure/supabase/username-market-repository.js from src/infrastructure/supabase/username-market-repository.ts
[typescript-runtime] Generated src/application/marketplace-service.js from src/application/marketplace-service.ts
[typescript-runtime] Generated src/infrastructure/supabase/marketplace-repository.js from src/infrastructure/supabase/marketplace-repository.ts
[typescript-runtime] Generated src/domain/channel-securities.js from src/domain/channel-securities.ts
[typescript-runtime] Generated src/application/channel-securities-service.js from src/application/channel-securities-service.ts
[typescript-runtime] Generated src/infrastructure/supabase/channel-securities-repository.js from src/infrastructure/supabase/channel-securities-repository.ts
[typescript-runtime] Generated src/infrastructure/supabase/financial-ledger-repository.js from src/infrastructure/supabase/financial-ledger-repository.ts
[typescript-runtime] Generated src/application/zladen-bot-service.js from src/application/zladen-bot-service.ts
[typescript-runtime] Generated src/infrastructure/supabase/group-directory-repository.js from src/infrastructure/supabase/group-directory-repository.ts
[typescript-runtime] Generated src/application/group-directory-controller.js from src/application/group-directory-controller.ts
[typescript-runtime] Generated src/application/group-command-service.js from src/application/group-command-service.ts
[typescript-runtime] Generated src/application/group-settings-controller.js from src/application/group-settings-controller.ts
[typescript-runtime] Generated src/application/imperial-cabinet-controller.js from src/application/imperial-cabinet-controller.ts
[typescript-runtime] Generated src/application/imperial-session-controller.js from src/application/imperial-session-controller.ts
[typescript-runtime] Generated src/application/zladen-settings-controller.js from src/application/zladen-settings-controller.ts
[typescript-runtime] Generated src/application/admin-command-service.js from src/application/admin-command-service.ts
[typescript-runtime] Generated src/application/imperial-features-controller.js from src/application/imperial-features-controller.ts
[typescript-runtime] Generated src/application/calls-placeholder-controller.js from src/application/calls-placeholder-controller.ts
[typescript-runtime] Generated src/application/shell-modal-controller.js from src/application/shell-modal-controller.ts
[typescript-runtime] Generated src/application/zladen-group-console-controller.js from src/application/zladen-group-console-controller.ts
[typescript-runtime] Generated src/application/bot-platform-controller.js from src/application/bot-platform-controller.ts
[typescript-runtime] Generated src/application/navigation-pages-controller.js from src/application/navigation-pages-controller.ts
[typescript-runtime] Generated src/application/settings-shell-controller.js from src/application/settings-shell-controller.ts
[typescript-runtime] Generated src/infrastructure/supabase/profile-repository.js from src/infrastructure/supabase/profile-repository.ts
[typescript-runtime] Generated src/infrastructure/supabase/group-repository.js from src/infrastructure/supabase/group-repository.ts
[typescript-runtime] Generated src/application/chat-info-controller.js from src/application/chat-info-controller.ts
[typescript-runtime] Generated src/application/mcp-connection-service.js from src/application/mcp-connection-service.ts
[typescript-runtime] Generated src/application/mcp-connection-controller.js from src/application/mcp-connection-controller.ts
[typescript-runtime] Generated src/infrastructure/supabase/channel-repository.js from src/infrastructure/supabase/channel-repository.ts
[typescript-runtime] Generated src/infrastructure/supabase/channel-settings-repository.js from src/infrastructure/supabase/channel-settings-repository.ts
[typescript-runtime] Generated src/infrastructure/supabase/channel-profile-details.js from src/infrastructure/supabase/channel-profile-details.ts
[typescript-runtime] Generated src/infrastructure/supabase/channel-feed-enrichment.js from src/infrastructure/supabase/channel-feed-enrichment.ts
[typescript-runtime] Generated src/infrastructure/supabase/channel-admin-read-model.js from src/infrastructure/supabase/channel-admin-read-model.ts
[typescript-runtime] Generated src/infrastructure/supabase/channel-comments-read-model.js from src/infrastructure/supabase/channel-comments-read-model.ts
[typescript-runtime] Generated src/infrastructure/supabase/channel-scheduled-posts.js from src/infrastructure/supabase/channel-scheduled-posts.ts
[typescript-runtime] Generated src/infrastructure/supabase/channel-posts-search-read-model.js from src/infrastructure/supabase/channel-posts-search-read-model.ts
[typescript-runtime] Generated src/infrastructure/supabase/channel-feed-repository.js from src/infrastructure/supabase/channel-feed-repository.ts
[typescript-runtime] Generated src/compatibility/legacy-bridge.js from src/compatibility/legacy-bridge.ts
[typescript-runtime] Generated src/security/e2e/e2e-lab-marker.js from src/security/e2e/e2e-lab-marker.ts
[typescript-runtime] Generated src/application/composer-chrome-controller.js from src/application/composer-chrome-controller.ts
[typescript-runtime] Generated src/application/channel-directory-controller-runtime.js from src/application/channel-directory-controller-runtime.ts
[typescript-runtime] Generated src/composition/chat-audience.js from src/composition/chat-audience.ts
[typescript-runtime] Generated src/application/report-service-runtime.js from src/application/report-service-runtime.ts
[typescript-runtime] Generated src/application/recovery-codes-service-runtime.js from src/application/recovery-codes-service-runtime.ts
[typescript-runtime] Generated src/composition/feed-surface.js from src/composition/feed-surface.ts
[typescript-runtime] Generated src/composition/legacy-entrypoint-surface.js from src/composition/legacy-entrypoint-surface.ts
[typescript-runtime] Generated src/composition/conversation-session-surface.js from src/composition/conversation-session-surface.ts
[typescript-runtime] Generated src/composition/chat-runtime-surface.js from src/composition/chat-runtime-surface.ts
[typescript-runtime] Generated src/composition/channels-surface.js from src/composition/channels-surface.ts
[typescript-runtime] Generated src/composition/groups-surface.js from src/composition/groups-surface.ts
[typescript-runtime] Generated src/composition/conversation-open-surface.js from src/composition/conversation-open-surface.ts
