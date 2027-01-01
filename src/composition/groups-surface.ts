/**
 * Typed composition root for group commands, settings, directory and Zladen console.
 *
 * Browser globals are compatibility routes. Every route is installed with ownership-aware
 * cleanup so disposing this surface cannot erase a newer owner or leak stale handlers.
 */
import {
  GroupCommandService,
  type GroupCommandServiceOptions,
  type GroupSupabaseClient,
  type GroupUser,
  type GroupConversation
} from '../application/group-command-service.ts';
import {
  GroupSettingsController,
  type GroupSettingsRepository,
  type GroupSettingsLogger,
  type GroupSettingsWindow
} from '../application/group-settings-controller.ts';
import {
  GroupDirectoryController,
  type GroupDirectoryRepositoryPort,
  type GroupDirectoryLogger,
  type GroupDirectoryCommandsPort
} from '../application/group-directory-controller.ts';
import {
  ZladenGroupConsoleController,
  type ZladenConsoleClient,
  type ZladenConsoleUser,
  type ZladenConsoleWindow
} from '../application/zladen-group-console-controller.ts';

export interface GroupSurfaceLogger extends GroupSettingsLogger {
  info?(event: string, details?: Record<string, unknown>): void;
}

export interface GroupSurfaceContainer {
  get(token: string): unknown;
  value(token: string, value: unknown): unknown;
}

export interface GroupSurfaceLifecycle {
  add(disposer: () => void): unknown;
}

export interface GroupSurfaceWindow extends Window {
  __RIM_GROUP_SETTINGS_OWNED?: boolean;
  __RIM_GROUP_COMMANDS_OWNED?: boolean;
  rimOpenGroupSettings?: (id: string) => unknown;
  rimOpenZladenConsole?: (id: string) => unknown;
  rimOpenGroupDirectory?: () => unknown;
  rimJoinPublicGroup?: (id: string) => Promise<unknown>;
  rimSaveGroupSettings?: (id: string) => Promise<unknown>;
  rimGroupAddMember?: (id: string, username?: string | null) => Promise<unknown>;
  rimGroupAddZladen?: (id: string) => Promise<unknown>;
  rimGroupRemoveMember?: (id: string, userId: string) => Promise<unknown>;
  rimGroupSetRole?: (id: string, userId: string) => Promise<unknown>;
  rimGroupLeave?: (id: string) => Promise<unknown>;
  rimUploadGroupAvatar?: (id: string) => Promise<unknown>;
  rimGroupMakeInvite?: (id: string) => Promise<unknown>;
  rimCopyGroupInvite?: (code: string) => Promise<void>;
  rimGroupRevokeInvite?: (id: string) => Promise<unknown>;
  rimGroupTransferOwner?: (id: string) => Promise<unknown>;
  rimJoinGroupByInvite?: () => Promise<unknown>;
  closeModal?: () => unknown;
  loadConversations?: () => unknown | PromiseLike<unknown>;
  openConversation?: (id: string) => unknown | PromiseLike<unknown>;
}

export interface BindGroupsSurfaceOptions {
  readonly client?: GroupSupabaseClient | null;
  readonly getUser?: () => GroupUser | null | undefined;
  readonly getConversations?: () => GroupConversation[];
  readonly notify?: GroupCommandServiceOptions['notify'];
  readonly logger?: GroupSurfaceLogger | null;
  readonly container: GroupSurfaceContainer;
  readonly lifecycle?: GroupSurfaceLifecycle | null;
  readonly documentRef?: Pick<Document, 'getElementById' | 'querySelector'>;
  readonly windowRef?: GroupSurfaceWindow;
}

