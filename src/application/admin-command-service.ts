import { Err, Ok } from '../core/result.ts';
import type { Result } from '../core/result.ts';

export interface AdminUser { readonly id: string; }
export interface AdminContext { readonly user: AdminUser; readonly client: AdminSupabaseClient; }
export interface AdminSupabaseError { readonly message?: string; readonly [key: string]: unknown; }
export interface AdminQueryResult<T = unknown> {
  readonly data: T | null;
  readonly error: AdminSupabaseError | null;
}
export interface AdminQueryBuilder extends PromiseLike<AdminQueryResult<unknown>> {
  update(values: Record<string, unknown>): AdminQueryBuilder;
  insert(values: Record<string, unknown> | readonly Record<string, unknown>[]): AdminQueryBuilder;
  upsert(values: Record<string, unknown> | readonly Record<string, unknown>[]): AdminQueryBuilder;
  delete(): AdminQueryBuilder;
  eq(column: string, value: unknown): AdminQueryBuilder;
  or(filters: string): AdminQueryBuilder;
  select(columns?: string): AdminQueryBuilder;
  order(column: string, options?: { ascending?: boolean }): AdminQueryBuilder;
  limit(count: number): AdminQueryBuilder;
  single<T extends Record<string, unknown> = Record<string, unknown>>(): Promise<AdminQueryResult<T>>;
  maybeSingle<T extends Record<string, unknown> = Record<string, unknown>>(): Promise<AdminQueryResult<T>>;
}
export interface AdminStorageBucket {
  upload(path: string, file: File, options: { contentType: string; upsert: boolean }): Promise<{ error: AdminSupabaseError | null }>;
  remove(paths: readonly string[]): Promise<{ error: AdminSupabaseError | null }>;
  getPublicUrl(path: string): { data: { publicUrl?: string | null } };
}
export interface AdminSupabaseClient {
  from(table: string): AdminQueryBuilder;
  rpc<T = unknown>(name: string, args?: Record<string, unknown>): Promise<AdminQueryResult<T>>;
  readonly storage: { from(bucket: string): AdminStorageBucket };
}
export interface AdminCommandServiceOptions {
  client?: AdminSupabaseClient | null;
  getUser?: () => AdminUser | null | undefined;
  canManage?: () => boolean;
  notify?: (...args: unknown[]) => void;
  documentRef?: Document;
  confirm?: (message: string) => boolean;
  logger?: unknown;
}
export interface AdminListOptions { limit?: number; offset?: number; }
export interface AdminLimitOptions { limit?: number; }
export interface SaveAdInput {
  title?: unknown; body?: unknown; url?: unknown; channelId?: string | null;
  imageFile?: File | null; amount?: number; paymentStatus?: string;
}
export interface NoticeInput { username?: string; title?: unknown; body?: unknown; }
export interface NotificationCampaignInput {
  title?: unknown; body?: unknown; imageFile?: File | null; imageUrl?: string | null;
  design?: 'winter' | 'aurora' | 'imperial' | 'minimal';
  deliveryMode?: 'message' | 'popup' | 'both'; startsAt?: string;
  repeatIntervalMinutes?: number; maxDeliveries?: number; active?: boolean;
}
export interface RevokeSessionOptions { skipConfirm?: boolean; }

/**
 * Admin mutation boundary over existing tables/RPCs.
 * Authorization is enforced by canManage (typically superadmin projection).
 */
export class AdminCommandService {
  private readonly client: AdminSupabaseClient | null | undefined;
  private readonly getUser?: () => AdminUser | null | undefined;
  private readonly canManage: () => boolean;
  private readonly notify: (...args: unknown[]) => void;
  private readonly document?: Document;
  private readonly confirm: (message: string) => boolean;
  private readonly logger: unknown;
  private readonly inFlight: Set<string>;
  constructor({
    client,
    getUser,
    canManage = () => false,
    notify = () => {},
    documentRef = globalThis.document,
    confirm = globalThis.confirm?.bind(globalThis),
    logger = null
  }: AdminCommandServiceOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.canManage = canManage;
    this.notify = notify;
    this.document = documentRef;
    this.confirm = confirm || (() => false);
    this.logger = logger;
    this.inFlight = new Set();
  }

  async exclusive<T>(key: string, operation: () => Promise<Result<T>>): Promise<Result<T>> {
    if (this.inFlight.has(key)) return Err(new Error('Операция уже выполняется.'));
    this.inFlight.add(key);
    try { return await operation(); }
    catch (error) { return Err(error); }
    finally { this.inFlight.delete(key); }
  }

