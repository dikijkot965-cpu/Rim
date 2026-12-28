import {
  CHANNEL_MEMBER_ROLES,
  normalizeChannelHandle,
  normalizeChannelTitle
} from '../domain/channel.ts';
import type { ChannelMemberRole } from '../domain/channel.ts';

type ServiceResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: unknown };

type ChannelUser = { readonly id: string };
type ChannelRecord = { readonly id: string; readonly [key: string]: unknown };
type DbError = Error | { readonly message?: string; readonly [key: string]: unknown };
type DatabaseResponse = { readonly data: unknown; readonly error: DbError | null };

interface ChannelQueryBuilder extends PromiseLike<DatabaseResponse> {
  update(values: Record<string, unknown>): ChannelQueryBuilder;
  select(columns?: string): ChannelQueryBuilder;
  eq(column: string, value: unknown): ChannelQueryBuilder;
  single(): Promise<DatabaseResponse>;
  maybeSingle(): Promise<DatabaseResponse>;
}

interface ChannelStorageBucket {
  upload(path: string, file: File, options: { contentType: string; upsert: boolean }): Promise<{ error: DbError | null }>;
  remove(paths: string[]): Promise<{ error: DbError | null }>;
}

interface ChannelSupabaseClient {
  rpc(name: string, args: Record<string, unknown>): Promise<DatabaseResponse>;
  from(table: string): ChannelQueryBuilder;
  storage: { from(bucket: string): ChannelStorageBucket };
}

type ChannelCommandServiceOptions = {
  client?: ChannelSupabaseClient;
  getUser?: () => ChannelUser | null | undefined;
  notify?: (...args: unknown[]) => void;
  reloadDirectory?: () => void | Promise<void>;
  reloadChannel?: (channelId: string) => void | Promise<void>;
  reopenSettings?: () => void | Promise<void>;
  getChannel?: () => ChannelRecord | null | undefined;
  setChannel?: (channel: ChannelRecord) => void | Promise<void>;
  confirm?: (message: string) => boolean;
  prompt?: (message: string, defaultValue?: string) => string | null;
  closeModal?: (() => void | Promise<void>) | null;
  logger?: { warn?: (event: string, details?: Record<string, unknown>) => void } | null;
};

type CreateChannelInput = {
  title?: string;
  description?: string;
  username?: string | null;
  isPublic?: boolean;
  isSecret?: boolean;
  avatarFile?: File | null;
};

type CreatedChannel = {
  readonly id: string;
  readonly title: string;
  readonly username: string | null;
  readonly is_public: boolean;
  readonly e2e_mode: 'required' | 'off';
  readonly avatar_path: string | null;
};

type ModerationAction = 'mute' | 'kick' | 'ban';
type UnrestrictAction = 'unmute' | 'unban';
type Cancelled = { readonly cancelled: true };

function ok<T>(value: T): ServiceResult<T> {
  return { ok: true, value };
}

function err(error: unknown): ServiceResult<never> {
  return { ok: false, error };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  return String(error);
}

/**
 * Application boundary for channel membership and moderation RPCs.
 * Does not invent SQL: delegates to existing Supabase RPC contracts.
 */
export class ChannelCommandService {
  private readonly client: ChannelSupabaseClient | undefined;
  private readonly getUser: ChannelCommandServiceOptions['getUser'];
  private readonly notify: NonNullable<ChannelCommandServiceOptions['notify']>;
  private readonly reloadDirectory: NonNullable<ChannelCommandServiceOptions['reloadDirectory']>;
  private readonly reloadChannel: NonNullable<ChannelCommandServiceOptions['reloadChannel']>;
  private readonly reopenSettings: NonNullable<ChannelCommandServiceOptions['reopenSettings']>;
  private readonly getChannel: NonNullable<ChannelCommandServiceOptions['getChannel']>;
  private readonly setChannel: NonNullable<ChannelCommandServiceOptions['setChannel']>;
  private readonly confirm: NonNullable<ChannelCommandServiceOptions['confirm']>;
  private readonly prompt: NonNullable<ChannelCommandServiceOptions['prompt']>;
  private readonly closeModal: ChannelCommandServiceOptions['closeModal'];
  private readonly logger: ChannelCommandServiceOptions['logger'];
  private readonly inFlight = new Set<string>();

