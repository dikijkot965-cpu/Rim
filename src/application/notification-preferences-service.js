import { Err, Ok } from '../core/result.js';

const FIELDS = Object.freeze([
  ['messages_enabled', 'Личные сообщения'],
  ['channel_posts_enabled', 'Публикации каналов'],
  ['comments_enabled', 'Комментарии'],
  ['reactions_enabled', 'Реакции'],
  ['announcements_enabled', 'Объявления'],
  ['push_enabled', 'Push-уведомления'],
  ['show_message_preview', 'Показывать имя, чат и текст сообщения в уведомлениях']
]);

function decodeVapidPublicKey(value, atobRef) {
  const encoded = String(value || '').trim();
  if (!encoded || !/^[A-Za-z0-9_+/-]+={0,2}$/.test(encoded)) throw new Error('Сервер вернул некорректный VAPID public key.');
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  let binary;
  try { binary = atobRef(padded); } catch { throw new Error('Не удалось декодировать VAPID public key.'); }
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  if (bytes.length !== 65 || bytes[0] !== 4) throw new Error('VAPID public key должен содержать 65 байт и точку P-256.');
  return bytes;
}

function subscriptionUsesKey(subscription, expectedKey) {
  const current = subscription?.options?.applicationServerKey;
  if (!current) return true;
  try {
    const actual = ArrayBuffer.isView(current)
      ? new Uint8Array(current.buffer, current.byteOffset, current.byteLength)
      : new Uint8Array(current);
    return actual.length === expectedKey.length && actual.every((byte, index) => byte === expectedKey[index]);
  } catch { return true; }
}

/**
 * Notification preference load/save over notification_preferences.
 */
