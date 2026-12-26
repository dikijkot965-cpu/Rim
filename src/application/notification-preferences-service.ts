import { Err, Ok, type Result } from '../core/result.js';

const FIELDS = Object.freeze([
  ['messages_enabled', 'Личные сообщения'],
  ['channel_posts_enabled', 'Публикации каналов'],
  ['comments_enabled', 'Комментарии'],
  ['reactions_enabled', 'Реакции'],
  ['announcements_enabled', 'Объявления'],
  ['push_enabled', 'Push-уведомления'],
  ['show_message_preview', 'Показывать имя, чат и текст сообщения в уведомлениях']
] as const);

export type NotificationPreferenceKey = typeof FIELDS[number][0];
export type NotificationPreferencesRow = Readonly<Record<string, unknown>>;
export interface NotificationUser { readonly id: string }
export interface NotificationError { readonly message: string; readonly code?: string; readonly [key: string]: unknown }
export interface NotificationQuery {
  select(columns: string): NotificationQuery;
  eq(column: string, value: string): NotificationQuery;
  maybeSingle(): Promise<{ data: NotificationPreferencesRow | null; error: NotificationError | null }>;
  upsert(payload: NotificationSavePayload): Promise<{ error: NotificationError | null }>;
}
export interface NotificationFunctions {
  invoke(name: 'rim-push', options: { body: Readonly<Record<string, unknown>> }): Promise<{ data: unknown; error: NotificationError | null }>;
}
export interface NotificationClient {
  from(table: 'notification_preferences'): NotificationQuery;
  readonly functions: NotificationFunctions;
}
export interface NotificationSavePayload extends Record<string, unknown> {
  user_id: string;
  updated_at: string;
}
export interface NotificationInput {
  checked?: boolean;
}
export interface NotificationModalRoot {
  addEventListener?(type: 'click', listener: (event: NotificationClickEvent) => void): void;
  removeEventListener?(type: 'click', listener: (event: NotificationClickEvent) => void): void;
}
export interface NotificationElement extends NotificationInput, NotificationModalRoot {}
export interface NotificationDocument {
  getElementById(id: string): NotificationElement | null;
}
export interface NotificationClickEvent {
  readonly target: { closest?(selector: string): { dataset?: Record<string, string | undefined> } | null } | null;
}
export interface NotificationSubscriptionJson {
  readonly endpoint?: string;
  readonly keys?: { readonly p256dh?: string; readonly auth?: string };
  readonly [key: string]: unknown;
}
export interface NotificationSubscription {
  readonly endpoint: string;
  readonly options?: { readonly applicationServerKey?: ArrayBuffer | ArrayBufferView | null };
  toJSON(): NotificationSubscriptionJson;
  unsubscribe(): Promise<boolean>;
}
export interface NotificationPushManager {
  getSubscription(): Promise<NotificationSubscription | null>;
  subscribe(options: { userVisibleOnly: true; applicationServerKey: Uint8Array }): Promise<NotificationSubscription>;
}
export interface NotificationServiceWorkerRegistration {
  readonly pushManager?: NotificationPushManager;
}
export interface NotificationServiceWorkerContainer {
  register(scriptURL: string, options: { scope: string }): Promise<NotificationServiceWorkerRegistration>;
  readonly ready: Promise<NotificationServiceWorkerRegistration>;
  getRegistration(scope?: string): Promise<NotificationServiceWorkerRegistration | undefined>;
}
export interface NotificationWindow {
  readonly navigator?: { readonly serviceWorker?: NotificationServiceWorkerContainer; readonly userAgent?: string };
  readonly PushManager?: unknown;
  readonly Notification?: { requestPermission(): Promise<string> };
  readonly isSecureContext?: boolean;
  atob?(value: string): string;
  showModal?(html: string): void;
  closeModal?(): void;
}
export interface NotificationLogger {
  warn?(event: string, details?: Readonly<Record<string, unknown>>): void;
}
export interface NotificationPreferencesOptions {
  readonly client?: NotificationClient | null;
  readonly getUser?: () => NotificationUser | null | undefined;
  readonly notify?: (message: string) => void;
  readonly showModal?: ((html: string) => void) | null;
  readonly closeModal?: (() => void) | null;
  readonly documentRef?: NotificationDocument;
  readonly windowRef?: NotificationWindow;
  readonly logger?: NotificationLogger | null;
}
type ServiceResult<T> = Result<T, Error>;

