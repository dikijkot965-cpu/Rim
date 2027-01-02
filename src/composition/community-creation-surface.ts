import { CommunityCreationService } from '../application/community-creation-service.js';
import type {
  GroupCreationCommand,
  ChannelCreationCommand
} from '../application/community-creation-service.ts';

export interface CommunityCreationWindow {
  [key: string]: unknown;
  showModal?: (html: string) => unknown;
  closeModal?: () => unknown;
  rimOpenGroupDirectory?: () => unknown;
  newSecretDirectChat?: () => unknown;
}
export interface CommunityCreationProfileQuery {
  select(columns: string): CommunityCreationProfileQuery;
  eq(column: string, value: string): CommunityCreationProfileQuery;
  maybeSingle(): Promise<{ data: { id?: string } | null; error: unknown | null }>;
}
export interface CommunityCreationClient {
  from(table: 'profiles'): CommunityCreationProfileQuery;
}
export interface CommunityCreationContainer {
  value?(key: string, value: unknown): unknown;
  get?(key: 'zladenBot'): {
    getPublicProfile?: () => Promise<{ ok: boolean; value?: { username?: string | null } | null }>;
  } | undefined;
}
export interface CommunityCreationLifecycle {
  add?(cleanup: () => void): unknown;
}
export interface CommunityCreationLogger {
  [level: string]: ((event: string, details?: Record<string, unknown>) => unknown) | undefined;
}
export interface CommunityCreationResult {
  readonly ok?: boolean;
  readonly error?: { readonly message?: string } | null;
}
export interface CommunityCreationSurfaceOptions {
  readonly client?: CommunityCreationClient | null;
  readonly groupCommands?: GroupCreationCommand | null;
  readonly channelCommands?: ChannelCreationCommand | null;
  readonly notify?: (message: string) => unknown;
  readonly logger?: CommunityCreationLogger | null;
  readonly container?: CommunityCreationContainer | null;
  readonly lifecycle?: CommunityCreationLifecycle | null;
  readonly documentRef?: Document | null;
  readonly windowRef?: CommunityCreationWindow | null;
}
export function bindCommunityCreationSurface({
  client, groupCommands, channelCommands, notify = () => {}, logger = null,
  container, lifecycle, documentRef = globalThis.document,
  windowRef = globalThis.window as unknown as CommunityCreationWindow
}: CommunityCreationSurfaceOptions = {}) {
  const win: CommunityCreationWindow = windowRef ?? {};
  const doc = documentRef;
  const getElement = <T extends HTMLElement>(id: string): T | null => doc?.getElementById?.(id) as T | null;
  const modalRoot = getElement<HTMLElement>('modalRoot');
  const safeLog = (level: string, event: string, details: Record<string, unknown> = {}) => {
    try { logger?.[level]?.(event, details); } catch { /* diagnostics are non-critical */ }
  };
  const safeNotify = (message: string) => {
    try { notify(message); }
    catch (error: unknown) { safeLog('warn', 'community.create.notify_failed', { message: error instanceof Error ? error.message : String(error) }); }
  };

  const runExternalAction = (
    action: (() => unknown) | undefined,
    actionName: string,
    unavailableMessage: string
  ): void => {
    try { win.closeModal?.(); }
    catch (error: unknown) {
      safeLog('warn', 'community.create.modal_close_failed', {
        action: actionName,
        message: error instanceof Error ? error.message : String(error)
      });
    }
    if (!action) { safeNotify(unavailableMessage); return; }
    void Promise.resolve().then(action).catch((error: unknown) => {
      safeLog('warn', 'community.create.external_action_failed', {
        action: actionName,
        message: error instanceof Error ? error.message : String(error)
      });
      safeNotify(unavailableMessage);
    });
  };

  const service = new CommunityCreationService({ groupCommands, channelCommands });
  let submitting = false;
  container?.value?.('communityCreation', service);
  const renderKind = () => {
    const kind = getElement<HTMLSelectElement>('rimCommunityKind')?.value || 'group', group = kind === 'group';
    const groupFields = getElement<HTMLElement>('rimCommunityGroupFields'), channelFields = getElement<HTMLElement>('rimCommunityChannelFields');
    if (groupFields) groupFields.hidden = !group;
    if (channelFields) channelFields.hidden = group;
    const title = getElement<HTMLInputElement>('rimCommunityTitle');
    if (title) { title.placeholder = group ? 'Название группы' : 'Название канала'; title.maxLength = group ? 60 : 80; }
    const heading = getElement<HTMLElement>('rimCommunityHeading');
    if (heading) heading.textContent = group ? 'Новая группа' : 'Новый канал';
    const button = getElement<HTMLButtonElement>('rimCommunitySubmit');
    if (button) button.textContent = group ? 'Создать группу' : 'Создать канал';
  };
  const renderVisibility = () => {
    const visibility = getElement<HTMLSelectElement>('rimCommunityVisibility')?.value || 'private';
    const hint = getElement<HTMLElement>('rimCommunityVisibilityHint');
    const hints: Record<string, string> = {
      public: 'Объект виден в каталоге и доступен для поиска.',
      private: 'Объект закрыт от публичного каталога. Доступ выдаётся участникам или по приглашению.',
      secret: 'Секретный режим: закрытый доступ и обязательное сквозное шифрование E2E с момента создания.'
    };
    if (hint) hint.textContent = hints[visibility] || hints.private;
    const bot = getElement<HTMLInputElement>('rimCommunityAddZladen');
    if (bot && visibility === 'secret') { bot.checked = false; bot.disabled = true; }
    else if (bot) bot.disabled = false;
  };
  const open = (kind = 'group'): boolean => {
    if (typeof win?.showModal !== 'function') { safeNotify('Не удалось открыть форму: модуль окон ещё не загружен.'); return false; }
    const initialKind = kind === 'channel' ? 'channel' : 'group';
    const shown = win.showModal(
      '<section class="rim-community-create" aria-labelledby="rimCommunityHeading">' +
      '<div class="rim-community-create-kicker">СОЗДАНИЕ СООБЩЕСТВА</div>' +
      '<button class="action-btn rim-community-directory-open" type="button" data-rim-community-directory>Найти публичную группу</button>' +
      '<h2 class="modal-title" id="rimCommunityHeading">' + (initialKind === 'group' ? 'Новая группа' : 'Новый канал') + '</h2>' +
      '<button class="action-btn" type="button" style="width:100%;margin-bottom:12px" data-rim-community-secret-direct>Создать секретный чат с пользователем</button>' +
      '<p class="feature-small">Секретный личный чат создаётся сразу у обоих участников, без подтверждения собеседника.</p>' +
      '<label class="field-label" for="rimCommunityKind">Что создаём</label>' +
      '<select class="field rim-community-select" id="rimCommunityKind"><option value="group" ' + (initialKind === 'group' ? 'selected' : '') + '>Группа</option><option value="channel" ' + (initialKind === 'channel' ? 'selected' : '') + '>Канал</option></select>' +
      '<label class="field-label" for="rimCommunityVisibility">Тип доступа</label>' +
      '<select class="field rim-community-select" id="rimCommunityVisibility"><option value="public">Публичный</option><option value="private" selected>Частный</option><option value="secret">Секретный · E2E</option></select>' +
      '<p class="rim-community-visibility-hint" id="rimCommunityVisibilityHint">Объект закрыт от публичного каталога. Доступ выдаётся участникам или по приглашению.</p>' +
      '<label class="field-label" for="rimCommunityTitle">Название</label><input class="field" id="rimCommunityTitle" maxlength="' + (initialKind === 'group' ? '60' : '80') + '" placeholder="' + (initialKind === 'group' ? 'Название группы' : 'Название канала') + '" autocomplete="off" required>' +
      '<div id="rimCommunityGroupFields" ' + (initialKind === 'group' ? '' : 'hidden') + '><label class="field-label" for="rimCommunityMembers">Участники по username (через запятую, необязательно)</label><input class="field" id="rimCommunityMembers" maxlength="1200" placeholder="username1, username2" autocomplete="off"><label class="rim-community-zladen"><input id="rimCommunityAddZladen" type="checkbox" checked> Добавить Злыдю в группу</label></div>' +
      '<div id="rimCommunityChannelFields" ' + (initialKind === 'channel' ? '' : 'hidden') + '><label class="field-label" for="rimCommunityDescription">Описание канала</label><textarea class="field" id="rimCommunityDescription" maxlength="1000" rows="3" placeholder="О чём этот канал?"></textarea><label class="field-label" for="rimCommunityUsername">Адрес канала (необязательно)</label><input class="field" id="rimCommunityUsername" maxlength="32" placeholder="channel_name" autocomplete="off"></div>' +
      '<label class="field-label" for="rimCommunityAvatar">Аватар (необязательно, до 3 МБ)</label><input class="field" id="rimCommunityAvatar" type="file" accept="image/jpeg,image/png,image/webp,image/gif">' +
      '<div class="rim-community-create-actions"><button class="action-btn" type="button" data-rim-community-cancel>Отмена</button><button class="primary-btn rim-community-submit" type="button" id="rimCommunitySubmit" data-rim-community-submit>' + (initialKind === 'group' ? 'Создать группу' : 'Создать канал') + '</button></div></section>'
    );
    if (shown === false) { safeNotify('Не удалось открыть окно создания: контейнер диалогов недоступен.'); return false; }
    renderKind(); renderVisibility(); return true;
  };
  const submit = async (): Promise<CommunityCreationResult> => {
    const kind = getElement<HTMLSelectElement>('rimCommunityKind')?.value || 'group';
    const visibility = getElement<HTMLSelectElement>('rimCommunityVisibility')?.value || 'private';
    const title = getElement<HTMLInputElement>('rimCommunityTitle')?.value || '';
    const memberUsernames = String(getElement<HTMLInputElement>('rimCommunityMembers')?.value || '').split(',').map(value => value.trim()).filter(Boolean);
    let zladenWarning = false;
    if (kind === 'group' && visibility !== 'secret' && getElement<HTMLInputElement>('rimCommunityAddZladen')?.checked) {
      try {
        const profile = await container?.get?.('zladenBot')?.getPublicProfile?.();
        const username = profile?.ok ? profile.value?.username : null;
        if (username && client) {
          const lookup = await client.from('profiles').select('id').eq('username', username).maybeSingle();
          if (!lookup.error && lookup.data?.id) memberUsernames.push(username); else zladenWarning = true;
        } else zladenWarning = true;
      } catch (error: unknown) { safeLog('warn', 'community.create.zladen_lookup_failed', { message: error instanceof Error ? error.message : String(error) }); zladenWarning = true; }
    }
    const result = await service.create({
      kind, visibility, title, memberUsernames,
      description: getElement<HTMLTextAreaElement>('rimCommunityDescription')?.value || '',
      username: getElement<HTMLInputElement>('rimCommunityUsername')?.value || null,
      avatarFile: getElement<HTMLInputElement>('rimCommunityAvatar')?.files?.[0] || null
    }) as CommunityCreationResult;
    if (!result?.ok) {
      const message = result?.error?.message || 'Не удалось создать сообщество.';
      safeLog('warn', 'community.create.failed', { kind, visibility, message }); safeNotify(message); return result;
    }
    if (visibility === 'secret') safeNotify(kind === 'group' ? 'Секретная группа создана. E2E-шифрование обязательно.' : 'Секретный канал создан. E2E-шифрование обязательно.');
    else safeNotify((kind === 'group' ? 'Группа' : 'Канал') + ' создан' + (kind === 'group' ? 'а.' : '.'));
    // The command adapters own modal closure after a successful server mutation.
    // Keeping closure there prevents the surface and adapter from closing twice.
    if (zladenWarning) safeNotify('Сообщество создано, но профиль Злыди не удалось добавить автоматически.');
    return result;
  };
  const runSubmit = (button: HTMLButtonElement | null = null): Promise<unknown> => {
    if (submitting) return Promise.resolve(null);
    submitting = true;
    const target = button || getElement<HTMLButtonElement>('rimCommunitySubmit') as HTMLButtonElement | null;
    const previousText = target?.textContent;
    if (target) {
      target.disabled = true;
      target.setAttribute?.('aria-busy', 'true');
      target.textContent = 'Создаём…';
    }
    return Promise.resolve().then(submit).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error ?? '');
      safeLog('error', 'community.create.unhandled', { message });
      safeNotify('Не удалось создать сообщество: ' + message);
      return { ok: false, error };
    }).finally(() => {
      submitting = false;
      try {
        if (target?.isConnected) {
          target.disabled = false;
          target.removeAttribute?.('aria-busy');
          target.textContent = previousText ?? '';
        }
      } catch (error: unknown) {
        safeLog('warn', 'community.create.button_cleanup_failed', { message: error instanceof Error ? error.message : String(error) });
      }
    });
  };
  const onClick = (event: Event) => {
    const target = event.target as Element | null;
    const directory = target?.closest?.('[data-rim-community-directory]');
    if (directory && modalRoot?.contains?.(directory)) {
      event.preventDefault();
      runExternalAction(
        typeof win.rimOpenGroupDirectory === 'function' ? () => win.rimOpenGroupDirectory?.() : undefined,
        'open_group_directory',
        'Каталог групп временно недоступен.'
      );
      return;
    }
    const secretDirect = target?.closest?.('[data-rim-community-secret-direct]');
    if (secretDirect && modalRoot?.contains?.(secretDirect)) {
      event.preventDefault();
      runExternalAction(
        typeof win.newSecretDirectChat === 'function' ? () => win.newSecretDirectChat?.() : undefined,
        'new_secret_direct_chat',
        'Создание секретного чата временно недоступно.'
      );
      return;
    }
    const cancel = target?.closest?.('[data-rim-community-cancel]');
    if (cancel && modalRoot?.contains?.(cancel)) { event.preventDefault(); win.closeModal?.(); return; }
    const button = target?.closest?.('[data-rim-community-submit]') as HTMLButtonElement | null;
    if (!button || !modalRoot?.contains?.(button) || submitting) return;
    event.preventDefault();
    void runSubmit(button);
  };
  const onChange = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (target?.id === 'rimCommunityKind') renderKind();
    if (target?.id === 'rimCommunityVisibility') renderVisibility();
  };
  modalRoot?.addEventListener?.('click', onClick);
  modalRoot?.addEventListener?.('change', onChange);
  const routes: Array<[string, (kind?: string) => unknown]> = [
    ['rimOpenCommunityCreate', open],
    ['newGroupChat', () => open('group')],
    ['createChannel', () => open('channel')],
    ['rimCreateCommunity', () => runSubmit()]
  ];
  const previousRoutes = new Map<string, unknown>();
  for (const [key, handler] of routes) {
    previousRoutes.set(key, win[key]);
    win[key] = handler;
  }
  lifecycle?.add?.(() => {
    modalRoot?.removeEventListener?.('click', onClick);
    modalRoot?.removeEventListener?.('change', onChange);
    for (const [key, handler] of [...routes].reverse()) {
      if (win[key] !== handler) continue;
      const previous = previousRoutes.get(key);
      if (previous === undefined) delete win[key];
      else win[key] = previous;
    }
  });
  safeLog('info', 'composition.communityCreation.bound', {});
  return { service, open };
}