export class NotificationPreferencesService {
  constructor({
    client,
    getUser,
    notify = () => {},
    showModal = null,
    closeModal = null,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.closeModal = closeModal || (() => this.window?.closeModal?.());
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.pushSubscribePromise = null;
    this.boundModalRoot = null;
    this.handleModalAction = event => {
      const button = event.target?.closest?.('[data-rim-notification-action]');
      if (!button) return;
      const action = button.dataset?.rimNotificationAction;
      if (action === 'close') this.closeModal?.();
      else if (action === 'save') void this.saveFromDom().then(result => { if (!result?.ok) this.notify(result?.error?.message || 'Не удалось сохранить настройки.'); });
      else if (action === 'subscribe') void this.subscribePush().then(result => { if (!result?.ok) this.notify(result?.error?.message || 'Не удалось подключить push.'); });
      else if (action === 'unsubscribe') void this.unsubscribePush().then(result => { if (!result?.ok) this.notify(result?.error?.message || 'Не удалось отключить push.'); });
    };
  }

  #show(html) {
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

  dispose() {
    this.boundModalRoot?.removeEventListener?.('click', this.handleModalAction);
    this.boundModalRoot = null;
  }

  async open() {
    try {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    if (!this.client) return Err(new Error('Сервис настроек уведомлений недоступен.'));
    const { data, error } = await this.client
      .from('notification_preferences')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) return Err(error);
    const prefs = data || {};
    const rows = FIELDS.map(([key, label]) => {
      const checked = key === 'push_enabled' ? (prefs[key] === true ? 'checked' : '') : (prefs[key] !== false ? 'checked' : '');
      return `<div class="settings-row"><span>${label}</span>
        <input type="checkbox" id="np_${key}" ${checked}></div>`;
    }).join('');
    this.#show(`<h2 class="modal-title">Настройки уведомлений</h2>${rows}
      <div class="feature-small">При включённом показе уведомления содержат имя отправителя, название чата или канала и короткий фрагмент сообщения — как в привычных мессенджерах. Отображение на экране блокировки также зависит от настроек Android.</div>
      <div class="modal-actions">
        <button class="action-btn" type="button" data-rim-notification-action="close">Отмена</button>
        <button class="primary-btn" type="button" data-rim-notification-action="save">Сохранить</button>
      </div>
      <button class="primary-btn" style="width:100%;margin-top:8px" type="button" data-rim-notification-action="subscribe">Подключить push на этом устройстве</button>
      <button class="action-btn" style="width:100%;margin-top:6px" type="button" data-rim-notification-action="unsubscribe">Отключить push на этом устройстве</button>`);
    return Ok(prefs);
    } catch (error) {
      try {
        this.logger?.warn?.('notification.preferences.load.failed', { message: error?.message || String(error) });
      } catch { /* diagnostics must not replace the operation result */ }
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }
  async subscribePush() {
    if (this.pushSubscribePromise) return this.pushSubscribePromise;
    const task = this.#subscribePushInternal();
    this.pushSubscribePromise = task;
    try { return await task; }
    finally { if (this.pushSubscribePromise === task) this.pushSubscribePromise = null; }
  }

  async #subscribePushInternal() {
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
    if (keyError || !keyData?.public_key) return Err(new Error('Сервер push ещё не настроен: требуется VAPID public key.'));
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
      if (removeError || removed?.error) return Err(removeError || new Error('Не удалось заменить старую push-подписку.'));
      await subscription.unsubscribe();
      subscription = null;
    }
    if (!subscription) subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
    const value = subscription.toJSON();
    const endpoint = String(value.endpoint || '');
    if (!/^https:\/\//i.test(endpoint) || !value.keys?.p256dh || !value.keys?.auth) return Err(new Error('Браузер вернул некорректную push-подписку.'));
    const { data: saved, error: saveError } = await this.client.functions.invoke('rim-push', { body: { action: 'subscribe', subscription: value, device_label: String(this.window?.navigator?.userAgent || '').slice(0, 180) } });
    if (saveError || saved?.error) return Err(saveError || new Error('Не удалось сохранить push-подписку.'));
    const pushToggle = this.document?.getElementById?.('np_push_enabled');
    if (pushToggle) pushToggle.checked = true;
    this.notify('Push-уведомления подключены на этом устройстве.');
    return Ok({ endpoint, enabled: true });
    } catch (error) {
      try {
        this.logger?.warn?.('notification.push.subscribe.failed', { message: error?.message || String(error) });
      } catch { /* diagnostics must not replace the operation result */ }
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }
  async unsubscribePush() {
    try {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется войти в РИМ.'));
    if (!this.client) return Err(new Error('Сервис push-уведомлений недоступен.'));
    const registration = await this.window?.navigator?.serviceWorker?.getRegistration?.('/');
    const subscription = await registration?.pushManager?.getSubscription?.();
    if (subscription) {
      const { error } = await this.client.functions.invoke('rim-push', { body: { action: 'unsubscribe', endpoint: subscription.endpoint } });
      if (error) return Err(error);
      await subscription.unsubscribe();
    } else {
      // The browser may already have removed this local subscription (for
      // example after permission revocation). Do not turn off push for every
      // other device merely because this device has no local subscription.
      this.notify('На этом устройстве активная push-подписка не найдена. Остальные устройства не затронуты.');
      return Ok(false);
    }
    const pushToggle = this.document?.getElementById?.('np_push_enabled');
    if (pushToggle) pushToggle.checked = false;
    this.notify('Push-уведомления отключены на этом устройстве.');
    return Ok(true);
    } catch (error) {
      try {
        this.logger?.warn?.('notification.push.unsubscribe.failed', { message: error?.message || String(error) });
      } catch { /* diagnostics must not replace the operation result */ }
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }
  async saveFromDom(preferences = {}) {
    try {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    if (!this.client) return Err(new Error('Сервис настроек уведомлений недоступен.'));
    const payload = {
      user_id: user.id,
      updated_at: new Date().toISOString()
    };
    for (const [key] of FIELDS) {
      payload[key] = preferences[key] ?? !!this.document?.getElementById?.(`np_${key}`)?.checked;
    }
    const { error } = await this.client.from('notification_preferences').upsert(payload);
    if (error) return Err(error);
    this.notify('Настройки уведомлений сохранены.');
    this.closeModal?.();
    return Ok(payload);
    } catch (error) {
      try {
        this.logger?.warn?.('notification.preferences.save.failed', { message: error?.message || String(error) });
      } catch { /* diagnostics must not replace the operation result */ }
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }
}