function errorMessage(value: unknown): string {
  return value instanceof Error ? value.message :
    value && typeof value === 'object' && 'message' in value ? String(value.message) : String(value);
}
function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(errorMessage(value));
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function decodeVapidPublicKey(value: unknown, atobRef?: (value: string) => string): Uint8Array {
  const encoded = String(value || '').trim();
  if (!encoded || !/^[A-Za-z0-9_+/-]+={0,2}$/.test(encoded)) {
    throw new Error('Сервер вернул некорректный VAPID public key.');
  }
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  let binary: string;
  try {
    if (!atobRef) throw new Error('atob недоступен');
    binary = atobRef(padded);
  } catch {
    throw new Error('Не удалось декодировать VAPID public key.');
  }
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  if (bytes.length !== 65 || bytes[0] !== 4) {
    throw new Error('VAPID public key должен содержать 65 байт и точку P-256.');
  }
  return bytes;
}

function subscriptionUsesKey(subscription: NotificationSubscription, expectedKey: Uint8Array): boolean {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true;
  try {
    const actual = ArrayBuffer.isView(current)
      ? new Uint8Array(current.buffer, current.byteOffset, current.byteLength)
      : new Uint8Array(current as ArrayBuffer);
    return actual.length === expectedKey.length && actual.every((byte, index) => byte === expectedKey[index]);
  } catch {
    return true;
  }
}

/** Notification preference load/save and device-scoped push subscription boundary. */
export class NotificationPreferencesService {
  private readonly client: NotificationClient | null | undefined;
  private readonly getUser: (() => NotificationUser | null | undefined) | undefined;
  private readonly notify: (message: string) => void;
  private readonly showModal: (html: string) => void;
  private readonly closeModal: () => void;
  private readonly document: NotificationDocument | undefined;
  private readonly window: NotificationWindow | undefined;
  private readonly logger: NotificationLogger | null;
  private pushSubscribePromise: Promise<ServiceResult<{ endpoint: string; enabled: true }>> | null = null;
  private boundModalRoot: NotificationModalRoot | null = null;
  private readonly handleModalAction = (event: NotificationClickEvent): void => {
    const button = event.target?.closest?.('[data-rim-notification-action]');
    if (!button) return;
    const action = button.dataset?.rimNotificationAction;
    if (action === 'close') this.closeModal?.();
    else if (action === 'save') {
      void this.saveFromDom().then(result => {
        if (!result?.ok) this.notify(result?.error?.message || 'Не удалось сохранить настройки.');
      });
    } else if (action === 'subscribe') {
      void this.subscribePush().then(result => {
        if (!result?.ok) this.notify(result?.error?.message || 'Не удалось подключить push.');
      });
    } else if (action === 'unsubscribe') {
      void this.unsubscribePush().then(result => {
        if (!result?.ok) this.notify(result?.error?.message || 'Не удалось отключить push.');
      });
    }
  };

  constructor({
    client,
    getUser,
    notify = () => {},
    showModal = null,
    closeModal = null,
    documentRef = globalThis.document,
    windowRef = globalThis.window as unknown as NotificationWindow,
    logger = null
  }: NotificationPreferencesOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.window = windowRef;
    this.showModal = showModal || ((html: string) => this.window?.showModal?.(html));
    this.closeModal = closeModal || (() => this.window?.closeModal?.());
    this.document = documentRef;
    this.logger = logger;
  }

