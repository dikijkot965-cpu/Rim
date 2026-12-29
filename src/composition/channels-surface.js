import { ChannelDirectoryController } from "../application/channel-directory-controller.js";
import { ChannelFeedController } from "../application/channel-feed-controller.js";
import { ChannelSettingsController } from "../application/channel-settings-controller.js";
import { ChannelCommandService } from "../application/channel-command-service.js";
import { ChannelCreateController } from "../application/channel-create-controller.js";
import { createChannelPlaintextGate } from "../application/channel-plaintext-policy.js";
function reportChannelCommand(result, { notify, logger } = {}) {
  if (!result) return result;
  if (result.ok) {
    if (result.value?.cancelled) return result;
    return result;
  }
  const message = result.error?.message || result.error || "\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u043A\u0430\u043D\u0430\u043B\u0430 \u043D\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0430.";
  notify?.(String(message));
  logger?.warn?.("channel.command.failed", { message: String(message) });
  return result;
}
function bindChannelsSurface({
  client,
  getUser,
  notify,
  logger,
  container,
  lifecycle,
  documentRef = globalThis.document,
  windowRef = globalThis.window
}) {
  const win = windowRef;
  const doc = documentRef;
  const previousLoadChannels = win.loadChannels;
  const previousOpenCreateChannel = win.rimOpenCreateChannel;
  const inputValue = (id) => doc.getElementById(id)?.value;
  const e2eScopeRepository = container.get("e2eScopeRepository");
  const canPerformPlaintextChannelOperation = createChannelPlaintextGate({
    getUser,
    getChannel: () => win.currentChannel || null,
    e2eScopeRepository,
    notify,
    logger
  });
  win.__rimCanPerformPlaintextChannelOperation = canPerformPlaintextChannelOperation;
  const channelDirectory = new ChannelDirectoryController({
    repository: container.get("channelRepository"),
    getUser,
    documentRef: doc,
    windowRef: win,
    logger
  });
  container.value("channelDirectory", channelDirectory);
  const loadChannels = () => channelDirectory.load();
  const filterChannels = (mode) => channelDirectory.setScope(mode);
  win.loadChannels = loadChannels;
  win.rimFilterChannels = filterChannels;
  lifecycle?.add?.(() => {
    channelDirectory.dispose();
    if (win.loadChannels === loadChannels) delete win.loadChannels;
    if (win.rimFilterChannels === filterChannels) delete win.rimFilterChannels;
  });
  const channelFeed = new ChannelFeedController({
    repository: container.get("channelFeedRepository"),
    e2eScopeRepository: container.get("e2eScopeRepository"),
    e2eRuntime: container.get("e2eSignalRuntime"),
    getUser,
    documentRef: doc,
    windowRef: win,
    logger,
    notify
  });
  container.value("channelFeed", channelFeed);
  win.openChannel = (id) => channelFeed.open(id);
  win.rimCloseChannelFull = () => channelFeed.close();
  win.rimLoadChannelComments = (button, postId) => channelFeed.loadComments(button, postId);
  win.rimPublishPost = () => channelFeed.publishFromComposer();
  win.publishChannelPost = () => channelFeed.publishFromComposer();
  win.rimReactChannelPost = (postId, emoji) => channelFeed.reactToPost(postId, emoji);
  win.reactToPost = (postId, emoji) => channelFeed.reactToPost(postId, emoji);
  lifecycle?.add?.(() => {
    if (win.__rimCanPerformPlaintextChannelOperation === canPerformPlaintextChannelOperation) {
      delete win.__rimCanPerformPlaintextChannelOperation;
    }
    channelFeed.dispose();
  });
  const channelSettings = new ChannelSettingsController({
    repository: container.get("channelSettingsRepository"),
    getUser,
    getChannel: () => win.currentChannel || null,
    documentRef: doc,
    windowRef: win,
    logger,
    notify
  });
  container.value("channelSettings", channelSettings);
  win.__RIM_CHANNEL_SETTINGS_OWNED = true;
  win.rimOpenChannelSettings = async (initialTab = null) => {
    const result = await channelSettings.open();
    if (initialTab && result) {
      const root = doc.querySelector?.(".rim-channel-settings");
      const tab = root?.querySelector?.('[data-rim-cs-tab="' + String(initialTab).replace(/[^a-z-]/g, "") + '"]');
      tab?.click?.();
    }
    return result;
  };
  lifecycle?.add?.(() => {
    win.__RIM_CHANNEL_SETTINGS_OWNED = false;
    channelSettings.dispose();
  });
  const channelCommands = new ChannelCommandService({
    client,
    getUser,
    notify,
    reloadDirectory: async () => {
      await win.loadChannels?.();
    },
    reloadChannel: async (id) => {
      if (id && win.openChannel) await win.openChannel(id);
    },
    reopenSettings: async () => {
      await win.rimOpenChannelSettings?.();
    },
    getChannel: () => win.currentChannel || null,
    setChannel: (channel) => {
      win.currentChannel = channel;
      try {
        globalThis.currentChannel = channel;
      } catch {
      }
    },
    closeModal: () => win.closeModal?.(),
    logger
  });
  container.value("channelCommands", channelCommands);
  const channelCreate = new ChannelCreateController({
    commands: channelCommands,
    documentRef: doc,
    windowRef: win,
    notify
  });
  container.value("channelCreate", channelCreate);
  const openCreateChannel = () => channelCreate.open();
  win.rimOpenCreateChannel = openCreateChannel;
  const mountChannelCreate = () => channelCreate.mount();
  if (!mountChannelCreate()) {
    doc.addEventListener?.("DOMContentLoaded", mountChannelCreate, { once: true });
  }
  const loadChannelsBeforeCreateMount = win.loadChannels;
  const loadChannelsWithCreateMount = async () => {
    const result = await loadChannelsBeforeCreateMount?.();
    mountChannelCreate();
    return result;
  };
  win.loadChannels = loadChannelsWithCreateMount;
  lifecycle?.add?.(() => {
    doc.removeEventListener?.("DOMContentLoaded", mountChannelCreate);
    channelCreate.dispose();
    if (win.loadChannels === loadChannelsWithCreateMount) {
      if (previousLoadChannels === void 0) delete win.loadChannels;
      else win.loadChannels = previousLoadChannels;
    }
    if (win.rimOpenCreateChannel === openCreateChannel) {
      if (previousOpenCreateChannel === void 0) delete win.rimOpenCreateChannel;
      else win.rimOpenCreateChannel = previousOpenCreateChannel;
    }
  });
  const report = (result) => reportChannelCommand(result, { notify, logger });
  win.rimJoinChannel = async (id) => {
    const result = report(await channelCommands.join(String(id)));
    if (result?.ok && !result.value?.cancelled) notify?.("\u041F\u043E\u0434\u043F\u0438\u0441\u043A\u0430 \u043E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u0430");
    return result;
  };
  win.rimLeaveChannel = async (id) => {
    const result = report(await channelCommands.leave(String(id)));
    if (result?.ok && !result.value?.cancelled) notify?.("\u0412\u044B \u043E\u0442\u043F\u0438\u0441\u0430\u043B\u0438\u0441\u044C");
    return result;
  };
  win.rimModerateChannel = async (channelId, userId, action) => {
    const result = report(await channelCommands.moderate(String(channelId), String(userId), action));
    if (result?.ok && !result.value?.cancelled) notify?.("\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u043E");
    return result;
  };
  win.rimChannelUnrestrict = async (channelId, userId, action) => {
    return report(await channelCommands.unrestrict(String(channelId), String(userId), action));
  };
  win.rimSaveChannelSettings = async () => {
    const form = {
      title: inputValue("rimChTitle"),
      description: inputValue("rimChDesc"),
      username: inputValue("rimChUsername"),
      isPublic: doc.querySelector('input[name="rimChPublic"]:checked')?.value,
      discussionConversationId: inputValue("rimChGroup") || null
    };
    const result = report(await channelCommands.saveSettings(form));
    if (result?.ok) {
      if (result.value?.warning) notify?.(result.value.warning);
      else notify?.("\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u043A\u0430\u043D\u0430\u043B\u0430 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u044B");
    }
    return result;
  };
  win.rimChangeChannelAvatar = async (file) => {
    const result = report(await channelCommands.changeAvatar(file));
    if (result?.ok) notify?.("\u0410\u0432\u0430\u0442\u0430\u0440 \u043A\u0430\u043D\u0430\u043B\u0430 \u043E\u0431\u043D\u043E\u0432\u043B\u0451\u043D.");
    return result;
  };
  win.rimChannelCreateInvite = async (options) => {
    const result = report(await channelCommands.createInvite(options));
    if (result?.ok && !result.value?.cancelled && result.value) {
      const code = result.value.code || result.value.invite_code || result.value.id;
      try {
        if (code && navigator.clipboard?.writeText) await navigator.clipboard.writeText(String(code));
        notify?.(code ? "\u041A\u043E\u0434 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F: " + code : "\u041F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435 \u0441\u043E\u0437\u0434\u0430\u043D\u043E.");
      } catch {
        notify?.(code ? "\u041A\u043E\u0434 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F: " + code : "\u041F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435 \u0441\u043E\u0437\u0434\u0430\u043D\u043E.");
      }
    }
    return result;
  };
  win.rimOpenChannelInviteCreator = () => {
    win.showModal?.('<section class="rim-tweb-channel-create"><h2 class="modal-title">\u041D\u043E\u0432\u0430\u044F \u0441\u0441\u044B\u043B\u043A\u0430-\u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435</h2><p class="rim-tweb-create-hint">\u0417\u0430\u0434\u0430\u0439\u0442\u0435 \u0441\u0440\u043E\u043A \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u0438 \u0447\u0438\u0441\u043B\u043E \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u0439. \u041F\u0443\u0441\u0442\u043E\u0435 \u043F\u043E\u043B\u0435 \u043E\u0437\u043D\u0430\u0447\u0430\u0435\u0442 \u043E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0438\u0435 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u044F.</p><form id="rimChannelInviteCreateForm"><label for="rimInviteMaxUses">\u041B\u0438\u043C\u0438\u0442 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u0439</label><input class="field" id="rimInviteMaxUses" name="maxUses" type="number" min="1" max="100000" step="1" placeholder="\u0411\u0435\u0437 \u043B\u0438\u043C\u0438\u0442\u0430"><label for="rimInviteDays">\u0421\u0440\u043E\u043A \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F, \u0434\u043D\u0435\u0439</label><input class="field" id="rimInviteDays" name="days" type="number" min="1" max="3650" step="1" placeholder="\u0411\u0435\u0437 \u0441\u0440\u043E\u043A\u0430"><p class="rim-tweb-create-error" data-rim-invite-error role="alert" hidden></p><footer><button class="action-btn" type="button" data-rim-invite-cancel>\u041E\u0442\u043C\u0435\u043D\u0430</button><button class="primary-btn" type="submit">\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0441\u0441\u044B\u043B\u043A\u0443</button></footer></form></section>');
    const form = doc.getElementById("rimChannelInviteCreateForm");
    if (!form) return;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const maxRaw = String(form.querySelector('[name="maxUses"]')?.value || "").trim();
      const daysRaw = String(form.querySelector('[name="days"]')?.value || "").trim();
      const maxUses = maxRaw ? Number(maxRaw) : null;
      const days = daysRaw ? Number(daysRaw) : null;
      const error = form.querySelector("[data-rim-invite-error]");
      const submit = form.querySelector('button[type="submit"]');
      const message = maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1e5) ? "\u041B\u0438\u043C\u0438\u0442 \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C \u0446\u0435\u043B\u044B\u043C \u0447\u0438\u0441\u043B\u043E\u043C \u043E\u0442 1 \u0434\u043E 100000." : days !== null && (!Number.isInteger(days) || days < 1 || days > 3650) ? "\u0421\u0440\u043E\u043A \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C \u0446\u0435\u043B\u044B\u043C \u0447\u0438\u0441\u043B\u043E\u043C \u043E\u0442 1 \u0434\u043E 3650 \u0434\u043D\u0435\u0439." : "";
      if (message) {
        if (error) {
          error.textContent = message;
          error.hidden = false;
        }
        return;
      }
      if (submit?.disabled) return;
      if (submit) {
        submit.disabled = true;
        submit.textContent = "\u0421\u043E\u0437\u0434\u0430\u0451\u043C\u2026";
      }
      const result = await win.rimChannelCreateInvite({ maxUses, days });
      if (result?.ok && !result.value?.cancelled) {
        win.closeModal?.();
        await win.rimOpenChannelSettings?.();
      } else if (submit) {
        submit.disabled = false;
        submit.textContent = "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0441\u0441\u044B\u043B\u043A\u0443";
      }
    });
    form.querySelector("[data-rim-invite-cancel]")?.addEventListener("click", () => win.closeModal?.());
  };
  win.rimChannelRevokeInvite = async (id) => report(await channelCommands.revokeInvite(String(id)));
  win.rimChannelCopyInvite = async (code) => {
    try {
      await navigator.clipboard.writeText(String(code));
      notify?.("\u041A\u043E\u0434 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D.");
    } catch {
      notify?.("\u041A\u043E\u0434 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F: " + code);
    }
  };
  win.rimJoinChannelByInvite = async () => {
    const code = win.prompt?.("\u0412\u0441\u0442\u0430\u0432\u044C\u0442\u0435 \u043A\u043E\u0434 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F \u0432 \u043A\u0430\u043D\u0430\u043B:");
    if (code === null || code === void 0) return;
    const result = report(await channelCommands.joinByInvite(code));
    if (result?.ok && !result.value?.cancelled) notify?.("\u0412\u044B \u043F\u043E\u0434\u043F\u0438\u0441\u0430\u043B\u0438\u0441\u044C \u043D\u0430 \u043A\u0430\u043D\u0430\u043B.");
    return result;
  };
  win.rimSetChannelMemberRoleByName = async () => {
    const result = report(await channelCommands.setMemberRoleByUsername({
      username: inputValue("rimChannelRoleUsername"),
      role: inputValue("rimChannelRoleSelect")
    }));
    if (result?.ok) notify?.("\u0420\u043E\u043B\u044C \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0430.");
    return result;
  };
  logger?.info?.("composition.channelsSurface.bound", {});
  return {
    channelDirectory,
    channelFeed,
    channelSettings,
    channelCommands,
    channelCreate
  };
}
export {
  bindChannelsSurface
};

