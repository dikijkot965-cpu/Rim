/**
 * Composition root fragment: channels surface.
 * Binds directory, feed, settings controllers and channel command routes.
 * Repositories must already be registered on the container.
 */
import { ChannelDirectoryController } from '../application/channel-directory-controller.js';
import { ChannelFeedController } from '../application/channel-feed-controller.js';
import { ChannelSettingsController } from '../application/channel-settings-controller.js';
import { ChannelCommandService } from '../application/channel-command-service.js';
import { ChannelCreateController } from '../application/channel-create-controller.js';
import { createChannelPlaintextGate } from '../application/channel-plaintext-policy.js';

function reportChannelCommand(result, { notify, logger } = {}) {
  if (!result) return result;
  if (result.ok) {
    if (result.value?.cancelled) return result;
    return result;
  }
  const message = result.error?.message || result.error || 'Операция канала не выполнена.';
  notify?.(String(message));
  logger?.warn?.('channel.command.failed', { message: String(message) });
  return result;
}

/**
 * @param {object} deps
 */
export function bindChannelsSurface({
  client,
  getUser,
  notify,
  logger,
  container,
  lifecycle,
  documentRef = globalThis.document,
  windowRef = globalThis.window
} = {}) {
  const win = windowRef;
  const doc = documentRef;
  const e2eScopeRepository = container.get('e2eScopeRepository');

  // Shared fail-closed gate for legacy channel actions that still write
  // plaintext directly through Supabase (polls, votes and comments).
  const canPerformPlaintextChannelOperation = createChannelPlaintextGate({
    getUser,
    getChannel: () => win.currentChannel || null,
    e2eScopeRepository,
    notify,
    logger
  });
  win.__rimCanPerformPlaintextChannelOperation = canPerformPlaintextChannelOperation;

  const channelDirectory = new ChannelDirectoryController({
    repository: container.get('channelRepository'),
    getUser,
    documentRef: doc,
    windowRef: win,
    logger
  });
  container.value('channelDirectory', channelDirectory);
  win.loadChannels = () => channelDirectory.load();
  win.rimFilterChannels = mode => channelDirectory.setScope(mode);
  lifecycle?.add?.(() => {
      channelDirectory.dispose();
  });

  const channelFeed = new ChannelFeedController({
    repository: container.get('channelFeedRepository'),
    e2eScopeRepository: container.get('e2eScopeRepository'),
    e2eRuntime: container.get('e2eSignalRuntime'),
    getUser,
    documentRef: doc,
    windowRef: win,
    logger,
    notify
  });
  container.value('channelFeed', channelFeed);
  win.openChannel = id => channelFeed.open(id);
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
    repository: container.get('channelSettingsRepository'),
    getUser,
    getChannel: () => win.currentChannel || null,
    documentRef: doc,
    windowRef: win,
    logger,
    notify
  });
  container.value('channelSettings', channelSettings);
  win.__RIM_CHANNEL_SETTINGS_OWNED = true;
  win.rimOpenChannelSettings = () => channelSettings.open();
  lifecycle?.add?.(() => {
    win.__RIM_CHANNEL_SETTINGS_OWNED = false;
    channelSettings.dispose();
  });

  const channelCommands = new ChannelCommandService({
    client,
    getUser,
    notify,
    reloadDirectory: async () => { await win.loadChannels?.(); },
    reloadChannel: async id => { if (id && win.openChannel) await win.openChannel(id); },
    reopenSettings: async () => { await win.rimOpenChannelSettings?.(); },
    getChannel: () => win.currentChannel || null,
    setChannel: channel => {
      win.currentChannel = channel;
      try { globalThis.currentChannel = channel; } catch { /* ignore */ }
    },
    closeModal: () => win.closeModal?.(),
    logger
  });
  container.value('channelCommands', channelCommands);

  // TWeb's new-channel flow is adapted to the RIM command boundary; all
  // persistence remains inside rim_create_channel and its RLS-protected RPC.
  const channelCreate = new ChannelCreateController({
    commands: channelCommands,
    documentRef: doc,
    windowRef: win,
    notify
  });
  container.value('channelCreate', channelCreate);
  win.rimOpenCreateChannel = () => channelCreate.open();
  const mountChannelCreate = () => channelCreate.mount();
  if (!mountChannelCreate()) {
    doc.addEventListener?.('DOMContentLoaded', mountChannelCreate, { once: true });
  }
  const loadChannelsBeforeCreateMount = win.loadChannels;
  win.loadChannels = async () => {
    const result = await loadChannelsBeforeCreateMount?.();
    mountChannelCreate();
    return result;
  };
  lifecycle?.add?.(() => {
    doc.removeEventListener?.('DOMContentLoaded', mountChannelCreate);
    channelCreate.dispose();
    if (win.rimOpenCreateChannel) delete win.rimOpenCreateChannel;
  });

  const report = result => reportChannelCommand(result, { notify, logger });
  win.rimJoinChannel = async id => {
    const result = report(await channelCommands.join(id));
    if (result?.ok && !result.value?.cancelled) notify?.('Подписка оформлена');
    return result;
  };
  win.rimLeaveChannel = async id => {
    const result = report(await channelCommands.leave(id));
    if (result?.ok && !result.value?.cancelled) notify?.('Вы отписались');
    return result;
  };
  win.rimModerateChannel = async (channelId, userId, action) => {
    const result = report(await channelCommands.moderate(channelId, userId, action));
    if (result?.ok && !result.value?.cancelled) notify?.('Действие выполнено');
    return result;
  };
  win.rimChannelUnrestrict = async (channelId, userId, action) => {
    return report(await channelCommands.unrestrict(channelId, userId, action));
  };

  win.rimSaveChannelSettings = async () => {
    const form = {
      title: doc.getElementById('rimChTitle')?.value,
      description: doc.getElementById('rimChDesc')?.value,
      username: doc.getElementById('rimChUsername')?.value,
      isPublic: doc.querySelector('input[name="rimChPublic"]:checked')?.value,
      discussionConversationId: doc.getElementById('rimChGroup')?.value || null
    };
    const result = report(await channelCommands.saveSettings(form));
    if (result?.ok) {
      if (result.value?.warning) notify?.(result.value.warning);
      else notify?.('Настройки канала сохранены');
    }
    return result;
  };
  win.rimChangeChannelAvatar = async file => {
    const result = report(await channelCommands.changeAvatar(file));
    if (result?.ok) notify?.('Аватар канала обновлён.');
    return result;
  };
  win.rimChannelCreateInvite = async () => {
    const result = report(await channelCommands.createInvite());
    if (result?.ok && !result.value?.cancelled && result.value) {
      const code = result.value.code || result.value.invite_code || result.value.id;
      try {
        if (code && navigator.clipboard?.writeText) await navigator.clipboard.writeText(String(code));
        notify?.(code ? ('Код приглашения: ' + code) : 'Приглашение создано.');
      } catch {
        notify?.(code ? ('Код приглашения: ' + code) : 'Приглашение создано.');
      }
    }
    return result;
  };
  win.rimChannelRevokeInvite = async id => report(await channelCommands.revokeInvite(id));
  win.rimChannelCopyInvite = async code => {
    try {
      await navigator.clipboard.writeText(String(code));
      notify?.('Код приглашения скопирован.');
    } catch {
      notify?.('Код приглашения: ' + code);
    }
  };
  win.rimJoinChannelByInvite = async () => {
    const code = win.prompt?.('Вставьте код приглашения в канал:');
    if (code === null || code === undefined) return;
    const result = report(await channelCommands.joinByInvite(code));
    if (result?.ok && !result.value?.cancelled) notify?.('Вы подписались на канал.');
    return result;
  };
  win.rimSetChannelMemberRoleByName = async () => {
    const result = report(await channelCommands.setMemberRoleByUsername({
      username: doc.getElementById('rimChannelRoleUsername')?.value,
      role: doc.getElementById('rimChannelRoleSelect')?.value
    }));
    if (result?.ok) notify?.('Роль участника изменена.');
    return result;
  };

  logger?.info?.('composition.channelsSurface.bound', {});

  return {
    channelDirectory,
    channelFeed,
    channelSettings,
    channelCommands,
    channelCreate
  };
}