  private show(html: string): void {
    this.showModal(html);
    const root = this.document?.getElementById?.('modalRoot') || null;
    if (root !== this.boundModalRoot) {
      this.boundModalRoot?.removeEventListener?.('click', this.handleModalAction);
      this.boundModalRoot = root;
    } else {
      this.boundModalRoot?.removeEventListener?.('click', this.handleModalAction);
    }
    this.boundModalRoot?.addEventListener?.('click', this.handleModalAction);
  }

  dispose(): void {
    this.boundModalRoot?.removeEventListener?.('click', this.handleModalAction);
    this.boundModalRoot = null;
  }

  async open(): Promise<ServiceResult<NotificationPreferencesRow>> {
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
      if (!this.client) return Err(new Error('Сервис настроек уведомлений недоступен.'));
      const { data, error } = await this.client
        .from('notification_preferences')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();
      if (error) return Err(toError(error));
      const prefs = data || {};
      const rows = FIELDS.map(([key, label]) => {
        const checked = key === 'push_enabled'
          ? (prefs[key] === true ? 'checked' : '')
          : (prefs[key] !== false ? 'checked' : '');
        return `<div class="settings-row"><span>${label}</span>
        <input type="checkbox" id="np_${key}" ${checked}></div>`;
      }).join('');
      this.show(`<h2 class="modal-title">Настройки уведомлений</h2>${rows}
      <div class="feature-small">При включённом показе уведомления содержат имя отправителя, название чата или канала и короткий фрагмент сообщения — как в привычных мессенджерах. Отображение на экране блокировки также зависит от настроек Android.</div>
      <div class="modal-actions">
        <button class="action-btn" type="button" data-rim-notification-action="close">Отмена</button>
        <button class="primary-btn" type="button" data-rim-notification-action="save">Сохранить</button>
      </div>
      <button class="primary-btn" style="width:100%;margin-top:8px" type="button" data-rim-notification-action="subscribe">Подключить push на этом устройстве</button>
      <button class="action-btn" style="width:100%;margin-top:6px" type="button" data-rim-notification-action="unsubscribe">Отключить push на этом устройстве</button>`);
      return Ok(prefs);
    } catch (error: unknown) {
      try { this.logger?.warn?.('notification.preferences.load.failed', { message: errorMessage(error) }); }
      catch { /* diagnostics must not replace the operation result */ }
      return Err(toError(error));
    }
  }

  async subscribePush(): Promise<ServiceResult<{ endpoint: string; enabled: true }>> {
    if (this.pushSubscribePromise) return this.pushSubscribePromise;
    const task = this.subscribePushInternal();
    this.pushSubscribePromise = task;
    try { return await task; }
    finally { if (this.pushSubscribePromise === task) this.pushSubscribePromise = null; }
  }

  private async subscribePushInternal(): Promise<ServiceResult<{ endpoint: string; enabled: true }>> {
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error('Требуется войти в РИМ.'));
      if (!this.client) return Err(new Error('Сервис push-уведомлений недоступен.'));
      const nav = this.window?.navigator;
      if (!nav?.serviceWorker || !this.window?.PushManager || !this.window?.Notification) {
        return Err(new Error('Этот браузер не поддерживает push-уведомления.'));
      }
      if (!this.window.isSecureContext) return Err(new Error('Push работает только через HTTPS.'));
      const permission = await this.window.Notification.requestPermission();
      if (permission !== 'granted') return Err(new Error('Разрешение на уведомления не выдано.'));
      const { data: keyData, error: keyError } = await this.client.functions.invoke('rim-push', { body: { action: 'public_key' } });
      if (keyError || !isRecord(keyData) || !keyData.public_key) {
        return Err(new Error('Сервер push ещё не настроен: требуется VAPID public key.'));
      }
      const applicationServerKey = decodeVapidPublicKey(keyData.public_key, this.window.atob?.bind(this.window));
      await nav.serviceWorker.register('/service-worker.js', { scope: '/' });
      const registration = await nav.serviceWorker.ready;
      const pushManager = registration?.pushManager;
      if (!pushManager) return Err(new Error('Service Worker активирован, но PushManager недоступен.'));
      let subscription = await pushManager.getSubscription();
      if (subscription && !subscriptionUsesKey(subscription, applicationServerKey)) {
        const { data: removed, error: removeError } = await this.client.functions.invoke('rim-push', {
          body: { action: 'unsubscribe', endpoint: subscription.endpoint }
        });
        if (removeError || (isRecord(removed) && removed.error)) {
          return Err(toError(removeError || (isRecord(removed) ? removed.error : null)));
        }
        await subscription.unsubscribe();
        subscription = null;
      }
      if (!subscription) subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      const value = subscription.toJSON();
      const endpoint = String(value.endpoint || '');
      if (!/^https:\/\//i.test(endpoint) || !value.keys?.p256dh || !value.keys?.auth) {
        return Err(new Error('Браузер вернул некорректную push-подписку.'));
      }
      const { data: saved, error: saveError } = await this.client.functions.invoke('rim-push', {
        body: { action: 'subscribe', subscription: value, device_label: String(this.window?.navigator?.userAgent || '').slice(0, 180) }
      });
      if (saveError || (isRecord(saved) && saved.error)) {
        return Err(toError(saveError || (isRecord(saved) ? saved.error : null)));
      }
      const pushToggle = this.document?.getElementById?.('np_push_enabled');
      if (pushToggle) pushToggle.checked = true;
      this.notify('Push-уведомления подключены на этом устройстве.');
      return Ok({ endpoint, enabled: true });
    } catch (error: unknown) {
      try { this.logger?.warn?.('notification.push.subscribe.failed', { message: errorMessage(error) }); }
      catch { /* diagnostics must not replace the operation result */ }
      return Err(toError(error));
    }
  }

  async unsubscribePush(): Promise<ServiceResult<boolean>> {
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error('Требуется войти в РИМ.'));
      if (!this.client) return Err(new Error('Сервис push-уведомлений недоступен.'));
      const registration = await this.window?.navigator?.serviceWorker?.getRegistration?.('/');
      const subscription = await registration?.pushManager?.getSubscription?.();
      if (subscription) {
        const { error } = await this.client.functions.invoke('rim-push', {
          body: { action: 'unsubscribe', endpoint: subscription.endpoint }
        });
        if (error) return Err(toError(error));
        await subscription.unsubscribe();
      } else {
        this.notify('На этом устройстве активная push-подписка не найдена. Остальные устройства не затронуты.');
        return Ok(false);
      }
      const pushToggle = this.document?.getElementById?.('np_push_enabled');
      if (pushToggle) pushToggle.checked = false;
      this.notify('Push-уведомления отключены на этом устройстве.');
      return Ok(true);
    } catch (error: unknown) {
      try { this.logger?.warn?.('notification.push.unsubscribe.failed', { message: errorMessage(error) }); }
      catch { /* diagnostics must not replace the operation result */ }
      return Err(toError(error));
    }
  }

  async saveFromDom(
    preferences: Partial<Record<NotificationPreferenceKey, boolean>> = {}
  ): Promise<ServiceResult<NotificationSavePayload>> {
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
      if (!this.client) return Err(new Error('Сервис настроек уведомлений недоступен.'));
      const payload: NotificationSavePayload = {
        user_id: user.id,
        updated_at: new Date().toISOString()
      };
      for (const [key] of FIELDS) {
        payload[key] = preferences[key] ?? !!this.document?.getElementById?.(`np_${key}`)?.checked;
      }
      const { error } = await this.client.from('notification_preferences').upsert(payload);
      if (error) return Err(toError(error));
      this.notify('Настройки уведомлений сохранены.');
      this.closeModal?.();
      return Ok(payload);
    } catch (error: unknown) {
      try { this.logger?.warn?.('notification.preferences.save.failed', { message: errorMessage(error) }); }
      catch { /* diagnostics must not replace the operation result */ }
      return Err(toError(error));
    }
  }
}
