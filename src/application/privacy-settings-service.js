import { Err, Ok } from '../core/result.js';

const STORAGE_KEY = 'rim_privacy_preferences_v1';

/**
 * Privacy preferences: local projection + optional cloud sync.
 */
export class PrivacySettingsService {
  constructor({
    client,
    getUser,
    getTheme = () => 'dark',
    getLanguage = () => 'ru',
    storage = globalThis.localStorage,
    notify = () => {},
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getTheme = getTheme;
    this.getLanguage = getLanguage;
    this.storage = storage;
    this.notify = notify;
    this.logger = logger;
  }

  readLocal() {
    try {
      const raw = this.storage?.getItem?.(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      const value = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      return {
        showOnline: value.showOnline !== false,
        allowForward: value.allowForward !== false,
        showRead: value.showRead !== false,
        blurLastMessagePreviews: value.blurLastMessagePreviews === true
      };
    } catch {
      return { showOnline: true, allowForward: true, showRead: true, blurLastMessagePreviews: false };
    }
  }

  writeLocal(prefs) {
    const value = {
      showOnline: prefs.showOnline !== false,
      allowForward: prefs.allowForward !== false,
      showRead: prefs.showRead !== false,
      blurLastMessagePreviews: prefs.blurLastMessagePreviews === true
    };
    try {
      this.storage?.setItem?.(STORAGE_KEY, JSON.stringify(value));
    } catch (error) {
      try { this.logger?.warn?.('privacy.local.write.failed', { message: error?.message || String(error) }); } catch { /* diagnostics must not replace the local preference result */ }
    }
    return value;
  }

  setBlurLastMessagePreviews(enabled) {
    const current = this.readLocal();
    return this.writeLocal({ ...current, blurLastMessagePreviews: enabled === true });
  }

  async saveFromDom({
    showOnline,
    allowForward,
    showRead,
    blurLastMessagePreviews
  } = {}) {
    const user = this.getUser?.();
    const current = this.readLocal();
    const local = this.writeLocal({
      showOnline: showOnline === undefined ? current.showOnline : showOnline,
      allowForward: allowForward === undefined ? current.allowForward : allowForward,
      showRead: showRead === undefined ? current.showRead : showRead,
      blurLastMessagePreviews: blurLastMessagePreviews === undefined
        ? current.blurLastMessagePreviews : blurLastMessagePreviews
    });

    if (!user?.id) {
      this.notify('Сохранено на этом устройстве.');
      return Ok({ local, synced: false });
    }
    if (!this.client) {
      this.notify('Локально сохранено. Облачная синхронизация недоступна.');
      return Err(new Error('Supabase client недоступен. Настройки сохранены только на устройстве.'));
    }

    const payload = {
      user_id: user.id,
      show_online: local.showOnline,
      allow_message_forward: local.allowForward,
      show_read_receipts: local.showRead,
      theme: this.getTheme?.() || 'dark',
      language: this.getLanguage?.() || 'ru',
      updated_at: new Date().toISOString()
    };

    try {
      const { error } = await this.client.from('user_settings').upsert(payload);
      if (error) {
        this.notify('Локально сохранено. Синхронизация ожидает миграцию БД.');
        return Ok({ local, synced: false, warning: error.message });
      }

      const { error: profileError } = await this.client
        .from('profiles')
        .update({ show_online: local.showOnline })
        .eq('id', user.id);
      if (profileError) {
        this.notify('Настройки сохранены, но статус приватности не удалось синхронизировать. Повторите сохранение.');
        return Ok({ local, synced: true, profileSynced: false, warning: profileError.message });
      }

      this.notify('Настройки конфиденциальности сохранены.');
      return Ok({ local, synced: true, profileSynced: true });
    } catch (error) {
      try { this.logger?.warn?.('privacy.save.failed', { message: error?.message || String(error) }); } catch { /* diagnostics must not replace the operation result */ }
      this.notify('Локально сохранено. Облачная синхронизация не удалась.');
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }
}
