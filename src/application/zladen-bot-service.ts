import { Err, Ok } from '../core/result.js';
import type { Result } from '../core/result.js';

export type ZladenBotState = 'active' | 'blocked' | 'unsubscribed';
export interface ZladenUser { readonly id: string; }
export interface ZladenAvatarFile { readonly size: number; readonly type: string; }
export interface ZladenFunctionResponse { readonly data: unknown; readonly error?: unknown | null; }
export interface ZladenSignedUrlResponse {
  readonly data?: { readonly signedUrl?: string | null } | null;
  readonly error?: unknown | null;
}
export interface ZladenPublicUrlResponse {
  readonly data?: { readonly publicUrl?: string | null } | null;
}
export interface ZladenStorageMutationResponse { readonly error?: unknown | null; }
export interface ZladenAvatarBucket {
  createSignedUrl(path: string, expiresIn: number): PromiseLike<ZladenSignedUrlResponse>;
  getPublicUrl?(path: string): ZladenPublicUrlResponse;
  upload?(path: string, file: ZladenAvatarFile, options: { contentType: string; upsert: false }): PromiseLike<ZladenStorageMutationResponse>;
  remove?(paths: readonly string[]): PromiseLike<ZladenStorageMutationResponse> | ZladenStorageMutationResponse;
}
export interface ZladenStorageClient { from(bucket: 'avatars'): ZladenAvatarBucket; }
export interface ZladenFunctionsClient {
  invoke(name: 'rim-zladen', options: { body: Record<string, unknown> }): PromiseLike<ZladenFunctionResponse>;
}
export interface ZladenSupabaseClient {
  readonly functions?: ZladenFunctionsClient;
  readonly storage?: ZladenStorageClient;
}
export interface ZladenLogger {
  warn?(event: string, fields?: Readonly<Record<string, unknown>>): void;
}
export interface ZladenBotDependencies {
  readonly client?: ZladenSupabaseClient;
  readonly getUser?: () => ZladenUser | null | undefined;
  readonly logger?: ZladenLogger | null;
}
export interface ZladenOwnerProfileInput {
  readonly display_name?: string;
  readonly username?: string;
  readonly avatar_path?: string | null;
  readonly avatarFile?: ZladenAvatarFile | null;
}
export type ZladenBotResult<T extends Record<string, unknown> = Record<string, unknown>> = Result<T, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** First-party Zladen system-bot lifecycle adapter. Commands execute in the server-side SQL trigger pipeline. */
export class ZladenBotService {
  private readonly client: ZladenSupabaseClient | undefined;
  private readonly getUser: (() => ZladenUser | null | undefined) | undefined;
  private readonly logger: ZladenLogger | null;
  private readonly inFlight = new Map<string, Promise<ZladenBotResult>>();

  constructor({ client, getUser, logger = null }: ZladenBotDependencies = {}) {
    this.client = client;
    this.getUser = getUser;
    this.logger = logger;
  }

  private warn(event: string, fields: Readonly<Record<string, unknown>>): void {
    try { this.logger?.warn?.(event, fields); }
    catch { /* Telemetry must never replace the operation's Result. */ }
  }

