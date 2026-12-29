import { renderChannelSettingsShell, renderChannelMembers, renderChannelModeration, renderGroupOptions, renderChannelInvites } from './channel-settings-renderer.ts';
export { renderChannelSettingsShell, renderChannelMembers, renderChannelModeration, renderGroupOptions, renderChannelInvites } from './channel-settings-renderer.ts';

export interface ChannelSettingsChannel {
  id: string | number;
  owner_id: string | number;
  title?: string | null;
  description?: string | null;
  username?: string | null;
  avatar_url?: string | null;
  e2e_mode?: string | null;
  is_public?: boolean;
  discussion_conversation_id?: string | number | null;
  [key: string]: unknown;
}
export interface ChannelSettingsAncillary {
  groups: any[]; members: any[]; invites: any[]; moderation: any[];
  groupsError?: unknown; invitesError?: unknown; moderationError?: unknown;
}
export interface ChannelSettingsResult<T> { ok: boolean; value: T; error?: any; }
export interface ChannelSettingsRepository {
  client?: any;
  canManage(channel: ChannelSettingsChannel, userId: string | number): Promise<ChannelSettingsResult<boolean>>;
  getAncillary(channelId: string | number, options: { includeInvites: boolean }): Promise<ChannelSettingsResult<ChannelSettingsAncillary>>;
}
export interface ChannelSettingsControllerOptions {
  repository: ChannelSettingsRepository;
  getUser?: () => { id?: string | number | null } | null;
  getChannel?: () => ChannelSettingsChannel | null;
  documentRef?: Document;
  windowRef?: any;
  logger?: { warn?: (event: string, context?: Record<string, unknown>) => void } | null;
  showModal?: ((html: string) => void) | null;
  notify?: ((message: string) => void) | null;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  } as Record<string, string>)[character]);
}
/** Owns channel-settings open/read/render. Mutations stay on legacy window commands. */
export class ChannelSettingsController {
  declare repository: ChannelSettingsRepository;
  declare getUser: ChannelSettingsControllerOptions['getUser'];
  declare getChannel: ChannelSettingsControllerOptions['getChannel'];
  declare document: Document;
  declare window: any;
  declare logger: ChannelSettingsControllerOptions['logger'];
  declare showModal: (html: string) => void;
  declare notify: (message: string) => void;
  declare requestSequence: number;
  declare clickHandler: (event: any) => void;
  declare changeHandler: (event: any) => void;
  declare inputHandler: (event: any) => void;
  declare boundRoot: any;

  constructor({
    repository,
    getUser,
    getChannel,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null,
    showModal = null,
    notify = null
  }: ChannelSettingsControllerOptions) {
    this.repository = repository;
    this.getUser = getUser;
    this.getChannel = getChannel || (() => this.window?.currentChannel || null);
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.notify = notify || ((message) => {
      const fn = this.window?.toast || this.window?.notify || this.window?.notifyMsg;
      if (typeof fn === 'function') fn(String(message ?? 'Неизвестная ошибка'));
      else console.info(String(message ?? 'Неизвестная ошибка'));
    });
    this.requestSequence = 0;
    this.clickHandler = this.#onClick.bind(this);
    this.changeHandler = this.#onChange.bind(this);
    this.inputHandler = this.#onInput.bind(this);
    this.boundRoot = null;
  }

