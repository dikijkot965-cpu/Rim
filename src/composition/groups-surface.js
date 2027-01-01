import {
  GroupCommandService
} from "../application/group-command-service.js";
import {
  GroupSettingsController
} from "../application/group-settings-controller.js";
import {
  GroupDirectoryController
} from "../application/group-directory-controller.js";
import {
  ZladenGroupConsoleController
} from "../application/zladen-group-console-controller.js";
function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    return String(error.message ?? "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430");
  }
  return String(error ?? "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430");
}
function reportGroupCommand(result, { notify, logger }) {
  if (!result) return result;
  if (result.ok === false) {
    const message = errorMessage(result.error || "\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u0433\u0440\u0443\u043F\u043F\u044B \u043D\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0430.");
    safeNotify(message);
    try {
      logger?.warn?.("group.command.failed", { message });
    } catch {
    }
  }
  return result;
}
const routeOwners = /* @__PURE__ */ new WeakMap();
function installRoute(win, key, handler) {
  const routes = win;
  let owners = routeOwners.get(win);
  if (!owners) {
    owners = /* @__PURE__ */ new Map();
    routeOwners.set(win, owners);
  }
  const registeredParent = owners.get(key) || null;
  const parent = registeredParent?.active && routes[key] === registeredParent.handler ? registeredParent : null;
  const lease = { handler, previous: routes[key], parent, active: true };
  owners.set(key, lease);
  routes[key] = handler;
  return () => {
    if (!lease.active) return;
    lease.active = false;
    if (routes[key] !== handler) {
      if (owners?.get(key) === lease) owners.delete(key);
      if (owners?.size === 0) routeOwners.delete(win);
      return;
    }
    let cursor = lease.parent;
    let fallback = lease.previous;
    while (cursor) {
      fallback = cursor.previous;
      if (cursor.active) {
        fallback = cursor.handler;
        break;
      }
      cursor = cursor.parent;
    }
    if (fallback === void 0) delete routes[key];
    else routes[key] = fallback;
    let activeParent = lease.parent;
    while (activeParent && !activeParent.active) activeParent = activeParent.parent;
    if (owners?.get(key) === lease) {
      if (activeParent) owners.set(key, activeParent);
      else owners.delete(key);
    }
    if (owners?.size === 0) routeOwners.delete(win);
  };
}
const flagOwners = /* @__PURE__ */ new WeakMap();
function installFlag(win, key) {
  let owners = flagOwners.get(win);
  if (!owners) {
    owners = /* @__PURE__ */ new Map();
    flagOwners.set(win, owners);
  }
  const registeredParent = owners.get(key) || null;
  const parent = registeredParent?.active && win[key] === true ? registeredParent : null;
  const lease = { previous: win[key], parent, active: true };
  owners.set(key, lease);
  win[key] = true;
  return () => {
    if (!lease.active) return;
    lease.active = false;
    if (owners?.get(key) !== lease) return;
    if (win[key] !== true) {
      owners.delete(key);
      if (owners.size === 0) flagOwners.delete(win);
      return;
    }
    let cursor = lease.parent;
    let fallback = lease.previous;
    while (cursor) {
      fallback = cursor.previous;
      if (cursor.active) {
        fallback = true;
        break;
      }
      cursor = cursor.parent;
    }
    if (fallback === void 0) delete win[key];
    else win[key] = fallback;
    let activeParent = lease.parent;
    while (activeParent && !activeParent.active) activeParent = activeParent.parent;
    if (owners?.get(key) === lease) {
      if (activeParent) owners.set(key, activeParent);
      else owners.delete(key);
    }
    if (owners?.size === 0) flagOwners.delete(win);
  };
}
function bindGroupsSurface({
  client,
  getUser,
  getConversations,
  notify: safeNotify,
  logger = null,
  container,
  lifecycle = null,
  documentRef = globalThis.document,
  windowRef = globalThis.window
}) {
  const win = windowRef;
  const doc = documentRef;
  const safeNotify = (message) => {
    try {
      safeNotify(message);
    } catch (error) {
      try {
        logger?.warn?.("group.notify.failed", { message: errorMessage(error) });
      } catch {
      }
    }
  };
  const cleanups = [];
  let disposed = false;
  const route = (key, handler) => {
    cleanups.push(installRoute(win, key, handler));
  };
  const report = (result) => reportGroupCommand(result, { notify: safeNotify, logger });
  const groupSettings = new GroupSettingsController({
    repository: container.get("groupRepository"),
    getUser,
    documentRef: doc,
    windowRef: win,
    logger,
    notify
  });
  container.value("groupSettings", groupSettings);
  cleanups.push(installFlag(win, "__RIM_GROUP_SETTINGS_OWNED"));
  route("rimOpenGroupSettings", (id) => groupSettings.open(id));
  const zladenConsole = new ZladenGroupConsoleController({
    client,
    getUser,
    zladenService: container.get("zladenBot"),
    notify: safeNotify,
    documentRef: doc,
    windowRef: win,
    logger
  });
  container.value("zladenGroupConsole", zladenConsole);
  route("rimOpenZladenConsole", (id) => zladenConsole.open(id));
  const groupCommands = new GroupCommandService({
    client: client ?? void 0,
    getUser,
    getConversations,
    notify: safeNotify,
    closeModal: () => {
      win.closeModal?.();
    },
    afterCreate: async (id) => {
      await win.loadConversations?.();
      if (id) await win.openConversation?.(id);
    },
    reopenSettings: async (id) => {
      await win.rimOpenGroupSettings?.(id);
    },
    openConversation: async (id) => {
      await win.openConversation?.(id);
    },
    reloadConversations: async () => {
      await win.loadConversations?.();
    },
    logger
  });
  container.value("groupCommands", groupCommands);
  cleanups.push(installFlag(win, "__RIM_GROUP_COMMANDS_OWNED"));
  const groupDirectory = new GroupDirectoryController({
    repository: container.get("groupDirectoryRepository"),
    groupCommands,
    getUser,
    notify: safeNotify,
    documentRef: doc,
    windowRef: win,
    logger
  });
  container.value("groupDirectory", groupDirectory);
  route("rimOpenGroupDirectory", () => groupDirectory.open());
  route("rimJoinPublicGroup", async (id) => {
    const result = report(await groupCommands.joinPublic(id));
    if (result?.ok) safeNotify("\u0412\u044B \u0432\u0441\u0442\u0443\u043F\u0438\u043B\u0438 \u0432 \u0433\u0440\u0443\u043F\u043F\u0443.");
    return result;
  });
  route("rimSaveGroupSettings", async (id) => {
    const result = report(await groupCommands.saveSettings(id, {
      title: doc.getElementById("rimGroupTitle")?.value,
      description: doc.getElementById("rimGroupDesc")?.value || "",
      isPrivate: doc.getElementById("rimGroupPrivate")?.checked !== false
    }));
    if (result?.ok) safeNotify("\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0433\u0440\u0443\u043F\u043F\u044B \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u044B.");
    return result;
  });
  route("rimGroupAddMember", async (id, username = null) => {
    const input = doc.getElementById("rimGroupAddUsername")?.value;
    const result = report(await groupCommands.addMember(id, username ?? input));
    if (result?.ok) safeNotify("\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D.");
    return result;
  });
  route("rimGroupAddZladen", async (id) => {
    const zladen = container.get("zladenBot");
    if (typeof zladen?.getPublicProfile !== "function") {
      safeNotify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u043F\u0440\u043E\u0444\u0438\u043B\u044C \u0417\u043B\u044B\u0434\u0438.");
      return null;
    }
    const profile = await zladen.getPublicProfile();
    if (!profile?.ok || !profile.value?.username) {
      safeNotify(profile?.error?.message || "\u041F\u0440\u043E\u0444\u0438\u043B\u044C \u0417\u043B\u044B\u0434\u0438 \u043F\u043E\u043A\u0430 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
      return profile;
    }
    const result = report(await groupCommands.addMember(id, profile.value.username));
    if (result?.ok) safeNotify("\u0417\u043B\u044B\u0434\u044F \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D \u0432 \u0433\u0440\u0443\u043F\u043F\u0443. \u041E\u043D \u043F\u0440\u0435\u0434\u0441\u0442\u0430\u0432\u0438\u0442\u0441\u044F \u043F\u0435\u0440\u0432\u044B\u043C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435\u043C.");
    return result;
  });
  route("rimGroupRemoveMember", async (id, userId) => report(await groupCommands.removeMember(id, userId)));
  route("rimGroupSetRole", async (id, userId) => {
    const role = doc.getElementById("rimGroupRole-" + userId)?.value;
    return report(await groupCommands.setRole(id, userId, role));
  });
  route("rimGroupLeave", async (id) => report(await groupCommands.leave(id)));
  route("rimUploadGroupAvatar", async (id) => {
    const file = doc.getElementById("rimGroupAvatarFile")?.files?.[0];
    return report(await groupCommands.uploadAvatar(id, file));
  });
  route("rimGroupMakeInvite", async (id) => {
    const result = report(await groupCommands.createInvite(id));
    const value = result?.value;
    if (result?.ok && value != null) {
      const code = String(value);
      try {
        await win.navigator?.clipboard?.writeText(code);
      } catch {
      }
      safeNotify("\u041A\u043E\u0434 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F \u0441\u043E\u0437\u0434\u0430\u043D: " + code);
    }
    return result;
  });
  route("rimCopyGroupInvite", async (code) => {
    try {
      if (!win.navigator?.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await win.navigator.clipboard.writeText(String(code));
      safeNotify("\u041A\u043E\u0434 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D.");
    } catch {
      safeNotify("\u041A\u043E\u0434: " + String(code));
    }
  });
  route("rimGroupRevokeInvite", async (id) => report(await groupCommands.revokeInvite(id)));
  route("rimGroupTransferOwner", async (id) => {
    const username = win.prompt?.("Username \u043D\u043E\u0432\u043E\u0433\u043E \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430 (\u043E\u043D \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u043C \u0433\u0440\u0443\u043F\u043F\u044B):");
    if (username == null) return;
    const result = report(await groupCommands.transferOwner(id, username));
    const value = result?.value;
    if (result?.ok && !(value && typeof value === "object" && "cancelled" in value && value.cancelled)) {
      safeNotify("\u0412\u043B\u0430\u0434\u0435\u043D\u0438\u0435 \u043F\u0435\u0440\u0435\u0434\u0430\u043D\u043E.");
    }
    return result;
  });
  route("rimJoinGroupByInvite", async () => {
    const code = win.prompt?.("\u0412\u0441\u0442\u0430\u0432\u044C\u0442\u0435 \u043A\u043E\u0434 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F \u0432 \u0433\u0440\u0443\u043F\u043F\u0443:");
    if (code == null) return;
    const result = report(await groupCommands.joinByInvite(code));
    if (result?.ok && !(result.value && typeof result.value === "object" && "cancelled" in result.value && result.value.cancelled)) {
      safeNotify("\u0412\u044B \u0432\u0441\u0442\u0443\u043F\u0438\u043B\u0438 \u0432 \u0433\u0440\u0443\u043F\u043F\u0443.");
    }
    return result;
  });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    groupDirectory.dispose();
    groupSettings.dispose();
    zladenConsole.dispose();
  };
  lifecycle?.add?.(dispose);
  try {
    logger?.info?.("composition.groupsSurface.bound", {});
  } catch {
  }
  return { groupSettings, groupCommands, groupDirectory, zladenConsole, dispose };
}
export {
  bindGroupsSurface
};
