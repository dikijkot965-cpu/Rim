import { Err, Ok } from '../core/result.js';

/** First-party Zladen system-bot lifecycle adapter. Commands execute in the server-side SQL trigger pipeline. */
export class ZladenBotService {
  constructor({ client, getUser, logger = null } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.logger = logger;
    this.inFlight = null;
  }

  async invoke(action, payload = {}) {
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error('Для работы со Злыдей войдите в РИМ.'));
      if (typeof action !== 'string' || !action.trim()) return Err(new Error('Не указано действие Злыди.'));
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return Err(new Error('Некорректные параметры действия Злыди.'));
      }
      const response = await this.client?.functions?.invoke?.('rim-zladen', {
        body: { ...payload, action }
      });
      if (!response) return Err(new Error('Сервис Злыди недоступен.'));
      if (response.error) return Err(response.error);
      const data = response.data;
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return Err(new Error('Сервис Злыди вернул некорректный ответ.'));
      }
      if (data.error) return Err(new Error(String(data.error)));
      const value = Object.prototype.hasOwnProperty.call(data, 'result') ? data.result : data;
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return Err(new Error('Сервис Злыди вернул некорректный результат.'));
      }
      return Ok(value);
    } catch (error) {
      this.logger?.warn?.('zladen.request.failed', {
        action,
        message: error?.message || String(error)
      });
      return Err(error instanceof Error ? error : new Error(String(error || 'Неизвестная ошибка')));
    }
  }

  async install() {
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.invoke('install').finally(() => { this.inFlight = null; });
    const result = await this.inFlight;
    if (!result.ok) this.logger?.warn?.('zladen.install.failed', { message: result.error?.message });
    return result;
  }

  async setState(state) {
    if (!['active', 'blocked', 'unsubscribed'].includes(state)) return Err(new Error('Неизвестное состояние системного бота.'));
    return this.invoke('state', { state });
  }

  async getOwnerProfile() {
    return this.invoke('profile');
  }

  async getPublicProfile() {
    return this.invoke('public_profile');
  }

  async getAvatarPreviewUrl(path) {
    if (!path || !this.client?.storage) return null;
    try {
      const storage = this.client.storage.from('avatars');
      const signed = await storage.createSignedUrl(path, 3600);
      if (!signed.error && signed.data?.signedUrl) return signed.data.signedUrl;
      const fallback = storage.getPublicUrl?.(path);
      return fallback?.data?.publicUrl || null;
    } catch (error) {
      this.logger?.warn?.('zladen.avatar.preview_failed', { message: error?.message });
      return null;
    }
  }

  async updateOwnerProfile({ display_name, username, avatar_path, avatarFile } = {}) {
    let uploadedPath = avatar_path;
    let cleanupPath = null;
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
      if (avatarFile) {
        if (!Number.isFinite(avatarFile.size) || avatarFile.size <= 0 || avatarFile.size > 3 * 1024 * 1024) {
          return Err(new Error('Аватар Злыди должен быть больше 0 и не превышать 3 МБ.'));
        }
        if (!['image/jpeg','image/png','image/webp'].includes(avatarFile.type)) {
          return Err(new Error('Поддерживаются JPG, PNG и WebP.'));
        }
        const ext = ({ 'image/jpeg':'jpg','image/png':'png','image/webp':'webp' })[avatarFile.type];
        if (typeof globalThis.crypto?.randomUUID !== 'function') {
          return Err(new Error('Браузер не поддерживает безопасную генерацию имени файла.'));
        }
        uploadedPath = `${user.id}/system-bots/zladen/${globalThis.crypto.randomUUID()}.${ext}`;
        cleanupPath = uploadedPath;
        const storage = this.client?.storage?.from?.('avatars');
        if (!storage?.upload) return Err(new Error('Хранилище аватаров недоступно.'));
        const upload = await storage.upload(uploadedPath, avatarFile, {
          contentType: avatarFile.type,
          upsert: false
        });
        if (upload?.error) return Err(upload.error);
      }
      const result = await this.invoke('owner_update', {
        display_name,
        username,
        avatar_path: uploadedPath
      });
      if (!result.ok && cleanupPath) {
        try { await this.client.storage.from('avatars').remove([cleanupPath]); }
        catch (error) {
          this.logger?.warn?.('zladen.avatar.cleanup_failed', { message: error?.message || String(error) });
        }
      }
      return result;
    } catch (error) {
      if (cleanupPath) {
        try { await this.client?.storage?.from?.('avatars')?.remove?.([cleanupPath]); }
        catch (cleanupError) {
          this.logger?.warn?.('zladen.avatar.cleanup_failed', { message: cleanupError?.message || String(cleanupError) });
        }
      }
      this.logger?.warn?.('zladen.profile.update_failed', { message: error?.message || String(error) });
      return Err(error instanceof Error ? error : new Error(String(error || 'Неизвестная ошибка')));
    }
  }
}