type RouteKey =
  | 'rimOpenGroupSettings' | 'rimOpenZladenConsole' | 'rimOpenGroupDirectory'
  | 'rimJoinPublicGroup' | 'rimSaveGroupSettings' | 'rimGroupAddMember'
  | 'rimGroupAddZladen' | 'rimGroupRemoveMember' | 'rimGroupSetRole'
  | 'rimGroupLeave' | 'rimUploadGroupAvatar' | 'rimGroupMakeInvite'
  | 'rimCopyGroupInvite' | 'rimGroupRevokeInvite' | 'rimGroupTransferOwner'
  | 'rimJoinGroupByInvite';

type RouteHandler = (...args: any[]) => any;

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message?: unknown }).message ?? 'Неизвестная ошибка');
  }
  return String(error ?? 'Неизвестная ошибка');
}

function reportGroupCommand<T extends { readonly ok?: boolean; readonly error?: unknown }>(
  result: T | null | undefined,
  { notify, logger }: Pick<BindGroupsSurfaceOptions, 'notify' | 'logger'>
): T | null | undefined {
  if (!result) return result;
  if (result.ok === false) {
    const message = errorMessage(result.error || 'Операция группы не выполнена.');
    safeNotify(message);
    try { logger?.warn?.('group.command.failed', { message }); } catch { /* diagnostics cannot break commands */ }
  }
  return result;
}

interface RouteLease {
  readonly handler: RouteHandler;
  readonly previous: RouteHandler | undefined;
  readonly parent: RouteLease | null;
  active: boolean;
}

const routeOwners = new WeakMap<GroupSurfaceWindow, Map<RouteKey, RouteLease>>();