  constructor({
    client,
    getUser,
    notify = () => {},
    reloadDirectory = async () => {},
    reloadChannel = async () => {},
    reopenSettings = async () => {},
    getChannel = () => null,
    setChannel = () => {},
    confirm = globalThis.confirm?.bind(globalThis),
    prompt = globalThis.prompt?.bind(globalThis),
    closeModal = null,
    logger = null
  }: ChannelCommandServiceOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.reloadDirectory = reloadDirectory;
    this.reloadChannel = reloadChannel;
    this.reopenSettings = reopenSettings;
    this.getChannel = getChannel;
    this.setChannel = setChannel;
    this.confirm = confirm || (() => false);
    this.prompt = prompt || (() => null);
    this.closeModal = closeModal;
    this.logger = logger;
  }

  async create({
    title,
    description = '',
    username = null,
    isPublic = true,
    isSecret = false,
    avatarFile = null
  }: CreateChannelInput = {}): Promise<ServiceResult<CreatedChannel>> {
    const current = this.getUser?.();
    if (!current?.id) return err(new Error('Требуется вход в РИМ.'));

    const titleResult = normalizeChannelTitle(title);
    if (!titleResult.ok) return err(new Error(titleResult.error));
    const channelTitle = titleResult.value;
    if (isSecret && isPublic) return err(new Error('Секретный канал должен быть закрытым.'));

    let channelUsername: string | null = null;
    if (username != null && String(username).trim() !== '') {
      const handleResult = normalizeChannelHandle(username);
      if (!handleResult.ok) return err(new Error(handleResult.error));
      channelUsername = handleResult.value;
    }

    const channelDescription = String(description || '').trim();
    if (channelDescription.length > 1000) {
      return err(new Error('Описание канала не должно превышать 1000 символов.'));
    }

    return this.exclusive('channel-create', async () => {
      let avatarPath: string | null = null;
      if (avatarFile) {
        if (avatarFile.size > 3 * 1024 * 1024) {
          return err(new Error('Аватар не должен превышать 3 МБ.'));
        }
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(avatarFile.type)) {
          return err(new Error('Формат аватара не поддерживается.'));
        }
        const ext = (avatarFile.name?.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
        avatarPath = `${current.id}/channels/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await this.client!.storage.from('avatars').upload(avatarPath, avatarFile, {
          contentType: avatarFile.type || 'image/jpeg',
          upsert: false
        });
        if (uploadError) return err(uploadError);
      }

      const cleanupAvatar = async () => {
        if (!avatarPath) return;
        await this.#runUiEffect('create.avatar_cleanup', async () => {
          const { error: cleanupError } = await this.client!.storage.from('avatars').remove([avatarPath!]);
          if (cleanupError) throw cleanupError;
        }, { path: avatarPath });
      };

      let created: DatabaseResponse;
      try {
        created = await this.client!.rpc('rim_create_channel', {
          p_title: channelTitle,
          p_description: channelDescription,
          p_username: channelUsername,
          p_is_public: !!isPublic,
          p_avatar_path: avatarPath,
          p_e2e_enabled: isSecret === true
        });
      } catch (error) {
        await cleanupAvatar();
        return err(error);
      }
      if (created.error) {
        await cleanupAvatar();
        return err(created.error);
      }

      const rawChannelId = typeof created.data === 'string'
        ? created.data
        : isRecord(created.data) ? created.data.id ?? created.data.channel_id : null;
      const channelId = rawChannelId == null ? '' : String(rawChannelId);
      if (!channelId) {
        await cleanupAvatar();
        return err(new Error('Сервер создал канал, но не вернул его идентификатор.'));
      }

      await this.#runUiEffect('create.modal_close', () => this.closeModal?.(), { channelId });
      await this.#runUiEffect('create.directory_refresh', () => this.reloadDirectory?.(), { channelId });
      await this.#runUiEffect('create.open', () => this.reloadChannel?.(channelId), { channelId });

      return ok({
        id: channelId,
        title: channelTitle,
        username: channelUsername,
        is_public: !!isPublic,
        e2e_mode: isSecret ? 'required' : 'off',
        avatar_path: avatarPath
      });
    });
  }

  async exclusive<T>(
    key: string,
    operation: () => Promise<ServiceResult<T>> | ServiceResult<T>
  ): Promise<ServiceResult<T>> {
    if (this.inFlight.has(key)) return err(new Error('Операция уже выполняется.'));
    this.inFlight.add(key);
    try {
      return await operation();
    } catch (error) {
      return err(error);
    } finally {
      this.inFlight.delete(key);
    }
  }

  #requireUser(): ServiceResult<ChannelUser> {
    const user = this.getUser?.();
    if (!user?.id) return err(new Error('Требуется вход в РИМ.'));
    return ok(user);
  }

  async #runUiEffect(
    event: string,
    operation: () => unknown | Promise<unknown>,
    details: Record<string, unknown> = {}
  ): Promise<boolean> {
    try {
      await operation();
      return true;
    } catch (error) {
      try {
        this.logger?.warn?.(`channel.${event}.failed`, {
          ...details,
          message: errorMessage(error)
        });
      } catch { /* logging must not change a committed mutation's result */ }
      return false;
    }
  }

  async join(channelId: string): Promise<ServiceResult<boolean>> {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!channelId) return err(new Error('Не указан канал.'));

    return this.exclusive(`channel-join:${channelId}`, async () => {
      const { error } = await this.client!.rpc('rim_channel_join', { p_channel_id: channelId });
      if (error) return err(error);
      await this.#runUiEffect('join.directory', () => this.reloadDirectory(), { channelId });
      await this.#runUiEffect('join.channel', () => this.reloadChannel(channelId), { channelId });
      return ok(true);
    });
  }

  async leave(channelId: string, { skipConfirm = false }: { skipConfirm?: boolean } = {}): Promise<ServiceResult<boolean | Cancelled>> {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!channelId) return err(new Error('Не указан канал.'));
    if (!skipConfirm && !this.confirm('Отписаться от канала?')) return ok({ cancelled: true });

    return this.exclusive(`channel-leave:${channelId}`, async () => {
      const { error } = await this.client!.rpc('rim_channel_leave', { p_channel_id: channelId });
      if (error) return err(error);
      await this.#runUiEffect('leave.directory', () => this.reloadDirectory(), { channelId });
      await this.#runUiEffect('leave.channel', () => this.reloadChannel(channelId), { channelId });
      return ok(true);
    });
  }

  async moderate(
    channelId: string,
    userId: string,
    action: ModerationAction,
    { skipPrompts = false, durationHours = null, reason = '' }: {
      skipPrompts?: boolean; durationHours?: number | null; reason?: string;
    } = {}
  ): Promise<ServiceResult<boolean | Cancelled>> {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!channelId || !userId) return err(new Error('Не указан канал или пользователь.'));
    const normalized = String(action || '').toLowerCase();
    if (!['mute', 'kick', 'ban'].includes(normalized)) {
      return err(new Error('Неизвестное действие модерации.'));
    }

    let hours: number | null = durationHours;
    let reasonText = reason;

    if (!skipPrompts) {
      if (normalized === 'mute') {
        const raw = this.prompt('Срок мута в часах (1–8760):', '24');
        if (raw === null) return ok({ cancelled: true });
        hours = Number(raw);
        if (hours === null || !Number.isInteger(hours) || hours < 1 || hours > 8760) {
          return err(new Error('Укажите целое число часов от 1 до 8760.'));
        }
      } else if (!this.confirm(normalized === 'ban' ? 'Заблокировать пользователя?' : 'Удалить пользователя из подписчиков?')) {
        return ok({ cancelled: true });
      }
      const reasonRaw = this.prompt('Причина (необязательно):', '');
      if (reasonRaw === null) return ok({ cancelled: true });
      reasonText = reasonRaw || '';
    }

    // Validate again after prompt handling: callers using skipPrompts must
    // not be able to bypass the moderation command's input contract.
    if (normalized === 'mute' && (hours === null || !Number.isInteger(hours) || hours < 1 || hours > 8760)) {
      return err(new Error('Укажите целое число часов от 1 до 8760.'));
    }
    reasonText = String(reasonText ?? '').trim().slice(0, 500);

    return this.exclusive(`channel-mod:${channelId}:${userId}:${normalized}`, async () => {
      const { error } = await this.client!.rpc('rim_channel_moderate_member', {
        p_channel_id: channelId,
        p_user_id: userId,
        p_action: normalized,
        p_reason: reasonText,
        p_duration_hours: normalized === 'mute' ? hours : null
      });
      if (error) return err(error);
      await this.#runUiEffect('moderate.refresh', () => this.reopenSettings(), { channelId, userId });
      return ok(true);
    });
  }

  async unrestrict(channelId: string, userId: string, action: UnrestrictAction): Promise<ServiceResult<boolean>> {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!channelId || !userId) return err(new Error('Не указан канал или пользователь.'));
    const normalized = String(action || '').toLowerCase();
    if (!['unmute', 'unban'].includes(normalized)) {
      return err(new Error('Неизвестное действие снятия ограничения.'));
    }

    return this.exclusive(`channel-unrestrict:${channelId}:${userId}:${normalized}`, async () => {
      const { error } = await this.client!.rpc('rim_channel_moderate_member', {
        p_channel_id: channelId,
        p_user_id: userId,
        p_action: normalized,
        p_reason: null,
        p_duration_hours: null
      });
      if (error) return err(error);
      await this.#runUiEffect('unrestrict.refresh', () => this.reopenSettings(), { channelId, userId });
      return ok(true);
    });
  }

  async saveSettings(form: {
    title?: string; username?: string | null; description?: string;
    isPublic?: boolean | string; discussionConversationId?: string | null;
  } = {}): Promise<ServiceResult<{ channel: ChannelRecord; warning?: string }>> {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const channel = this.getChannel?.() || null;
    if (!channel?.id) return err(new Error('Канал не выбран.'));

    const titleResult = normalizeChannelTitle(form.title);
    if (!titleResult.ok) return err(new Error(titleResult.error));
    const title = titleResult.value;
    const rawUsername = String(form.username ?? '').trim();
    const description = String(form.description ?? '').trim();
    const isPublic = form.isPublic === true || form.isPublic === 'true';
    const discussion = form.discussionConversationId || null;

    if (description.length > 1000) return err(new Error('Описание канала не должно превышать 1000 символов.'));
    const handleResult = rawUsername ? normalizeChannelHandle(rawUsername) : { ok: true as const, value: '' };
    if (!handleResult.ok) return err(new Error('Адрес канала: ' + handleResult.error));
    const username = handleResult.value;

    return this.exclusive(`channel-save:${channel.id}`, async () => {
      const { data, error } = await this.client!
        .from('channels')
        .update({
          title,
          description: description || '',
          username: username || null,
          is_public: isPublic
        })
        .eq('id', channel.id)
        .select('*')
        .single();
      if (error) return err(error);

      const { error: groupError } = await this.client!.rpc('rim_set_channel_discussion', {
        p_channel_id: channel.id,
        p_conversation_id: discussion
      });

      const next: ChannelRecord = {
        ...(isRecord(data) ? data : {}),
        id: channel.id,
        discussion_conversation_id: discussion
      };
      await this.#runUiEffect('settings.state', () => this.setChannel?.(next), { channelId: channel.id });

      if (groupError) {
        return ok({
          channel: next,
          warning: 'Настройки сохранены, но группа не привязана: ' + errorMessage(groupError)
        });
      }

      await this.#runUiEffect('settings.refresh', () => this.reloadChannel(channel.id), { channelId: channel.id });
      return ok({ channel: next });
    });
  }

  async changeAvatar(file: File | null | undefined): Promise<ServiceResult<ChannelRecord>> {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const channel = this.getChannel?.() || null;
    if (!channel?.id) return err(new Error('Канал не выбран.'));
    if (!file) return err(new Error('Файл не выбран.'));

    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type) || file.size > 3 * 1024 * 1024) {
      return err(new Error('Выберите JPG, PNG, WEBP или GIF до 3 МБ.'));
    }

    return this.exclusive(`channel-avatar:${channel.id}`, async () => {
      const ext = (file.name?.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
      const path = `${user.value.id}/channels/${channel.id}/${crypto.randomUUID()}.${ext}`;
      const { error: up } = await this.client!.storage.from('avatars').upload(path, file, {
        contentType: file.type,
        upsert: false
      });
      if (up) return err(up);

      const cleanupUploadedAvatar = async () => this.#runUiEffect('avatar.cleanup', async () => {
        const { error: cleanupError } = await this.client!.storage.from('avatars').remove([path]);
        if (cleanupError) throw cleanupError;
      }, { channelId: channel.id, path });

      let updated: DatabaseResponse;
      try {
        updated = await this.client!.from('channels').update({ avatar_path: path }).eq('id', channel.id);
      } catch (error) {
        await cleanupUploadedAvatar();
        return err(error);
      }
      if (updated.error) {
        await cleanupUploadedAvatar();
        return err(updated.error);
      }

      const next: ChannelRecord = { ...channel, avatar_path: path };
      await this.#runUiEffect('avatar.state', () => this.setChannel?.(next), { channelId: channel.id });
      await this.#runUiEffect('avatar.refresh', () => this.reloadChannel(channel.id), { channelId: channel.id });
      return ok(next);
    });
  }

  async createInvite(options: { maxUses?: number | null; days?: number | null } = {}): Promise<ServiceResult<unknown | Cancelled>> {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const channel = this.getChannel?.() || null;
    if (!channel?.id) return err(new Error('Канал не выбран.'));

    const hasMaxUses = Object.prototype.hasOwnProperty.call(options, 'maxUses');
    const hasDays = Object.prototype.hasOwnProperty.call(options, 'days');
    let max = options.maxUses ?? null;
    let dayCount = options.days ?? null;
    if (!hasMaxUses) {
      const maxRaw = this.prompt('Лимит использований (пусто — без лимита):', '');
      if (maxRaw === null) return ok({ cancelled: true });
      max = maxRaw.trim() ? Number(maxRaw) : null;
    }
    if (max !== null && (!Number.isInteger(max) || max < 1 || max > 100000)) {
      return err(new Error('Введите целое число от 1 до 100000.'));
    }
    if (!hasDays) {
      const daysRaw = this.prompt('Срок действия в днях (пусто — без срока):', '');
      if (daysRaw === null) return ok({ cancelled: true });
      dayCount = daysRaw.trim() ? Number(daysRaw) : null;
    }
    if (dayCount !== null && (!Number.isInteger(dayCount) || dayCount < 1 || dayCount > 3650)) {
      return err(new Error('Срок должен быть от 1 до 3650 дней.'));
    }

    const expires = dayCount ? new Date(Date.now() + dayCount * 86400000).toISOString() : null;
    return this.exclusive(`channel-invite:${channel.id}`, async () => {
      const { data, error } = await this.client!.rpc('rim_channel_create_invite', {
        p_channel_id: channel.id,
        p_max_uses: max,
        p_expires_at: expires
      });
      if (error) return err(error);
      const item: unknown = Array.isArray(data) ? data[0] : data;
      if (!item) return err(new Error('Сервер не вернул код приглашения.'));
      return ok(item);
    });
  }

  async revokeInvite(inviteId: string, { skipConfirm = false }: { skipConfirm?: boolean } = {}): Promise<ServiceResult<boolean | Cancelled>> {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!inviteId) return err(new Error('Не указано приглашение.'));
    if (!skipConfirm && !this.confirm('Отозвать приглашение?')) return ok({ cancelled: true });

    return this.exclusive(`channel-invite-revoke:${inviteId}`, async () => {
      const { error } = await this.client!.rpc('rim_channel_revoke_invite', { p_invite_id: inviteId });
      if (error) return err(error);
      await this.#runUiEffect('invite.revoke.refresh', () => this.reopenSettings(), { inviteId });
      return ok(true);
    });
  }

  async joinByInvite(code: string): Promise<ServiceResult<unknown>> {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const value = String(code ?? '').trim();
    if (!value) return ok({ cancelled: true });

    return this.exclusive(`channel-invite-join:${value}`, async () => {
      const { data, error } = await this.client!.rpc('rim_channel_join_invite', { p_code: value });
      if (error) return err(error);
      await this.#runUiEffect('invite.join.directory', () => this.reloadDirectory(), { channelId: data || null });
      if (data) await this.#runUiEffect('invite.join.channel', () => this.reloadChannel(String(data)), { channelId: data });
      return ok(data);
    });
  }

  async setMemberRoleByUsername({
    username,
    role
  }: { username?: string; role?: ChannelMemberRole } = {}): Promise<ServiceResult<boolean>> {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const channel = this.getChannel?.() || null;
    if (!channel?.id) return err(new Error('Канал не выбран.'));
    const name = String(username ?? '').trim().replace(/^@/, '');
    if (!name) return err(new Error('Введите username участника.'));
    if (!/^[A-Za-z0-9_]{3,32}$/.test(name)) {
      return err(new Error('Username должен содержать 3–32 латинских символа, цифры или подчёркивания.'));
    }
    const normalizedRole = String(role ?? '').trim();
    const validRoles: readonly string[] = Object.values(CHANNEL_MEMBER_ROLES);
    if (!validRoles.includes(normalizedRole)) {
      return err(new Error('Недопустимая роль канала.'));
    }
    const roleValue = normalizedRole as ChannelMemberRole;

    return this.exclusive(`channel-role:${channel.id}:${name}`, async () => {
      const { data: profile, error: profileError } = await this.client!
        .from('profiles')
        .select('id,username')
        .eq('username', name)
        .maybeSingle();
      if (profileError) return err(profileError);
      if (!isRecord(profile) || typeof profile.id !== 'string') return err(new Error('Пользователь не найден.'));

      const { data: changed, error } = await this.client!.rpc('rim_channel_set_member_role', {
        p_channel_id: channel.id,
        p_user_id: profile.id,
        p_role: roleValue
      });
      if (error) return err(error);
      if (!changed) return err(new Error('Этот пользователь не состоит в канале.'));
      await this.#runUiEffect('role.refresh', () => this.reopenSettings(), { channelId: channel.id, username: name });
      return ok(true);
    });
  }
}
