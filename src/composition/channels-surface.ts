import { ChannelDirectoryController } from '../application/channel-directory-controller.ts';
// @ts-expect-error Legacy JavaScript-only controller is bounded by ChannelFeedControllerPort below.
import { ChannelFeedController } from '../application/channel-feed-controller.js';
import { ChannelSettingsController } from '../application/channel-settings-controller.ts';
import { ChannelCommandService } from '../application/channel-command-service.ts';
import { ChannelCreateController } from '../application/channel-create-controller.ts';
import { createChannelPlaintextGate } from '../application/channel-plaintext-policy.ts';

export interface ChannelFeedControllerPort { open(id: string | number): Promise<unknown>; close(): void; loadComments(button: any, postId: string | number): Promise<unknown>; publishFromComposer(): Promise<unknown>; reactToPost(postId: string | number, emoji: string): Promise<unknown>; dispose(): void; }
type ChannelModerationAction = Parameters<ChannelCommandService['moderate']>[2];
type ChannelUnrestrictAction = Parameters<ChannelCommandService['unrestrict']>[2];
type ChannelMemberRole = NonNullable<Parameters<ChannelCommandService['setMemberRoleByUsername']>[0]>['role'];
export interface ChannelsSurfaceContainer { get(key: string): any; value(key: string, value: unknown): unknown; }
export interface ChannelsSurfaceLifecycle { add?(cleanup: () => unknown): unknown; }
export interface ChannelsSurfaceLogger { info?(event: string, context?: Record<string, unknown>): void; warn?(event: string, context?: Record<string, unknown>): void; }
export interface ChannelsSurfaceDependencies { client: any; getUser: () => any; notify?: (...args: any[]) => void; logger?: ChannelsSurfaceLogger | null; container: ChannelsSurfaceContainer; lifecycle?: ChannelsSurfaceLifecycle | null; documentRef?: Document; windowRef?: any; }
export interface ChannelsSurfaceControllers { channelDirectory: ChannelDirectoryController; channelFeed: ChannelFeedControllerPort; channelSettings: ChannelSettingsController; channelCommands: ChannelCommandService; channelCreate: ChannelCreateController; }