function installRoute(
  win: GroupSurfaceWindow,
  key: RouteKey,
  handler: RouteHandler
): () => void {
  const routes = win as unknown as Record<RouteKey, RouteHandler | undefined>;
  let owners = routeOwners.get(win);
  if (!owners) {
    owners = new Map<RouteKey, RouteLease>();
    routeOwners.set(win, owners);
  }
  const registeredParent = owners.get(key) || null;
  // Only form an ownership chain when the currently installed handler still
  // belongs to the registered parent. An unrelated external replacement is
  // a new root owner and must be restored verbatim.
  const parent = registeredParent?.active && routes[key] === registeredParent.handler
    ? registeredParent
    : null;
  const lease: RouteLease = { handler, previous: routes[key], parent, active: true };
  owners.set(key, lease);
  routes[key] = handler;

  return () => {
    if (!lease.active) return;
    lease.active = false;
    if (routes[key] !== handler) {
      // A newer external owner is currently installed; never overwrite it.
      if (owners?.get(key) === lease) owners.delete(key);
      if (owners?.size === 0) routeOwners.delete(win);
      return;
    }

    // Skip disposed parent leases. This handles out-of-order teardown:
    // disposing A while B is active must not make B restore A's dead handler.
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
    if (fallback === undefined) delete routes[key];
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

type FlagKey = '__RIM_GROUP_SETTINGS_OWNED' | '__RIM_GROUP_COMMANDS_OWNED';

interface FlagLease {
  readonly previous: boolean | undefined;
  readonly parent: FlagLease | null;
  active: boolean;
}

const flagOwners = new WeakMap<GroupSurfaceWindow, Map<FlagKey, FlagLease>>();

function installFlag(win: GroupSurfaceWindow, key: FlagKey): () => void {
  let owners = flagOwners.get(win);
  if (!owners) {
    owners = new Map<FlagKey, FlagLease>();
    flagOwners.set(win, owners);
  }
  const registeredParent = owners.get(key) || null;
  const parent = registeredParent?.active && win[key] === true ? registeredParent : null;
  const lease: FlagLease = { previous: win[key], parent, active: true };
  owners.set(key, lease);
  win[key] = true;

  return () => {
    if (!lease.active) return;
    lease.active = false;
    // An older lease may be disposed while a newer lease still owns this flag.
    // Mark the parent inactive, but leave the live owner's public flag untouched.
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
    if (fallback === undefined) delete win[key];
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

export function bindGroupsSurface({
  client,
  getUser,
  getConversations,
  notify,
  logger = null,
  container,
  lifecycle = null,
  documentRef = globalThis.document,
  windowRef = globalThis.window as GroupSurfaceWindow
}: BindGroupsSurfaceOptions) {
  const win = windowRef;
  const doc = documentRef;
  const safeNotify: NonNullable<GroupCommandServiceOptions['notify']> = (...args: unknown[]): void => {
    try { notify?.(...args); }
    catch (error) {
      try { logger?.warn?.('group.notify.failed', { message: errorMessage(error) }); }
      catch { /* notification and diagnostics must not break committed commands */ }
    }
  };
  const cleanups: Array<() => void> = [];
  let disposed = false;
  const route = (key: RouteKey, handler: RouteHandler): void => {
    cleanups.push(installRoute(win, key, handler));
  };
  const report = <T extends { readonly ok?: boolean; readonly error?: unknown }>(
    result: T | null | undefined
  ) => reportGroupCommand(result, { notify: safeNotify, logger });

  const groupSettings = new GroupSettingsController({
    repository: container.get('groupRepository') as GroupSettingsRepository,
    getUser,
    documentRef: doc,
    windowRef: win as unknown as GroupSettingsWindow,
    logger,
    notify: safeNotify
  });
  container.value('groupSettings', groupSettings);
  cleanups.push(installFlag(win, '__RIM_GROUP_SETTINGS_OWNED'));
  route('rimOpenGroupSettings', id => groupSettings.open(id));

  const zladenConsole = new ZladenGroupConsoleController({
    client: client as unknown as ZladenConsoleClient,
    getUser: getUser as (() => ZladenConsoleUser | null | undefined) | undefined,
    zladenService: container.get('zladenBot') as { getPublicProfile?: () => Promise<{ ok?: boolean; value?: { username?: string | null } | null; error?: { message?: string } }> } | null,
    notify: safeNotify,
    documentRef: doc,
    windowRef: win as unknown as ZladenConsoleWindow,
    logger
  });
  container.value('zladenGroupConsole', zladenConsole);
  route('rimOpenZladenConsole', id => zladenConsole.open(id));

  const groupCommands = new GroupCommandService({
    client: client ?? undefined,
    getUser,
    getConversations,
    notify: safeNotify,
    closeModal: () => { win.closeModal?.(); },
    afterCreate: async id => {
      await win.loadConversations?.();
      if (id) await win.openConversation?.(id);
    },
    reopenSettings: async id => { await win.rimOpenGroupSettings?.(id); },
    openConversation: async id => { await win.openConversation?.(id); },
    reloadConversations: async () => { await win.loadConversations?.(); },
    logger
  } satisfies GroupCommandServiceOptions);
  container.value('groupCommands', groupCommands);
  cleanups.push(installFlag(win, '__RIM_GROUP_COMMANDS_OWNED'));

  const groupDirectory = new GroupDirectoryController({
    repository: container.get('groupDirectoryRepository') as GroupDirectoryRepositoryPort,
    groupCommands: groupCommands as unknown as GroupDirectoryCommandsPort,
    getUser,
    notify: safeNotify,
    documentRef: doc,
    windowRef: win,
    logger: logger as unknown as GroupDirectoryLogger | null
  });
  container.value('groupDirectory', groupDirectory);
  route('rimOpenGroupDirectory', () => groupDirectory.open());

  route('rimJoinPublicGroup', async id => {
    const result = report(await groupCommands.joinPublic(id));
    if (result?.ok) safeNotify('Вы вступили в группу.');
    return result;
  });

  route('rimSaveGroupSettings', async id => {
    const result = report(await groupCommands.saveSettings(id, {
      title: (doc.getElementById('rimGroupTitle') as HTMLInputElement | null)?.value,
      description: (doc.getElementById('rimGroupDesc') as HTMLInputElement | null)?.value || '',
      isPrivate: (doc.getElementById('rimGroupPrivate') as HTMLInputElement | null)?.checked !== false
    }));
    if (result?.ok) safeNotify('Настройки группы сохранены.');
    return result;
  });

  route('rimGroupAddMember', async (id, username = null) => {
    const input = (doc.getElementById('rimGroupAddUsername') as HTMLInputElement | null)?.value;
    const result = report(await groupCommands.addMember(id, username ?? input));
    if (result?.ok) safeNotify('Участник добавлен.');
    return result;
  });

  route('rimGroupAddZladen', async id => {
    const zladen = container.get('zladenBot') as {
      getPublicProfile?: () => Promise<{ ok?: boolean; value?: { username?: string | null } | null; error?: { message?: string } }>;
    } | null;
    if (typeof zladen?.getPublicProfile !== 'function') {
      safeNotify('Не удалось получить профиль Злыди.');
      return null;
    }
    const profile = await zladen.getPublicProfile();
    if (!profile?.ok || !profile.value?.username) {
      safeNotify(profile?.error?.message || 'Профиль Злыди пока недоступен.');
      return profile;
    }
    const result = report(await groupCommands.addMember(id, profile.value.username));
    if (result?.ok) safeNotify('Злыдя добавлен в группу. Он представится первым сообщением.');
    return result;
  });

  route('rimGroupRemoveMember', async (id, userId) => report(await groupCommands.removeMember(id, userId)));
  route('rimGroupSetRole', async (id, userId) => {
    const role = (doc.getElementById('rimGroupRole-' + userId) as HTMLSelectElement | null)?.value;
    return report(await groupCommands.setRole(id, userId, role));
  });
  route('rimGroupLeave', async id => report(await groupCommands.leave(id)));
  route('rimUploadGroupAvatar', async id => {
    const file = (doc.getElementById('rimGroupAvatarFile') as HTMLInputElement | null)?.files?.[0];
    return report(await groupCommands.uploadAvatar(id, file));
  });

  route('rimGroupMakeInvite', async id => {
    const result = report(await groupCommands.createInvite(id));
    const value = (result as typeof result & { value?: unknown } | null)?.value;
    if (result?.ok && value != null) {
      const code = String(value);
      try { await win.navigator?.clipboard?.writeText(code); } catch { /* clipboard is optional */ }
      safeNotify('Код приглашения создан: ' + code);
    }
    return result;
  });

  route('rimCopyGroupInvite', async code => {
    try {
      if (!win.navigator?.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await win.navigator.clipboard.writeText(String(code));
      safeNotify('Код приглашения скопирован.');
    } catch {
      safeNotify('Код: ' + String(code));
    }
  });

  route('rimGroupRevokeInvite', async id => report(await groupCommands.revokeInvite(id)));
  route('rimGroupTransferOwner', async id => {
    const username = win.prompt?.('Username нового владельца (он должен быть участником группы):');
    if (username == null) return;
    const result = report(await groupCommands.transferOwner(id, username));
    const value = (result as typeof result & { value?: unknown } | null)?.value;
    if (result?.ok && !(value && typeof value === 'object' && 'cancelled' in value && value.cancelled)) {
      safeNotify('Владение передано.');
    }
    return result;
  });

  route('rimJoinGroupByInvite', async () => {
    const code = win.prompt?.('Вставьте код приглашения в группу:');
    if (code == null) return;
    const result = report(await groupCommands.joinByInvite(code));
    if (result?.ok && !(result.value && typeof result.value === 'object' && 'cancelled' in result.value && result.value.cancelled)) {
      safeNotify('Вы вступили в группу.');
    }
    return result;
  });

  // Keep command routes and controller lifetimes under one idempotent disposer.
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    groupDirectory.dispose();
    groupSettings.dispose();
    zladenConsole.dispose();
  };
  lifecycle?.add?.(dispose);

  try { logger?.info?.('composition.groupsSurface.bound', {}); } catch { /* logging is non-critical */ }
  return { groupSettings, groupCommands, groupDirectory, zladenConsole, dispose };
}