  private async invokeForUser(
    action: string,
    payload: Record<string, unknown>,
    expectedUserId?: string
  ): Promise<ZladenBotResult> {
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error('Для работы со Злыдей войдите в РИМ.'));
      const userId = String(user.id);
      if (expectedUserId && userId !== expectedUserId) {
        return Err(new Error('Сеанс пользователя изменился. Повторите операцию.'));
      }
      if (typeof action !== 'string' || !action.trim()) return Err(new Error('Не указано действие Злыди.'));
      if (!isRecord(payload)) return Err(new Error('Некорректные параметры действия Злыди.'));
      const response = await this.client?.functions?.invoke?.('rim-zladen', {
        body: { ...payload, action }
      });
      if (!response) return Err(new Error('Сервис Злыди недоступен.'));
      if (response.error) return Err(response.error);
      const data = response.data;
      if (!isRecord(data)) return Err(new Error('Сервис Злыди вернул некорректный ответ.'));
      if (data.error) return Err(new Error(String(data.error)));
      const value = Object.prototype.hasOwnProperty.call(data, 'result') ? data.result : data;
      if (!isRecord(value)) return Err(new Error('Сервис Злыди вернул некорректный результат.'));
      return Ok(value);
    } catch (error) {
      this.warn('zladen.request.failed', { action, message: error instanceof Error ? error.message : String(error) });
      return Err(error instanceof Error ? error : new Error(String(error || 'Неизвестная ошибка')));
    }
  }

  invoke(action: string, payload: Record<string, unknown> = {}): Promise<ZladenBotResult> {
    return this.invokeForUser(action, payload);
  }

  async install(): Promise<ZladenBotResult> {
    const user = this.getUser?.();
    if (!user?.id) return this.invoke('install');
    const userId = String(user.id);
    const pending = this.inFlight.get(userId);
    if (pending) return pending;
    const operation = this.invokeForUser('install', {}, userId).finally(() => {
      if (this.inFlight.get(userId) === operation) this.inFlight.delete(userId);
    });
    this.inFlight.set(userId, operation);
    const result = await operation;
    if (!result.ok) this.warn('zladen.install.failed', { message: result.error instanceof Error ? result.error.message : String(result.error) });
    return result;
  }

  setState(state: ZladenBotState): Promise<ZladenBotResult> {
    if (!['active', 'blocked', 'unsubscribed'].includes(state)) {
      return Promise.resolve(Err(new Error('Неизвестное состояние системного бота.')));
    }
    return this.invoke('state', { state });
  }

  getOwnerProfile(): Promise<ZladenBotResult> { return this.invoke('profile'); }
  getPublicProfile(): Promise<ZladenBotResult> { return this.invoke('public_profile'); }

  async getAvatarPreviewUrl(path: string | null | undefined): Promise<string | null> {
    if (!path || !this.client?.storage) return null;
    try {
      const storage = this.client.storage.from('avatars');
      const signed = await storage.createSignedUrl(path, 3600);
      if (!signed.error && signed.data?.signedUrl) return signed.data.signedUrl;
      const fallback = storage.getPublicUrl?.(path);
      return fallback?.data?.publicUrl || null;
    } catch (error) {
      this.warn('zladen.avatar.preview_failed', { message: error instanceof Error ? error.message : String(error) });
      return null;
    }
  }

  async updateOwnerProfile({
    display_name, username, avatar_path, avatarFile
  }: ZladenOwnerProfileInput = {}): Promise<ZladenBotResult> {
    let uploadedPath = avatar_path ?? undefined;
    let cleanupPath: string | null = null;
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
      const userId = String(user.id);
      if (avatarFile) {
        if (!Number.isFinite(avatarFile.size) || avatarFile.size <= 0 || avatarFile.size > 3 * 1024 * 1024) {
          return Err(new Error('Аватар Злыди должен быть больше 0 и не превышать 3 МБ.'));
        }
        if (!['image/jpeg','image/png','image/webp'].includes(avatarFile.type)) {
          return Err(new Error('Поддерживаются JPG, PNG и WebP.'));
        }
        const ext = ({ 'image/jpeg':'jpg','image/png':'png','image/webp':'webp' } as const)[avatarFile.type as 'image/jpeg' | 'image/png' | 'image/webp'];
        if (typeof globalThis.crypto?.randomUUID !== 'function') {
          return Err(new Error('Браузер не поддерживает безопасную генерацию имени файла.'));
        }
        uploadedPath = userId + '/system-bots/zladen/' + globalThis.crypto.randomUUID() + '.' + ext;
        cleanupPath = uploadedPath;
        const storage = this.client?.storage?.from('avatars');
        if (!storage?.upload) return Err(new Error('Хранилище аватаров недоступно.'));
        const upload = await storage.upload(uploadedPath, avatarFile, {
          contentType: avatarFile.type,
          upsert: false
        });
        if (upload?.error) return Err(upload.error);
      }
      const result = await this.invokeForUser('owner_update', {
        display_name, username, avatar_path: uploadedPath
      }, userId);
      if (!result.ok && cleanupPath) {
        try { await this.client?.storage?.from('avatars')?.remove?.([cleanupPath]); }
        catch (error) {
          this.warn('zladen.avatar.cleanup_failed', { message: error instanceof Error ? error.message : String(error) });
        }
      }
      return result;
    } catch (error) {
      if (cleanupPath) {
        try { await this.client?.storage?.from('avatars')?.remove?.([cleanupPath]); }
        catch (cleanupError) {
          this.warn('zladen.avatar.cleanup_failed', { message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError) });
        }
      }
      this.warn('zladen.profile.update_failed', { message: error instanceof Error ? error.message : String(error) });
      return Err(error instanceof Error ? error : new Error(String(error || 'Неизвестная ошибка')));
    }
  }
}