  #requireAdmin(): Result<AdminContext, Error> {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Сначала войдите в аккаунт.'));
    if (!this.canManage()) return Err(new Error('Доступ закрыт: требуется роль superadmin.'));
    if (!this.client) return Err(new Error('Административный сервис временно недоступен.'));
    return Ok({ user, client: this.client });
  }

  async toggleAds(enabled: boolean) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;

    return this.exclusive('admin-toggle-ads', async () => {
      const { error } = await admin.value.client
        .from('rim_platform_settings')
        .update({
          ads_enabled: !!enabled,
          updated_by: admin.value.user.id,
          updated_at: new Date().toISOString()
        })
        .eq('id', true);
      if (error) return Err(error);
      return Ok(!!enabled);
    });
  }

  async setUserRole(userId: string, role: string) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    if (!userId) return Err(new Error('Не указан пользователь.'));
    const normalized = String(role || '').trim();
    if (!['user', 'moderator', 'admin', 'superadmin'].includes(normalized)) {
      return Err(new Error('Некорректная роль.'));
    }

    return this.exclusive(`admin-role:${userId}`, async () => {
      const { error } = await admin.value.client.rpc('rim_admin_update_user_role', {
        p_user_id: userId,
        p_role: normalized
      });
      if (error) return Err(error);
      return Ok(true);
    });
  }

  async listUsers({ limit = 150, offset = 0 }: AdminListOptions = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;

    const { data, error } = await admin.value.client.rpc('rim_admin_list_users_v2', {
      p_limit: limit,
      p_offset: offset
    });
    if (error) return Err(error);
    return Ok(data || []);
  }

  async searchUsers(query: string, { limit = 100 }: AdminLimitOptions = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const q = String(query || '').trim().replace(/^@/, '');
    if (q.length < 2) return Err(new Error('Введите минимум два символа для поиска.'));

    const { data, error } = await admin.value.client.rpc('rim_admin_search_users_v2', {
      p_query: q,
      p_limit: limit
    });
    if (error) return Err(error);
    return Ok(data || []);
  }

  normalizeAdUrl(url: unknown) {
    let value = String(url ?? '').trim() || null;
    if (!value) return Ok(null);
    if (/^@[a-z0-9_]{3,24}$/i.test(value)) return Ok('rim:' + value);
    if (/^tg:@[a-z0-9_]{3,32}$/i.test(value)) return Ok(value);
    if (/^rim:@[a-z0-9_]{3,24}$/i.test(value)) return Ok(value);
    if (/^https?:\/\//i.test(value)) return Ok(value);
    return Err(new Error('Укажите https://ссылку, @username канала РИМа или tg:@username канала Telegram.'));
  }

  async saveAd({
    title,
    body,
    url = null,
    channelId = null,
    imageFile = null,
    amount = 0,
    paymentStatus = 'unpaid'
  }: SaveAdInput = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;

    const adTitle = String(title ?? '').trim();
    const adBody = String(body ?? '').trim();
    if (!adTitle || !adBody) return Err(new Error('Заполните заголовок и текст объявления.'));

    const urlResult = this.normalizeAdUrl(url);
    if (!urlResult.ok) return urlResult;
    const destination = urlResult.value;

    const contractAmount = Number(amount);
    if (!Number.isFinite(contractAmount) || contractAmount < 0) {
      return Err(new Error('Некорректная сумма договора.'));
    }

    if (imageFile) {
      if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(imageFile.type) || imageFile.size > 5 * 1024 * 1024) {
        return Err(new Error('Изображение должно быть JPG, PNG, WEBP или GIF до 5 МБ.'));
      }
    }

    return this.exclusive('admin-save-ad', async () => {
      let media = null;
      if (imageFile) {
        const ext = (imageFile.name?.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
        const path = `${admin.value.user.id}/${crypto.randomUUID()}.${ext}`;
        const { error: up } = await admin.value.client.storage.from('rim-advertising').upload(path, imageFile, {
          contentType: imageFile.type,
          upsert: false
        });
        if (up) return Err(up);
        media = path;
      }

      const { data: campaign, error } = await admin.value.client
        .from('ad_campaigns')
        .insert({
          title: adTitle,
          body: adBody,
          media_url: media,
          destination_url: destination,
          placement: 'channel_feed',
          status: 'active',
          created_by: admin.value.user.id
        })
        .select('id')
        .single();
      if (error || !campaign || typeof campaign.id !== 'string' || !campaign.id) {
        if (media) {
          try { await admin.value.client.storage.from('rim-advertising').remove([media]); } catch { /* ignore */ }
        }
        return Err(error || new Error('Не удалось создать рекламную кампанию.'));
      }

      if (channelId) {
        const { error: te } = await admin.value.client.from('ad_campaign_targets').insert({
          campaign_id: campaign.id,
          target_type: 'channel',
          channel_id: channelId
        });
        if (te) {
          await admin.value.client.from('ad_campaigns').delete().eq('id', campaign.id);
          if (media) {
            try { await admin.value.client.storage.from('rim-advertising').remove([media]); } catch { /* ignore */ }
          }
          return Err(te);
        }
      }

      const { error: fe } = await admin.value.client.from('ad_campaign_financials').upsert({
        campaign_id: campaign.id,
        contract_amount: contractAmount,
        currency: 'RUB',
        payment_status: paymentStatus || 'unpaid',
        updated_at: new Date().toISOString()
      });
      if (fe) {
        return Ok({ campaign, warning: 'Кампания создана, но финансовая запись не сохранена: ' + (fe.message || fe) });
      }
      return Ok({ campaign });
    });
  }

  async listCampaigns({ limit = 100 }: AdminLimitOptions = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const { data, error } = await admin.value.client
      .from('ad_campaigns')
      .select('id,title,body,media_url,destination_url,placement,status,created_at,starts_at,ends_at')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) return Err(error);
    return Ok(data || []);
  }

  async sendNotice({ username = '', title, body }: NoticeInput = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const noticeTitle = String(title ?? '').trim();
    const noticeBody = String(body ?? '').trim();
    if (!noticeTitle || !noticeBody) {
      return Err(new Error('Заполните заголовок и текст обращения.'));
    }

    return this.exclusive('admin-send-notice', async () => {
      let userId = null;
      const raw = String(username ?? '').trim().replace(/^@/, '');
      if (raw) {
        const { data, error } = await admin.value.client
          .from('profiles')
          .select('id')
          .eq('username', raw)
          .maybeSingle();
        if (error) return Err(error);
        if (!data) return Err(new Error('Пользователь с таким username не найден.'));
        const resolvedUserId = data.id;
        if (typeof resolvedUserId !== 'string' || !resolvedUserId) {
          return Err(new Error('Некорректный идентификатор пользователя.'));
        }
        userId = resolvedUserId;
      }

      const { data, error } = await admin.value.client.rpc('rim_admin_send_notice', {
        p_user_id: userId,
        p_title: noticeTitle,
        p_body: noticeBody
      });
      if (error) return Err(error);
      return Ok(data);
    });
  }

  async createNotificationCampaign({
    title, body, imageFile = null, imageUrl = null, design = 'winter',
    deliveryMode = 'popup', startsAt = new Date().toISOString(),
    repeatIntervalMinutes = 0, maxDeliveries = 1, active = true
  }: NotificationCampaignInput = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const cleanTitle = String(title ?? '').trim();
    const cleanBody = String(body ?? '').trim();
    if (!cleanTitle || cleanTitle.length > 120 || !cleanBody || cleanBody.length > 4000) {
      return Err(new Error('Заголовок: до 120 символов; текст: от 1 до 4000 символов.'));
    }
    if (!['winter','aurora','imperial','minimal'].includes(design)) return Err(new Error('Неизвестный дизайн уведомления.'));
    if (!['message','popup','both'].includes(deliveryMode)) return Err(new Error('Неизвестный способ доставки.'));
    const repeat = Number(repeatIntervalMinutes);
    const count = Number(maxDeliveries);
    const start = new Date(startsAt);
    if (!Number.isInteger(repeat) || repeat < 0 || repeat > 525600) return Err(new Error('Интервал повтора должен быть от 0 до 525600 минут.'));
    if (!Number.isInteger(count) || count < 1 || count > 100) return Err(new Error('Количество показов должно быть от 1 до 100.'));
    if (Number.isNaN(start.getTime())) return Err(new Error('Некорректная дата начала.'));
    let mediaUrl = String(imageUrl ?? '').trim() || null;
    if (mediaUrl && !/^https:\/\//i.test(mediaUrl)) return Err(new Error('Ссылка на изображение должна начинаться с https://.'));
    if (imageFile) {
      if (!['image/jpeg','image/png','image/webp','image/gif'].includes(imageFile.type) || imageFile.size > 5 * 1024 * 1024) {
        return Err(new Error('Изображение должно быть JPG, PNG, WEBP или GIF до 5 МБ.'));
      }
    }
    return this.exclusive('admin-notification-create', async () => {
      let uploadedPath: string | null = null;
      if (imageFile) {
        const ext = (imageFile.name?.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
        const path = `${admin.value.user.id}/notifications/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await admin.value.client.storage.from('rim-advertising').upload(path, imageFile, {
          contentType: imageFile.type, upsert: false
        });
        if (uploadError) return Err(uploadError);
        uploadedPath = path;
        const { data } = admin.value.client.storage.from('rim-advertising').getPublicUrl(path);
        mediaUrl = data?.publicUrl || null;
        if (!mediaUrl) {
          try { await admin.value.client.storage.from('rim-advertising').remove([path]); } catch { /* cleanup best effort */ }
          return Err(new Error('Не удалось получить ссылку на изображение.'));
        }
      }
      const { data, error } = await admin.value.client.from('rim_admin_notification_campaigns').insert({
        title: cleanTitle, body: cleanBody, image_url: mediaUrl, design,
        delivery_mode: deliveryMode, starts_at: start.toISOString(),
        repeat_interval_minutes: repeat, max_deliveries: count,
        is_active: active === true, created_by: admin.value.user.id
      }).select('id,title,body,image_url,design,delivery_mode,starts_at,repeat_interval_minutes,max_deliveries,is_active,created_at').single();
      if (error || !data) {
        if (uploadedPath) {
          try { await admin.value.client.storage.from('rim-advertising').remove([uploadedPath]); } catch { /* cleanup best effort */ }
        }
        return Err(error || new Error('Не удалось создать кампанию уведомлений.'));
      }
      return Ok(data);
    });
  }

  async listNotificationCampaigns({ limit = 100 }: AdminLimitOptions = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const { data, error } = await admin.value.client.from('rim_admin_notification_campaigns')
      .select('id,title,body,image_url,design,delivery_mode,starts_at,repeat_interval_minutes,max_deliveries,is_active,created_at')
      .order('created_at', { ascending: false }).limit(limit);
    if (error) return Err(error);
    return Ok(data || []);
  }

  async setNotificationCampaignActive(id: string, active: boolean) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    if (!id) return Err(new Error('Не указана кампания.'));
    return this.exclusive(`admin-notification-status:${id}`, async () => {
      const { data, error } = await admin.value.client.from('rim_admin_notification_campaigns')
        .update({ is_active: active === true, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select('id,is_active')
        .maybeSingle();
      if (error) return Err(error);
      if (!data) return Err(new Error('Кампания не найдена или доступ запрещён.'));
      return Ok(data);
    });
  }

  async dashboardStats({ days = 14 }: { days?: number } = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;

    const [stats, series] = await Promise.all([
      admin.value.client.rpc('rim_admin_dashboard_stats_v2'),
      admin.value.client.rpc('rim_admin_analytics_timeseries', { p_days: days })
    ]);
    if (stats.error) return Err(stats.error);
    return Ok({
      stats: stats.data || {},
      series: series.error ? [] : (series.data || []),
      seriesError: series.error || null
    });
  }

  async findAdChannels(query: string, { limit = 30 }: AdminLimitOptions = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const raw = String(query ?? '').trim();
    if (raw.length < 2) return Err(new Error('Введите минимум два символа.'));
    const term = raw.replace(/[,%()]/g, ' ').trim();
    if (term.length < 2) return Err(new Error('Введите минимум два символа.'));

    const { data, error } = await admin.value.client
      .from('channels')
      .select('id,title,username')
      .or(`title.ilike.%${term}%,username.ilike.%${term}%`)
      .order('title')
      .limit(limit);
    if (error) return Err(error);
    return Ok(data || []);
  }

  async listSessions(userId: string) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    if (!userId) return Err(new Error('Не указан пользователь.'));
    const { data, error } = await admin.value.client.rpc('rim_admin_list_sessions', {
      p_user_id: userId
    });
    if (error) return Err(error);
    return Ok(data || []);
  }

  async revokeSession(sessionId: string, { skipConfirm = false }: RevokeSessionOptions = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    if (!sessionId) return Err(new Error('Не указан сеанс.'));
    if (!skipConfirm && !this.confirm('Завершить сеанс?')) return Ok({ cancelled: true });
    const { error } = await admin.value.client.rpc('rim_admin_revoke_session', {
      p_session_id: sessionId
    });
    if (error) return Err(error);
    return Ok(true);
  }
}
