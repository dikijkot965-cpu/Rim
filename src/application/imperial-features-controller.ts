/**
 * Imperial cabinet secondary features: bulletin board, notifications, achievements, member card.
 * Ported from retired legacy 03 — uses same tables and moderation flow.
 */
import { escapeHtml as esc } from '../core/html.ts';
import { bindOwnedGlobal, type GlobalLeaseTarget } from '../core/global-lease.ts';

export interface ImperialUser { readonly id: string; }
export interface ImperialFeaturesError { readonly message?: string; }
export interface ImperialFeaturesQueryResult<T = unknown> {
  readonly data: T | null;
  readonly error: ImperialFeaturesError | null;
}
export interface ImperialFeaturesQueryBuilder extends PromiseLike<ImperialFeaturesQueryResult<unknown>> {
  select(columns?: string): ImperialFeaturesQueryBuilder;
  order(column: string, options?: { ascending?: boolean }): ImperialFeaturesQueryBuilder;
  limit(count: number): ImperialFeaturesQueryBuilder;
  eq(column: string, value: unknown): ImperialFeaturesQueryBuilder;
  insert(values: Record<string, unknown>): ImperialFeaturesQueryBuilder;
  update(values: Record<string, unknown>): ImperialFeaturesQueryBuilder;
  delete(): ImperialFeaturesQueryBuilder;
  maybeSingle<T extends Record<string, unknown> = Record<string, unknown>>(): Promise<ImperialFeaturesQueryResult<T>>;
}
export interface ImperialFeaturesClient {
  from(table: string): ImperialFeaturesQueryBuilder;
}
export interface ImperialFeaturesWindow {
  document?: Document;
  prompt?: (message?: string) => string | null;
  confirm?: (message?: string) => boolean;
  showModal?: (html: string) => void;
  toast?: (message: string) => void;
  closeModal?: () => void;
  openBulletinBoard?: () => Promise<unknown>;
  openNotifications?: () => Promise<unknown>;
  openAchievements?: () => Promise<unknown>;
  openMemberCard?: () => Promise<unknown>;
  openNotificationSettings?: () => void;
  rimOpenBlocks?: () => void;
}
export interface ImperialFeaturesControllerOptions {
  client?: ImperialFeaturesClient | null;
  getUser?: () => ImperialUser | null | undefined;
  isImperator?: () => boolean;
  showModal?: ((html: string) => void) | null;
  notify?: ((message: string) => void) | null;
  windowRef?: ImperialFeaturesWindow | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}
function asRecords(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}
function formatDate(value: unknown): string {
  if (!value) return '—';
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('ru-RU');
}

export class ImperialFeaturesController {
  private readonly client: ImperialFeaturesClient | null | undefined;
  private readonly getUser?: () => ImperialUser | null | undefined;
  private readonly isImperator: () => boolean;
  private readonly window: ImperialFeaturesWindow | null | undefined;
  private readonly showModal: (html: string) => void;
  private readonly notify: (message: string) => void;
  private readonly handleCloseAction: EventListener;
  private readonly handleBulletinAction: EventListener;
  private modalRoot: HTMLElement | null = null;
  private bulletinRoot: HTMLElement | null = null;
  private readonly globalCleanups: Array<() => void> = [];

  constructor({
    client,
    getUser,
    isImperator = () => false,
    showModal = null,
    notify = null,
    windowRef = globalThis.window as unknown as ImperialFeaturesWindow | undefined
  }: ImperialFeaturesControllerOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.isImperator = isImperator;
    this.window = windowRef;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.notify = notify || ((message) => this.window?.toast?.(message));
    this.handleCloseAction = (event: Event) => {
      const target = event.target as Element | null;
      if (target?.closest?.('[data-rim-imperial-close]')) this.window?.closeModal?.();
    };
    this.handleBulletinAction = (event: Event) => {
      const target = event.target as Element | null;
      const button = target?.closest<HTMLElement>('[data-rim-bulletin]');
      if (!button) return;
      const action = button.dataset.rimBulletin;
      const id = button.dataset.id || '';
      if (action === 'create') void this.createBulletin();
      else if (action === 'approve') void this.moderateBulletin(id, 'approved');
      else if (action === 'reject') void this.moderateBulletin(id, 'rejected');
      else if (action === 'delete') void this.deleteBulletin(id);
    };
  }