function reportChannelCommand(result: any, { notify, logger }: { notify?: (message: string) => void; logger?: ChannelsSurfaceLogger | null } = {}): any {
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
}: ChannelsSurfaceDependencies): ChannelsSurfaceControllers {
  const win = windowRef;
  const doc = documentRef;
  const previousLoadChannels = win.loadChannels;
  const previousOpenCreateChannel = win.rimOpenCreateChannel;
  const inputValue = (id: string) => (doc.getElementById(id) as HTMLInputElement | null)?.value;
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
  const loadChannels = () => channelDirectory.load();
  const filterChannels = (mode: string) => channelDirectory.setScope(mode);
  win.loadChannels = loadChannels;
  win.rimFilterChannels = filterChannels;
  lifecycle?.add?.(() => {
    channelDirectory.dispose();
    if (win.loadChannels === loadChannels) delete win.loadChannels;
    if (win.rimFilterChannels === filterChannels) delete win.rimFilterChannels;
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
  win.openChannel = (id: string | number) => channelFeed.open(id);
  win.rimCloseChannelFull = () => channelFeed.close();
  win.rimLoadChannelComments = (button: any, postId: string | number) => channelFeed.loadComments(button, postId);
  win.rimPublishPost = () => channelFeed.publishFromComposer();
  win.publishChannelPost = () => channelFeed.publishFromComposer();
  win.rimReactChannelPost = (postId: string | number, emoji: string) => channelFeed.reactToPost(postId, emoji);
  win.reactToPost = (postId: string | number, emoji: string) => channelFeed.reactToPost(postId, emoji);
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
  win.rimOpenChannelSettings = async (initialTab: string | null = null) => {
    const result = await channelSettings.open();
    if (initialTab && result) {
      const root = doc.querySelector?.('.rim-channel-settings') as HTMLElement | null;
      const tab = root?.querySelector?.('[data-rim-cs-tab="' + String(initialTab).replace(/[^a-z-]/g, '') + '"]') as HTMLElement | null;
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
    reloadDirectory: async () => { await win.loadChannels?.(); },
    reloadChannel: async id => { if (id && win.openChannel) await win.openChannel(id); },
    reopenSettings: async () => { await win.rimOpenChannelSettings?.(); },
    getChannel: () => win.currentChannel || null,
    setChannel: channel => {
      win.currentChannel = channel;
      try { (globalThis as any).currentChannel = channel; } catch { /* ignore */ }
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
  const openCreateChannel = () => channelCreate.open();
  win.rimOpenCreateChannel = openCreateChannel;
  const mountChannelCreate = () => channelCreate.mount();
  if (!mountChannelCreate()) {
    doc.addEventListener?.('DOMContentLoaded', mountChannelCreate, { once: true });
  }
  const loadChannelsBeforeCreateMount = win.loadChannels;
  const loadChannelsWithCreateMount = async () => {
    const result = await loadChannelsBeforeCreateMount?.();
    mountChannelCreate();
    return result;
  };
  win.loadChannels = loadChannelsWithCreateMount;
  lifecycle?.add?.(() => {
    doc.removeEventListener?.('DOMContentLoaded', mountChannelCreate);
    channelCreate.dispose();
    // Restore only routes still owned by this composition instance. This
    // avoids leaving a disposed controller reachable after app re-bootstrap
    // and does not overwrite a route installed by a later owner.
    if (win.loadChannels === loadChannelsWithCreateMount) {
      if (previousLoadChannels === undefined) delete win.loadChannels;
      else win.loadChannels = previousLoadChannels;
    }
    if (win.rimOpenCreateChannel === openCreateChannel) {
      if (previousOpenCreateChannel === undefined) delete win.rimOpenCreateChannel;
      else win.rimOpenCreateChannel = previousOpenCreateChannel;
    }
  });

  const report = (result: any) => reportChannelCommand(result, { notify, logger });
  win.rimJoinChannel = async (id: string | number) => {
    const result = report(await channelCommands.join(String(id)));
    if (result?.ok && !result.value?.cancelled) notify?.('Подписка оформлена');
    return result;
  };
  win.rimLeaveChannel = async (id: string | number) => {
    const result = report(await channelCommands.leave(String(id)));
    if (result?.ok && !result.value?.cancelled) notify?.('Вы отписались');
    return result;
  };
  win.rimModerateChannel = async (channelId: string | number, userId: string | number, action: ChannelModerationAction) => {
    const result = report(await channelCommands.moderate(String(channelId), String(userId), action));
    if (result?.ok && !result.value?.cancelled) notify?.('Действие выполнено');
    return result;
  };
  win.rimChannelUnrestrict = async (channelId: string | number, userId: string | number, action: ChannelUnrestrictAction) => {
    return report(await channelCommands.unrestrict(String(channelId), String(userId), action));
  };

  win.rimSaveChannelSettings = async () => {
    const form = {
      title: inputValue('rimChTitle'),
      description: inputValue('rimChDesc'),
      username: inputValue('rimChUsername'),
      isPublic: (doc.querySelector('input[name="rimChPublic"]:checked') as HTMLInputElement | null)?.value,
      discussionConversationId: inputValue('rimChGroup') || null
    };
    const result = report(await channelCommands.saveSettings(form as any));
    if (result?.ok) {
      if (result.value?.warning) notify?.(result.value.warning);
      else notify?.('Настройки канала сохранены');
    }
    return result;
  };
  win.rimChangeChannelAvatar = async (file: File) => {
    const result = report(await channelCommands.changeAvatar(file));
    if (result?.ok) notify?.('Аватар канала обновлён.');
    return result;
  };
  win.rimChannelCreateInvite = async (options: any) => {
    const result = report(await channelCommands.createInvite(options));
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
  // Adapted from TWeb editChatInviteLink.tsx; RIM uses its own RPC contract.
  win.rimOpenChannelInviteCreator = () => {
    win.showModal?.('<section class="rim-tweb-channel-create"><h2 class="modal-title">Новая ссылка-приглашение</h2><p class="rim-tweb-create-hint">Задайте срок действия и число использований. Пустое поле означает отсутствие ограничения.</p><form id="rimChannelInviteCreateForm"><label for="rimInviteMaxUses">Лимит использований</label><input class="field" id="rimInviteMaxUses" name="maxUses" type="number" min="1" max="100000" step="1" placeholder="Без лимита"><label for="rimInviteDays">Срок действия, дней</label><input class="field" id="rimInviteDays" name="days" type="number" min="1" max="3650" step="1" placeholder="Без срока"><p class="rim-tweb-create-error" data-rim-invite-error role="alert" hidden></p><footer><button class="action-btn" type="button" data-rim-invite-cancel>Отмена</button><button class="primary-btn" type="submit">Создать ссылку</button></footer></form></section>');
    const form = doc.getElementById('rimChannelInviteCreateForm') as HTMLFormElement | null;
    if (!form) return;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const maxRaw = String((form.querySelector('[name="maxUses"]') as HTMLInputElement | null)?.value || '').trim();
      const daysRaw = String((form.querySelector('[name="days"]') as HTMLInputElement | null)?.value || '').trim();
      const maxUses = maxRaw ? Number(maxRaw) : null;
      const days = daysRaw ? Number(daysRaw) : null;
      const error = form.querySelector('[data-rim-invite-error]') as HTMLElement | null;
      const submit = form.querySelector('button[type="submit"]') as HTMLButtonElement | null;
      const message = maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 100000)
        ? 'Лимит должен быть целым числом от 1 до 100000.'
        : days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)
          ? 'Срок должен быть целым числом от 1 до 3650 дней.' : '';
      if (message) { if (error) { error.textContent = message; error.hidden = false; } return; }
      if (submit?.disabled) return;
      if (submit) { submit.disabled = true; submit.textContent = 'Создаём…'; }
      const result = await win.rimChannelCreateInvite({ maxUses, days });
      if (result?.ok && !result.value?.cancelled) {
        win.closeModal?.();
        await win.rimOpenChannelSettings?.();
      } else if (submit) { submit.disabled = false; submit.textContent = 'Создать ссылку'; }
    });
    (form.querySelector('[data-rim-invite-cancel]') as HTMLButtonElement | null)?.addEventListener('click', () => win.closeModal?.());
  };
  win.rimChannelRevokeInvite = async (id: string | number) => report(await channelCommands.revokeInvite(String(id)));
  win.rimChannelCopyInvite = async (code: string) => {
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
      username: inputValue('rimChannelRoleUsername'),
      role: inputValue('rimChannelRoleSelect') as ChannelMemberRole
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