  #say(message: string): void {
    this.notify(message);
  }

  #bindRoot(root: any): void {
    if (this.boundRoot === root) return;
    this.boundRoot?.removeEventListener?.('click', this.clickHandler);
    this.boundRoot?.removeEventListener?.('change', this.changeHandler);
    this.boundRoot?.removeEventListener?.('input', this.inputHandler);
    this.boundRoot = root;
    this.boundRoot?.addEventListener?.('click', this.clickHandler);
    this.boundRoot?.addEventListener?.('change', this.changeHandler);
    this.boundRoot?.addEventListener?.('input', this.inputHandler);
  }

  #onClick(event: any): void {
    const tab = event.target?.closest?.('[data-rim-cs-tab]');
    if (tab && this.boundRoot?.contains?.(tab)) {
      const target = String(tab.dataset.rimCsTab || 'general');
      this.boundRoot.querySelectorAll?.('[data-rim-cs-panel]')?.forEach?.((panel: any) => {
        panel.hidden = panel.dataset.rimCsPanel !== target;
      });
      this.boundRoot.querySelectorAll?.('[data-rim-cs-tab]')?.forEach?.((button: any) => {
        const active = button === tab;
        button.classList?.toggle?.('is-active', active);
        button.setAttribute?.('aria-selected', String(active));
        button.tabIndex = active ? 0 : -1;
        if (active) button.setAttribute?.('aria-current', 'page');
        else button.removeAttribute?.('aria-current');
      });
      tab.focus?.();
      event.preventDefault?.();
      return;
    }
    const el = event.target?.closest?.('[data-rim-cs-action]');
    if (!el || !this.boundRoot?.contains?.(el)) return;
    const action = el.dataset.rimCsAction;
    if (action === 'upload-avatar') return;

    switch (action) {
      case 'pick-avatar':
        this.document?.getElementById?.('rimChannelAvatarFile')?.click();
        break;
      case 'save':
        this.window?.rimSaveChannelSettings?.();
        break;
      case 'close':
        this.window?.closeModal?.();
        break;
      case 'moderate':
        this.window?.rimModerateChannel?.(el.dataset.channelId, el.dataset.userId, el.dataset.modAction);
        break;
      case 'unrestrict':
        this.window?.rimChannelUnrestrict?.(el.dataset.channelId, el.dataset.userId, el.dataset.modAction);
        break;
      case 'create-invite':
        if (typeof this.window?.rimOpenChannelInviteCreator === 'function') this.window.rimOpenChannelInviteCreator();
        else this.window?.rimChannelCreateInvite?.();
        break;
      case 'copy-invite':
        this.window?.rimChannelCopyInvite?.(el.dataset.inviteCode || '');
        break;
      case 'revoke-invite':
        this.window?.rimChannelRevokeInvite?.(el.dataset.inviteId || '');
        break;
      case 'set-role':
        this.window?.rimSetChannelMemberRoleByName?.();
        break;
      case 'telegram-bridge-create':
        void this.#createTelegramBridge(el);
        break;
      case 'telegram-bridge-toggle':
        void this.#setTelegramBridgeActive(el);
        break;
      case 'telegram-bridge-direction':
        void this.#setTelegramBridgeDirection(el);
        break;
      case 'telegram-bridge-delete':
        void this.#deleteTelegramBridge(el);
        break;
      default:
        break;
    }
  }

  async #invokeTelegramBridge(body: Record<string, unknown>): Promise<any> {
    const functions = this.repository?.client?.functions;
    const invoke = functions?.invoke;
    if (typeof invoke !== 'function') throw new Error('Telegram Bridge API недоступен. Обновите клиент РИМа.');
    let response;
    try {
      response = await invoke.call(functions, 'telegram-channel-bridge', { body });
    } catch (error: any) {
      if (/failed to fetch|networkerror|load failed/i.test(String(error?.message || ''))) {
        throw new Error('Не удалось связаться с Telegram Bridge. Проверьте подключение к интернету и повторите попытку.');
      }
      throw error;
    }
    const { data, error } = response || {};
    if (error) {
      let payload = null;
      try {
        if (error.context && typeof error.context.clone === 'function') payload = await error.context.clone().json();
      } catch { /* non-JSON error response */ }
      if (payload?.error) {
        const mapped = this.#telegramBridgeError(payload.error);
        const retry = Number(payload.retry_after);
        throw new Error(retry > 0 ? mapped + ' Повторите через ' + retry + ' сек.' : mapped);
      }
      if (/failed to fetch|networkerror|load failed/i.test(String(error.message || ''))) {
        throw new Error('Не удалось связаться с Telegram Bridge. Проверьте подключение к интернету и повторите попытку.');
      }
      throw error;
    }
    if (data?.error) throw new Error(this.#telegramBridgeError(data.error));
    return data;
  }

  #telegramBridgeError(code: string): string {
    const messages: Record<string, string> = {
      telegram_bot_must_be_channel_admin: 'Добавьте Telegram-бота администратором исходного канала и повторите попытку.',
      telegram_source_must_be_a_channel: 'Укажите именно Telegram-канал, а не группу или пользователя.',
      e2e_channels_cannot_be_mirrored: 'В канал с обязательным E2E-шифрованием нельзя передавать открытые публикации.',
      rim_channel_not_owned: 'Подключать Telegram-источник может только владелец канала RIM.',
      telegram_bot_token_missing: 'В Supabase не настроен токен Telegram-бота.',
      telegram_webhook_rate_limited: 'Telegram временно ограничил настройку webhook. Подождите несколько секунд и повторите попытку.',
      telegram_api_timeout: 'Telegram не ответил вовремя. Проверьте соединение и повторите попытку.',
      telegram_api_unavailable: 'Сервер RIM не смог связаться с Telegram. Проверьте доступность Telegram и повторите попытку.',
      telegram_api_rate_limited: 'Telegram временно ограничил запросы бота. Повторите попытку чуть позже.',
      invalid_telegram_chat_or_rim_channel: 'Проверьте username Telegram-канала и выбранный канал RIM.'
    };
    return messages[code] || code || 'Не удалось выполнить операцию Telegram Bridge.';
  }

  async #loadTelegramBridges(root: any, channel: ChannelSettingsChannel): Promise<void> {
    const output = root?.querySelector?.('#rimTelegramBridgeList');
    if (!output) return;
    output.textContent = 'Загружаем подключения…';
    try {
      const result = await this.#invokeTelegramBridge({ action: 'list' });
      if (!root.isConnected || String(this.getChannel?.()?.id) !== String(channel.id)) return;
      const bridges = (Array.isArray(result.bridges) ? result.bridges : [])
        .filter((item: any) => String(item.rim_channel_id) === String(channel.id));
      if (!bridges.length) {
        output.innerHTML = '<p class="rim-cs-hint">Telegram-источники пока не подключены.</p>';
        return;
      }
      output.innerHTML = bridges.map((item: any) => {
        const title = escapeHtml(item.telegram_title || item.telegram_username || String(item.telegram_chat_id));
        const source = escapeHtml(item.telegram_username ? '@' + item.telegram_username : String(item.telegram_chat_id));
        const status = item.is_active ? 'Активен' : 'Приостановлен';
        const direction = item.sync_rim_to_telegram === false ? 'Telegram → RIM' : 'двусторонняя синхронизация';
        const toggleLabel = item.is_active ? 'Приостановить' : 'Включить';
        const outboundEnabled = item.sync_rim_to_telegram !== false;
        const directionLabel = outboundEnabled ? 'Отключить RIM → Telegram' : 'Включить RIM → Telegram';
        return `<div class="rim-cs-telegram-bridge-row">
          <div class="rim-cs-telegram-bridge-copy"><b>${title}</b><small>${source} · ${status} · ${direction}</small></div>
          <div class="rim-channel-member-actions">
            <button class="action-btn" type="button" data-rim-cs-action="telegram-bridge-direction" data-bridge-id="${escapeHtml(item.id)}" data-next-enabled="${String(!outboundEnabled)}">${directionLabel}</button>
            <button class="action-btn" type="button" data-rim-cs-action="telegram-bridge-toggle" data-bridge-id="${escapeHtml(item.id)}" data-next-active="${String(!item.is_active)}">${toggleLabel}</button>
            <button class="action-btn danger-btn" type="button" data-rim-cs-action="telegram-bridge-delete" data-bridge-id="${escapeHtml(item.id)}">Удалить</button>
          </div>
        </div>`;
      }).join('');
    } catch (error: any) {
      if (root?.isConnected) output.innerHTML = `<p class="notice">${escapeHtml(error?.message || 'Не удалось загрузить подключения.')}</p>`;
      this.logger?.warn?.('channels.telegram_bridge.list.failed', { message: error?.message });
    }
  }

  async #createTelegramBridge(button: any): Promise<void> {
    const root = this.boundRoot;
    const channel = this.getChannel?.();
    const input = root?.querySelector?.('#rimTelegramBridgeSource');
    const rawSource = String(input?.value || '').trim();
    const source = rawSource.replace(/^https?:\/\/(?:www\.)?t\.me\//i, '').replace(/^t\.me\//i, '').replace(/\/+$/, '');
    const normalizedSource = /^-?[0-9]+$/.test(source) ? source : (source.startsWith('@') ? source : '@' + source);
    if (!channel?.id || !source) { this.#say('Укажите @username, ссылку t.me/username или числовой ID Telegram-канала.'); return; }
    if (!/^-?[0-9]+$/.test(normalizedSource) && !/^@[A-Za-z0-9_]{5,32}$/.test(normalizedSource)) {
      this.#say('Проверьте ссылку или username Telegram-канала.'); return;
    }
    if (button?.disabled) return;
    if (button) { button.disabled = true; button.textContent = 'Подключаем…'; }
    try {
      await this.#invokeTelegramBridge({
        action: 'create',
        telegram_chat_id: normalizedSource,
        rim_channel_id: channel.id,
        sync_edits: true,
        include_source_link: true,
        sync_rim_to_telegram: true
      });
      if (input) input.value = '';
      this.#say('Telegram-канал подключён. Webhook настроен автоматически.');
      await this.#loadTelegramBridges(root, channel);
    } catch (error: any) {
      this.#say(error?.message || 'Не удалось подключить Telegram-канал.');
      this.logger?.warn?.('channels.telegram_bridge.create.failed', { message: error?.message });
    } finally {
      if (button?.isConnected) { button.disabled = false; button.textContent = 'Подключить Telegram-канал'; }
    }
  }

  async #setTelegramBridgeActive(button: any): Promise<void> {
    const root = this.boundRoot;
    const channel = this.getChannel?.();
    const bridgeId = button?.dataset?.bridgeId;
    if (!bridgeId || !channel?.id) return;
    button.disabled = true;
    try {
      await this.#invokeTelegramBridge({
        action: 'set_active',
        bridge_id: bridgeId,
        is_active: button.dataset.nextActive === 'true'
      });
      await this.#loadTelegramBridges(root, channel);
    } catch (error: any) {
      this.#say(error?.message || 'Не удалось изменить состояние подключения.');
    } finally {
      if (button?.isConnected) button.disabled = false;
    }
  }

  async #setTelegramBridgeDirection(button: any): Promise<void> {
    const root = this.boundRoot;
    const channel = this.getChannel?.();
    const bridgeId = button?.dataset?.bridgeId;
    if (!bridgeId || !channel?.id) return;
    button.disabled = true;
    try {
      await this.#invokeTelegramBridge({
        action: 'set_direction',
        bridge_id: bridgeId,
        sync_rim_to_telegram: button.dataset.nextEnabled === 'true'
      });
      await this.#loadTelegramBridges(root, channel);
      this.#say(button.dataset.nextEnabled === 'true'
        ? 'Публикации RIM будут отправляться в Telegram.'
        : 'Исходящая публикация RIM в Telegram отключена.');
    } catch (error: any) {
      this.#say(error?.message || 'Не удалось изменить направление синхронизации.');
    } finally {
      if (button?.isConnected) button.disabled = false;
    }
  }

  async #deleteTelegramBridge(button: any): Promise<void> {
    const root = this.boundRoot;
    const channel = this.getChannel?.();
    const bridgeId = button?.dataset?.bridgeId;
    if (!bridgeId || !channel?.id) return;
    if (typeof this.window?.confirm === 'function' && !this.window.confirm('Удалить связь Telegram с этим каналом RIM?')) return;
    button.disabled = true;
    try {
      await this.#invokeTelegramBridge({ action: 'delete', bridge_id: bridgeId });
      this.#say('Связь Telegram удалена.');
      await this.#loadTelegramBridges(root, channel);
    } catch (error: any) {
      this.#say(error?.message || 'Не удалось удалить подключение.');
    } finally {
      if (button?.isConnected) button.disabled = false;
    }
  }

  #onInput(event: any): void {
    if (event.target?.id === 'rimChannelMemberSearch') this.#filterMembers();
  }

  #filterMembers(): void {
    const root = this.boundRoot;
    if (!root) return;
    const query = String(root.querySelector?.('#rimChannelMemberSearch')?.value || '').trim().toLocaleLowerCase('ru-RU');
    const role = root.querySelector?.('#rimChannelMemberRoleFilter')?.value || 'all';
    const rows = Array.from(root.querySelectorAll?.('.rim-cs-member-row') || []) as any[];
    let visible = 0;
    for (const row of rows) {
      const matchesText = !query || String(row.dataset?.search || '').includes(query);
      const matchesRole = role === 'all' || row.dataset?.role === role;
      const show = matchesText && matchesRole;
      row.hidden = !show;
      if (show) visible += 1;
    }
    const result = root.querySelector?.('#rimChannelMemberResult');
    if (result) result.textContent = rows.length ? `Показано: ${visible} из ${rows.length}` : 'Участников пока нет.';
    const empty = root.querySelector?.('[data-rim-cs-no-members]');
    if (empty) empty.hidden = visible !== 0 || rows.length === 0;
  }

  #onChange(event: any): void {
    const input = event.target as HTMLInputElement | null;
    if (!input) return;
    if (input.id === 'rimChannelMemberRoleFilter') { this.#filterMembers(); return; }
    if (input.id !== 'rimChannelAvatarFile' || !this.boundRoot?.contains?.(input)) return;
    const file = input.files?.[0];
    if (!file || input.disabled) return;
    const changeAvatar = this.window?.rimChangeChannelAvatar;
    if (typeof changeAvatar !== 'function') {
      this.#say('Загрузка аватара временно недоступна.');
      input.value = '';
      return;
    }
    input.disabled = true;
    Promise.resolve()
      .then(() => changeAvatar.call(this.window, file))
      .catch(error => {
        this.logger?.warn?.('channels.settings.avatar.upload.failed', { message: error?.message || String(error) });
        this.#say(error?.message || 'Не удалось загрузить аватар канала.');
      })
      .finally(() => {
        // Clearing the file input permits selecting the same file again after
        // either success or failure; the File object remains valid meanwhile.
        input.value = '';
        input.disabled = false;
      });
  }

  async #resolveChannel(): Promise<ChannelSettingsChannel | null> {
    let channel = this.getChannel?.();
    if (channel?.id) return channel;

    const id =
      this.window?.__rimCurrentChannelId ||
      this.document?.getElementById?.('rimChannelFull')?.dataset?.channelId ||
      null;
    if (!id || !this.repository?.client) return null;

    try {
      const { data, error } = await this.repository.client
        .from('channels')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      if (data) return data;
    } catch (error: any) {
      this.logger?.warn?.('channels.settings.resolve.failed', { message: error?.message });
    }
    return null;
  }

  async open(): Promise<any> {
    // Invalidate older opens before awaiting channel resolution. Otherwise a
    // slow lookup for a previously selected channel can win the race and
    // replace the settings modal after the user has switched channels.
    const sequence = ++this.requestSequence;
    const user = this.getUser?.();
    const channel = await this.#resolveChannel();
    if (sequence !== this.requestSequence) return null;
    if (!user?.id) {
      this.#say('Требуется вход в РИМ.');
      return null;
    }
    if (!channel?.id) {
      this.#say('Канал не выбран. Откройте канал и нажмите ⚙ снова.');
      return null;
    }

    try {
      const manageResult = await this.repository.canManage(channel, user.id);
      if (sequence !== this.requestSequence) return null;
      if (!manageResult.ok) throw manageResult.error;
      const isImperator = this.window?.isImperator?.() === true;
      if (!manageResult.value && !isImperator) {
        this.#say('Настройки доступны администраторам канала');
        return null;
      }

      this.window.currentChannel = channel;
      try { this.window.__rimCurrentChannelId = channel.id; } catch { /* ignore */ }
      const canManageRoles = String(channel.owner_id) === String(user.id) || isImperator;
      const canManageTelegramBridge = String(channel.owner_id) === String(user.id);
      const html = renderChannelSettingsShell(channel, { canManageRoles, canManageTelegramBridge });
      this.showModal(html);

      const safeId = String(channel.id).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const root = (this.document?.querySelector?.(`.rim-channel-settings[data-channel-settings="${safeId}"]`)
        || this.document?.querySelector?.('.rim-channel-settings')) as HTMLElement | null;
      if (root) {
        this.#bindRoot(root);
        if (canManageTelegramBridge) void this.#loadTelegramBridges(root, channel);
      }

      // Ancillary hydration after shell is visible — same contract as legacy.
      const ancillary = await this.repository.getAncillary(channel.id, { includeInvites: canManageRoles });
      if (sequence !== this.requestSequence) return null;
      if (!ancillary.ok) throw ancillary.error;

      const current = this.getChannel?.();
      if (!root || String(current?.id) !== String(channel.id)) return ancillary.value;

      const groupSelect = root.querySelector?.('#rimChGroup') as HTMLSelectElement | null;
      if (groupSelect) {
        groupSelect.innerHTML = renderGroupOptions(
          ancillary.value.groups,
          channel.discussion_conversation_id,
          ancillary.value.groupsError
        );
        groupSelect.disabled = false;
      }

      const memberOut = root.querySelector?.('#rimChannelSettingsMembers') as HTMLElement | null;
      if (memberOut) memberOut.innerHTML = renderChannelMembers(ancillary.value.members, channel);

      const inviteOut = root.querySelector?.('#rimChannelSettingsInvites') as HTMLElement | null;
      if (inviteOut && canManageRoles) inviteOut.innerHTML = renderChannelInvites(ancillary.value.invites, channel.id, ancillary.value.invitesError);

      const modOut = root.querySelector?.('#rimChannelSettingsModeration') as HTMLElement | null;
      if (modOut) {
        modOut.innerHTML = renderChannelModeration(
          ancillary.value.moderation,
          channel.id,
          ancillary.value.moderationError
        );
      }

      return { channel, ...ancillary.value };
    } catch (error: any) {
      if (sequence !== this.requestSequence) return null;
      this.logger?.warn?.('channels.settings.open.failed', { message: error?.message });
      this.#say(error?.message || 'Не удалось открыть настройки канала.');
      return null;
    }
  }

  invalidate(): void {
    this.requestSequence += 1;
  }

  dispose(): void {
    this.invalidate();
    this.boundRoot?.removeEventListener?.('click', this.clickHandler);
    this.boundRoot?.removeEventListener?.('change', this.changeHandler);
    this.boundRoot?.removeEventListener?.('input', this.inputHandler);
    this.boundRoot = null;
  }
}