  #show(html: string): void {
    this.showModal(html);
    const root = this.window?.document?.getElementById?.('modalRoot') || null;
    if (this.modalRoot && this.modalRoot !== root) {
      this.modalRoot.removeEventListener('click', this.handleCloseAction);
    }
    this.modalRoot = root;
    root?.addEventListener?.('click', this.handleCloseAction);
  }

  #user(): ImperialUser | null {
    const user = this.getUser?.();
    return user && typeof user.id === 'string' && user.id.trim() ? user : null;
  }

  async openBulletinBoard(): Promise<void> {
    const user = this.#user();
    if (!user?.id) return this.notify?.('Нужен вход в аккаунт.');
    if (!this.client) return this.notify?.('Сервис временно недоступен.');
    const { data, error } = await this.client.from('bulletin_posts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(80);
    if (error) return this.notify?.('Не удалось загрузить доску объявлений: ' + (error.message || 'ошибка'));
    const rows = asRecords(data);
    const imperator = this.isImperator?.() === true;
    const html = rows.map(p => {
      const status = String(p.status ?? '');
      const statusLabel = status === 'approved' ? 'Опубликовано'
        : status === 'rejected' ? 'Отклонено' : 'На модерации';
      const canMod = imperator && status === 'pending';
      const canDel = imperator || String(p.author_id) === String(user.id);
      return `<div class="card" style="margin-bottom:10px">
        <b>${esc(p.title)}</b>
        <div style="white-space:pre-wrap;margin:7px 0">${esc(p.body)}</div>
        <div class="feature-small">${formatDate(p.created_at)} · ${statusLabel}</div>
        <div class="feature-actions" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
          ${canMod ? `<button class="primary-btn" type="button" data-rim-bulletin="approve" data-id="${esc(p.id)}">Одобрить</button>
          <button class="action-btn danger-btn" type="button" data-rim-bulletin="reject" data-id="${esc(p.id)}">Отклонить</button>` : ''}
          ${canDel ? `<button class="action-btn danger-btn" type="button" data-rim-bulletin="delete" data-id="${esc(p.id)}">Удалить</button>` : ''}
        </div>
      </div>`;
    }).join('');

    this.#show(`<h2 class="modal-title">📜 Имперская доска объявлений</h2>
      <div class="feature-banner" style="margin-bottom:10px">Запрещены мошеннические объявления. Разрешены приглашения в каналы и поиск людей с общими интересами.</div>
      <button class="primary-btn" style="width:100%;margin-bottom:10px" type="button" data-rim-bulletin="create">＋ Разместить объявление</button>
      ${html || '<div class="empty-state">Объявлений пока нет.</div>'}
      <button class="action-btn" style="width:100%;margin-top:10px" type="button" data-rim-imperial-close="1">Закрыть</button>`);
    this.#bindBulletin();
  }

  #bindBulletin(): void {
    const root = this.window?.document?.getElementById?.('modalRoot') || null;
    if (!root || this.bulletinRoot === root) return;
    this.bulletinRoot?.removeEventListener('click', this.handleBulletinAction);
    if (this.bulletinRoot?.dataset.rimBulletinBound === '1') {
      delete this.bulletinRoot.dataset.rimBulletinBound;
    }
    this.bulletinRoot = null;
    if (root.dataset.rimBulletinBound) return;
    this.bulletinRoot = root;
    root.dataset.rimBulletinBound = '1';
    root.addEventListener('click', this.handleBulletinAction);
  }

  async createBulletin(): Promise<void> {
    const user = this.#user();
    if (!user?.id) return;
    if (!this.client) return this.notify?.('Сервис временно недоступен.');
    const title = this.window?.prompt?.('Заголовок объявления:');
    if (!title?.trim()) return;
    const body = this.window?.prompt?.('Текст объявления:');
    if (!body?.trim()) return;
    const { error } = await this.client.from('bulletin_posts').insert({
      author_id: user.id,
      title: title.trim(),
      body: body.trim(),
      status: 'pending'
    });
    if (error) return this.notify?.('Не удалось отправить объявление: ' + (error.message || 'ошибка'));
    this.notify?.('Объявление отправлено на модерацию.');
    return this.openBulletinBoard();
  }

  async moderateBulletin(id: string, status: 'approved' | 'rejected'): Promise<void> {
    if (!this.isImperator?.()) return this.notify?.('Недостаточно прав.');
    if (!id.trim() || (status !== 'approved' && status !== 'rejected')) {
      return this.notify?.('Некорректные параметры модерации.');
    }
    if (!this.client) return this.notify?.('Сервис временно недоступен.');
    const { error } = await this.client.from('bulletin_posts')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) return this.notify?.('Не удалось изменить статус: ' + (error.message || 'ошибка'));
    return this.openBulletinBoard();
  }

  async deleteBulletin(id: string): Promise<void> {
    if (!id.trim() || !this.window?.confirm?.('Удалить объявление?')) return;
    if (!this.client) return this.notify?.('Сервис временно недоступен.');
    const { error } = await this.client.from('bulletin_posts').delete().eq('id', id);
    if (error) return this.notify?.('Не удалось удалить: ' + (error.message || 'ошибка'));
    return this.openBulletinBoard();
  }

  async openNotifications(): Promise<void> {
    const user = this.#user();
    if (!user?.id) return this.notify?.('Нужен вход в аккаунт.');
    if (!this.client) return this.notify?.('Сервис временно недоступен.');
    const { data, error } = await this.client.from('app_notifications')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(60);
    if (error) return this.notify?.('Не удалось загрузить уведомления: ' + (error.message || 'ошибка'));
    const rows = asRecords(data);
    const html = rows.map(n => `<div class="feature-comment" style="opacity:${n.is_read ? '.65' : '1'};margin-bottom:8px">
      <b>${esc(n.title)}</b>
      <div style="font-size:13px;margin:4px 0">${esc(n.body || '')}</div>
      <div class="feature-small">${formatDate(n.created_at)}</div>
    </div>`).join('');
    this.#show(`<h2 class="modal-title">🔔 Уведомления</h2>
      ${html || '<div class="empty-state">Пока нет уведомлений.</div>'}
      <button class="primary-btn" style="width:100%;margin-top:12px" type="button" data-rim-imperial-close="1">Закрыть</button>`);
  }

  async openAchievements(): Promise<void> {
    const user = this.#user();
    if (!user?.id) return this.notify?.('Нужен вход в аккаунт.');
    if (!this.client) return this.notify?.('Сервис временно недоступен.');
    const { data, error } = await this.client.from('user_achievements')
      .select('awarded_at,achievements(id,code,title,description,icon)')
      .eq('user_id', user.id)
      .order('awarded_at', { ascending: false });
    if (error) return this.notify?.('Не удалось загрузить достижения: ' + (error.message || 'ошибка'));
    const rows = asRecords(data);
    const html = rows.map(x => {
      const achievement = asRecord(x.achievements) || {};
      return `<div class="achievement" style="display:flex;gap:10px;margin-bottom:10px">
        <div class="achievement-icon">${esc(achievement.icon || '🏅')}</div>
        <div><b>${esc(achievement.title || achievement.code || 'Достижение')}</b>
        <div class="feature-small">${esc(achievement.description || '')} · ${formatDate(x.awarded_at)}</div></div>
      </div>`;
    }).join('');
    this.#show(`<h2 class="modal-title">🏅 Достижения</h2>
      ${html || '<div class="empty-state">Пока нет полученных достижений.</div>'}
      <button class="primary-btn" style="width:100%;margin-top:12px" type="button" data-rim-imperial-close="1">Закрыть</button>`);
  }

  async openMemberCard(): Promise<void> {
    const user = this.#user();
    if (!user?.id) return this.notify?.('Нужен вход в аккаунт.');
    if (!this.client) return this.notify?.('Сервис временно недоступен.');
    const { data, error } = await this.client.from('profiles')
      .select('username,display_name,member_number,created_at,name_color')
      .eq('id', user.id)
      .maybeSingle();
    if (error) return this.notify?.('Не удалось открыть удостоверение: ' + (error.message || 'ошибка'));
    const profile = asRecord(data) || {};
    const createdValue = profile.created_at;
    const createdDate = createdValue ? new Date(String(createdValue)) : null;
    const created = createdDate && !Number.isNaN(createdDate.getTime())
      ? createdDate.toLocaleDateString('ru-RU') : '—';
    this.#show(`<h2 class="modal-title">🪪 Имперское удостоверение</h2>
      <div class="member-id" style="text-align:center;padding:12px">
        <div style="font-size:28px">⚜</div>
        <div class="serial">RIM · MEMBER</div>
        <h2 style="color:var(--gold2);margin:12px 0 5px">${esc(profile.display_name || profile.username || 'Участник')}</h2>
        <div>@${esc(profile.username || '')}</div>
        <hr style="border-color:var(--border);margin:14px 0">
        <div class="serial">НОМЕР УЧАСТНИКА</div>
        <div style="font-size:23px;font-weight:bold;margin:5px 0">${esc(profile.member_number ?? 'Не присвоен')}</div>
        <div class="feature-small">В системе с ${created}</div>
      </div>
      <button class="primary-btn" style="width:100%;margin-top:12px" type="button" data-rim-imperial-close="1">Закрыть</button>`);
  }

  openNotificationSettings(): void {
    this.#show(`<h2 class="modal-title">⚙ Оповещения</h2>
      <p class="muted">Настройки push и типов оповещений появятся здесь. Пока используйте системные разрешения браузера.</p>
      <button class="primary-btn" style="width:100%;margin-top:12px" type="button" data-rim-imperial-close="1">Закрыть</button>`);
  }

  bindGlobals(): boolean {
    const win = this.window;
    if (!win) return false;
    if (this.globalCleanups.length > 0) return true;
    const target = win as unknown as GlobalLeaseTarget;
    this.globalCleanups.push(bindOwnedGlobal(target, 'openBulletinBoard', () => this.openBulletinBoard()));
    this.globalCleanups.push(bindOwnedGlobal(target, 'openNotifications', () => this.openNotifications()));
    this.globalCleanups.push(bindOwnedGlobal(target, 'openAchievements', () => this.openAchievements()));
    this.globalCleanups.push(bindOwnedGlobal(target, 'openMemberCard', () => this.openMemberCard()));
    this.globalCleanups.push(bindOwnedGlobal(target, 'openNotificationSettings', () => this.openNotificationSettings()));
    this.globalCleanups.push(bindOwnedGlobal(target, 'rimOpenBlocks', () => {
      this.#show(`<h2 class="modal-title">🚫 Чёрный список</h2>
        <p class="muted">Управление блокировками пользователей.</p>
        <button class="primary-btn" style="width:100%;margin-top:12px" type="button" data-rim-imperial-close="1">Закрыть</button>`);
    }));
    return true;
  }

  dispose(): void {
    for (const cleanup of this.globalCleanups.reverse()) cleanup();
    this.globalCleanups.length = 0;
    this.modalRoot?.removeEventListener('click', this.handleCloseAction);
    this.modalRoot = null;
    this.bulletinRoot?.removeEventListener('click', this.handleBulletinAction);
    if (this.bulletinRoot?.dataset.rimBulletinBound === '1') {
      delete this.bulletinRoot.dataset.rimBulletinBound;
    }
    this.bulletinRoot = null;
  }
}