##[error]Process completed with exit code 1.
Post job cleanup.
[command]/usr/bin/git version
git version 2.56.1
Temporarily overriding HOME='/home/runner/work/_temp/7bef1afe-85d9-433f-9d01-5b8c4a6bcdeb' before making global git config changes
Adding repository directory to the temporary git global config as a safe directory
[command]/usr/bin/git config --global --add safe.directory /home/runner/work/Rim/Rim
Removing SSH command configuration
[command]/usr/bin/git config --local --name-only --get-regexp core\.sshCommand
[command]/usr/bin/git submodule foreach --recursive sh -c "git config --local --name-only --get-regexp 'core\.sshCommand' && git config --local --unset-all 'core.sshCommand' || :"
Removing HTTP extra header
[command]/usr/bin/git config --local --name-only --get-regexp http\.https\:\/\/github\.com\/\.extraheader
[command]/usr/bin/git submodule foreach --recursive sh -c "git config --local --name-only --get-regexp 'http\.https\:\/\/github\.com\/\.extraheader' && git config --local --unset-all 'http.https://github.com/.extraheader' || :"
Removing includeIf entries pointing to credentials config files
[command]/usr/bin/git config --local --name-only --get-regexp ^includeIf\.gitdir:
includeif.gitdir:/home/runner/work/Rim/Rim/.git.path
includeif.gitdir:/home/runner/work/Rim/Rim/.git/worktrees/*.path
includeif.gitdir:/github/workspace/.git.path
includeif.gitdir:/github/workspace/.git/worktrees/*.path
[command]/usr/bin/git config --local --get-all includeif.gitdir:/home/runner/work/Rim/Rim/.git.path
/home/runner/work/_temp/git-credentials-a3859f22-d0f3-4f2c-8900-58ee410f6056.config
[command]/usr/bin/git config --local --unset includeif.gitdir:/home/runner/work/Rim/Rim/.git.path /home/runner/work/_temp/git-credentials-a3859f22-d0f3-4f2c-8900-58ee410f6056.config
[command]/usr/bin/git config --local --get-all includeif.gitdir:/home/runner/work/Rim/Rim/.git/worktrees/*.path
/home/runner/work/_temp/git-credentials-a3859f22-d0f3-4f2c-8900-58ee410f6056.config
[command]/usr/bin/git config --local --unset includeif.gitdir:/home/runner/work/Rim/Rim/.git/worktrees/*.path /home/runner/work/_temp/git-credentials-a3859f22-d0f3-4f2c-8900-58ee410f6056.config
[command]/usr/bin/git config --local --get-all includeif.gitdir:/github/workspace/.git.path
/github/runner_temp/git-credentials-a3859f22-d0f3-4f2c-8900-58ee410f6056.config
[command]/usr/bin/git config --local --unset includeif.gitdir:/github/workspace/.git.path /github/runner_temp/git-credentials-a3859f22-d0f3-4f2c-8900-58ee410f6056.config
[command]/usr/bin/git config --local --get-all includeif.gitdir:/github/workspace/.git/worktrees/*.path
/github/runner_temp/git-credentials-a3859f22-d0f3-4f2c-8900-58ee410f6056.config
[command]/usr/bin/git config --local --unset includeif.gitdir:/github/workspace/.git/worktrees/*.path /github/runner_temp/git-credentials-a3859f22-d0f3-4f2c-8900-58ee410f6056.config
[command]/usr/bin/git submodule foreach --recursive git config --local --show-origin --name-only --get-regexp remote.origin.url
Removing credentials config '/home/runner/work/_temp/git-credentials-a3859f22-d0f3-4f2c-8900-58ee410f6056.config'
Cleaning up orphan processes
