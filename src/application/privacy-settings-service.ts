import { Err, Ok, type Result } from '../core/result.js';

const STORAGE_KEY = 'rim_privacy_preferences_v1';

export interface PrivacyPreferences {
  readonly showOnline: boolean;
  readonly allowForward: boolean;
  readonly showRead: boolean;
  readonly blurLastMessagePreviews: boolean;
}
export interface PrivacyUser { readonly id: string }
export interface PrivacyError { readonly message: string; readonly [key: string]: unknown }
export interface PrivacyCloudPayload {
  readonly user_id: string;
  readonly show_online: boolean;
  readonly allow_message_forward: boolean;
  readonly show_read_receipts: boolean;
  readonly theme: string;
  readonly language: string;
  readonly updated_at: string;
}
export interface PrivacyStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export interface UserSettingsTable {
  upsert(payload: PrivacyCloudPayload): Promise<{ error: PrivacyError | null }>;
}
export interface ProfilesTable {
  update(payload: { show_online: boolean }): { eq(column: 'id', value: string): Promise<{ error: PrivacyError | null }> };
}
export interface PrivacyClient {
  from(table: 'user_settings'): UserSettingsTable;
  from(table: 'profiles'): ProfilesTable;
}
export interface PrivacyLogger {
  warn?(event: string, details?: Readonly<Record<string, unknown>>): void;
}
export interface PrivacySettingsOptions {
  readonly client?: PrivacyClient | null;
  readonly getUser?: () => PrivacyUser | null | undefined;
  readonly getTheme?: () => string;
  readonly getLanguage?: () => string;
  readonly storage?: PrivacyStorage;
  readonly notify?: (message: string) => void;
  readonly logger?: PrivacyLogger | null;
}
export type PrivacySaveResult =
  | { readonly local: PrivacyPreferences; readonly synced: false; readonly warning?: string }
  | { readonly local: PrivacyPreferences; readonly synced: true; readonly profileSynced: false; readonly warning?: string }
  | { readonly local: PrivacyPreferences; readonly synced: true; readonly profileSynced: true };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function toError(value: unknown): Error {
  if (value instanceof Error) return value;
  if (isRecord(value) && 'message' in value) return new Error(String(value.message));
  return new Error('Не удалось сохранить настройки конфиденциальности.');
}

/** Privacy preferences: local projection + optional cloud sync. */
export class PrivacySettingsService {
  private readonly client: PrivacyClient | null | undefined;
  private readonly getUser: (() => PrivacyUser | null | undefined) | undefined;
  private readonly getTheme: (() => string) | undefined;
  private readonly getLanguage: (() => string) | undefined;
  private readonly storage: PrivacyStorage | undefined;
  private readonly notify: (message: string) => void;
  private readonly logger: PrivacyLogger | null;

  constructor({
    client,
    getUser,
    getTheme = () => 'dark',
    getLanguage = () => 'ru',
    storage = globalThis.localStorage,
    notify = () => {},
    logger = null
  }: PrivacySettingsOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getTheme = getTheme;
    this.getLanguage = getLanguage;
    this.storage = storage;
    this.notify = notify;
    this.logger = logger;
  }

  readLocal(): PrivacyPreferences {
    try {
      const raw = this.storage?.getItem?.(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      const value = isRecord(parsed) ? parsed : {};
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

  writeLocal(preferences: Partial<PrivacyPreferences>): PrivacyPreferences {
    const value: PrivacyPreferences = {
      showOnline: preferences.showOnline !== false,
      allowForward: preferences.allowForward !== false,
      showRead: preferences.showRead !== false,
      blurLastMessagePreviews: preferences.blurLastMessagePreviews === true
    };
    try {
      this.storage?.setItem?.(STORAGE_KEY, JSON.stringify(value));
    } catch (error: unknown) {
      try { this.logger?.warn?.('privacy.local.write.failed', { message: toError(error).message }); }
      catch { /* diagnostics must not replace the local preference result */ }
    }
    return value;
  }

  setBlurLastMessagePreviews(enabled: boolean): PrivacyPreferences {
    const current = this.readLocal();
    return this.writeLocal({ ...current, blurLastMessagePreviews: enabled === true });
  }

  async saveFromDom(preferences: Partial<PrivacyPreferences> = {}): Promise<Result<PrivacySaveResult, Error>> {
    const user = this.getUser?.();
    const current = this.readLocal();
    const local = this.writeLocal({
      showOnline: preferences.showOnline === undefined ? current.showOnline : preferences.showOnline,
      allowForward: preferences.allowForward === undefined ? current.allowForward : preferences.allowForward,
      showRead: preferences.showRead === undefined ? current.showRead : preferences.showRead,
      blurLastMessagePreviews: preferences.blurLastMessagePreviews === undefined
        ? current.blurLastMessagePreviews : preferences.blurLastMessagePreviews
    });

    if (!user?.id) {
      this.notify('Сохранено на этом устройстве.');
      return Ok({ local, synced: false });
    }
    if (!this.client) {
      this.notify('Локально сохранено. Облачная синхронизация недоступна.');
      return Err(new Error('Supabase client недоступен. Настройки сохранены только на устройстве.'));
    }

    try {
      const payload: PrivacyCloudPayload = {
        user_id: user.id,
        show_online: local.showOnline,
        allow_message_forward: local.allowForward,
        show_read_receipts: local.showRead,
        theme: this.getTheme?.() || 'dark',
        language: this.getLanguage?.() || 'ru',
        updated_at: new Date().toISOString()
      };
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
    } catch (error: unknown) {
      try { this.logger?.warn?.('privacy.save.failed', { message: toError(error).message }); }
      catch { /* diagnostics must not replace the operation result */ }
      this.notify('Локально сохранено. Облачная синхронизация не удалась.');
      return Err(toError(error));
    }
  }
}
