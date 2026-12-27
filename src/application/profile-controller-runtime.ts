interface ProfileControllerRuntimeProfile extends Record<string, any> {
  id?: string | number | null;
  username?: string | null;
  display_name?: string | null;
  avatar_path?: string | null;
  avatar_url?: string | null;
  avatar_display_url?: string | null;
  bio?: string | null;
  member_number?: string | number | null;
  name_color?: string | null;
  created_at?: string | null;
}

interface ProfileControllerRuntimePrivateDetails {
  birth_date?: string | null;
  birth_date_visibility?: 'private' | 'contacts' | 'public' | null;
}

interface ProfileControllerRuntimeWindow extends Window {
  showModal?: (html: string) => void;
  closeModal?: () => void;
  startChatWith?: (userId: string) => void;
  startSecretChatWith?: (userId: string) => void;
  rimOpenAddUserToGroup?: (userId: string, username: string) => void;
  openMemberCard?: () => void;
  signOut?: () => void;
}

interface ProfileControllerRuntimeLogger {
  warn?: (event: string, context?: Record<string, unknown>) => void;
}

interface ProfileControllerRuntimeOptions {
  client?: any;
  getUser?: () => { id?: string | number | null } | null | undefined;
  getProfile?: () => ProfileControllerRuntimeProfile | null | undefined;
  setProfile?: ((profile: ProfileControllerRuntimeProfile) => void) | null;
  isImperator?: () => boolean;
  notify?: (message: string) => void;
  showModal?: ((html: string) => void) | null;
  closeModal?: (() => void) | null;
  documentRef?: Document | null;
  windowRef?: ProfileControllerRuntimeWindow | null;
  logger?: ProfileControllerRuntimeLogger | null;
}

import { Err, Ok } from '../core/result.js';
import { prepareAvatarImage } from './avatar-image-processor.js';

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  } as Record<string, string>)[ch]);
}

function initials(name: unknown): string {
  const text = String(name || '?').trim();
  return (text.slice(0, 1) || '?').toUpperCase();
}

/**
 * Own profile open/save boundary.
 * Preserves imperial profile modal contract (fields + actions).
 */
export class ProfileController {
  private client: any;
  private getUser: ProfileControllerRuntimeOptions['getUser'];
  private getProfile: ProfileControllerRuntimeOptions['getProfile'];
  private setProfile: ProfileControllerRuntimeOptions['setProfile'];
  private isImperator: () => boolean;
  private notify: (message: string) => void;
  private showModal: (html: string) => void;
  private closeModal: () => void;
  private document: Document | null | undefined;
  private window: ProfileControllerRuntimeWindow | null | undefined;
  private logger: ProfileControllerRuntimeLogger | null | undefined;
  private privateDetails: ProfileControllerRuntimePrivateDetails | null;
  private inFlight: Set<string>;
  private ensureInFlight: Map<string, Promise<any>>;
  private boundModal: HTMLElement | null;
  private previewUrl: string | null;
  private disposed: boolean;
  private profileLoadSequence: number;
  private publicProfileSequence: number;
  private handleModalAction: (event: any) => void;

  constructor({
    client,
    getUser,
    getProfile,
    setProfile = null,
    isImperator = () => false,
    notify = () => {},
    showModal = null,
    closeModal = null,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null
  }: ProfileControllerRuntimeOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getProfile = getProfile;
    this.setProfile = setProfile;
    this.isImperator = isImperator;
    this.notify = notify;
    this.showModal = showModal || ((html: string) => this.window?.showModal?.(html));
    this.closeModal = closeModal || (() => this.window?.closeModal?.());
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.privateDetails = null;
    this.inFlight = new Set();
    this.ensureInFlight = new Map();
    this.boundModal = null;
    this.previewUrl = null;
    this.disposed = false;
    this.profileLoadSequence = 0;
    this.publicProfileSequence = 0;
    this.handleModalAction = (event: any) => {
      const button = event.target?.closest?.('[data-rim-profile-action]');
      if (!button) return;
      const action = button.dataset?.rimProfileAction;
      if (action === 'close') { this.closeModal?.(); }
      else if (action === 'message') { this.closeModal?.(); this.window?.startChatWith?.(button.dataset?.userId || ''); }
      else if (action === 'secret-chat') { this.closeModal?.(); this.window?.startSecretChatWith?.(button.dataset?.userId || ''); }
      else if (action === 'add-to-group') { this.closeModal?.(); this.window?.rimOpenAddUserToGroup?.(button.dataset?.userId || '', button.dataset?.username || ''); }
      else if (action === 'copy-username') {
        const username = String(button.dataset?.username || '').trim();
        if (!username) return;
        const value = '@' + username;
        const clipboard = this.window?.navigator?.clipboard;
        if (typeof clipboard?.writeText === 'function') {
          void clipboard.writeText(value).then(
            () => this.notify('Username скопирован.'),
            () => this.notify('Не удалось скопировать username.')
          );
        } else {
          this.notify(value);
        }
      }
      else if (action === 'copy-profile-id') {
        const profileId = String(button.dataset?.profileId || '').trim();
        if (!profileId) return;
        const clipboard = this.window?.navigator?.clipboard;
        if (typeof clipboard?.writeText === 'function') {
          void clipboard.writeText(profileId).then(
            () => this.notify('ID профиля скопирован.'),
            () => this.notify('Не удалось скопировать ID профиля.')
          );
        } else {
          this.notify(profileId);
        }
      }
      else if (action === 'save') {
        void this.saveFromDom().then(result => {
          if (!result?.ok) this.notify(result?.error?.message || 'Не удалось сохранить профиль.');
        });
      } else if (action === 'member-card') this.window?.openMemberCard?.();
      else if (action === 'sign-out') this.window?.signOut?.();
    };
  }

  async exclusive(key: string, operation: () => Promise<any>): Promise<any> {
    if (this.inFlight.has(key)) return Err(new Error('Операция уже выполняется.'));
    this.inFlight.add(key);
    try { return await operation(); }
    catch (error) { return Err(error); }
    finally { this.inFlight.delete(key); }
  }

  async ensureProfile(): Promise<any> {
    if (this.disposed) return Err(new Error('Профильный контроллер остановлен.'));
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    const userId = String(user.id);
    const pending = this.ensureInFlight.get(userId);
    if (pending) return pending;

    const operation = this.ensureProfileForUser(user, userId);
    this.ensureInFlight.set(userId, operation);
    try {
      return await operation;
    } finally {
      if (this.ensureInFlight.get(userId) === operation) this.ensureInFlight.delete(userId);
    }
  }

  private async ensureProfileForUser(
    user: { id?: string | number | null },
    userId: string
  ): Promise<any> {
    const result = await this.loadProfile();
    if (!result.ok) return result;
    if (this.disposed || String(this.getUser?.()?.id || '') !== userId) return Err(new Error('Сеанс изменился во время загрузки профиля.'));
    if (result.value && (result.value.id || result.value.username)) return result;
    const username = `user_${String(user.id).slice(0, 8)}`;
    const { data, error } = await this.client
      .from('profiles')
      .insert({ id: user.id, username, display_name: username })
      .select()
      .single();
    if (error) return Err(error);
    if (this.disposed || String(this.getUser?.()?.id || '') !== userId) return Err(new Error('Сеанс изменился во время создания профиля.'));
    if (data?.id != null && String(data.id) !== userId) return Err(new Error('Созданный профиль принадлежит другому пользователю.'));
    try { this.setProfile?.(data); } catch { /* ignore */ }
    return Ok(data);
  }

  isCurrentProfileRequest(userId: string, sequence: number): boolean {
    return !this.disposed
      && this.profileLoadSequence === sequence
      && String(this.getUser?.()?.id || '') === userId;
  }

  async loadProfile() {
    if (this.disposed) return Err(new Error('Профильный контроллер остановлен.'));
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    const userId = String(user.id);
    const sequence = ++this.profileLoadSequence;
    const isCurrent = () => this.isCurrentProfileRequest(userId, sequence);
    const { data, error } = await this.client
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (!isCurrent()) return Err(new Error('Сеанс изменился во время загрузки профиля.'));
    if (error) return Err(error);
    if (data?.id != null && String(data.id) !== userId) return Err(new Error('Получен профиль другого пользователя.'));
    const privateResult = await this.client.from('profile_private_details').select('birth_date,birth_date_visibility').eq('user_id', userId).maybeSingle();
    if (!isCurrent()) return Err(new Error('Сеанс изменился во время загрузки приватных данных.'));
    if (privateResult.error) { this.logger?.warn?.('profile.private_details.load_failed', { message: privateResult.error.message }); this.privateDetails = null; }
    else this.privateDetails = privateResult.data || null;
    if (!data) return Ok(null);
    const profile = { ...(this.getProfile?.() || {}), ...(data || {}) };
    if (profile.avatar_path) {
      try {
        const { data: signed } = await this.client.storage.from('avatars').createSignedUrl(profile.avatar_path, 3600);
        if (!isCurrent()) return Err(new Error('Сеанс изменился во время загрузки аватара.'));
        if (signed?.signedUrl) {
          profile.avatar_url = signed.signedUrl;
          profile.avatar_display_url = signed.signedUrl;
        }
      } catch { /* ignore */ }
    }
    if (!isCurrent()) return Err(new Error('Сеанс изменился до применения профиля.'));
    try { this.setProfile?.(profile); } catch { /* ignore */ }
    return Ok(profile);
  }

  async open() {
    if (this.disposed) return Err(new Error('Профильный контроллер остановлен.'));
    const userId = String(this.getUser?.()?.id || '');
    const result = await this.loadProfile();
    if (this.disposed || String(this.getUser?.()?.id || '') !== userId) return Err(new Error('Сеанс изменился при открытии профиля.'));
    if (!result.ok) {
      this.notify(result.error?.message || 'Не удалось загрузить профиль');
      return result;
    }
    const p = result.value || {};
    const avatar = p.avatar_display_url || p.avatar_url || '';
    const roleLine = this.isImperator?.()
      ? '⚜ Император'
      : `Регистрационный № ${p.member_number ?? '—'}`;
    const name = p.display_name || p.username || 'Пользователь';
    const html = `
      <div class="rim-profile-editor">
        <header class="rim-profile-hero">
          <button class="rim-profile-avatar" id="rimProfileAvatarTap" type="button" aria-label="Изменить фотографию профиля">
            ${avatar ? `<img src="${escapeHtml(avatar)}" alt="">` : `<span>${escapeHtml(initials(name))}</span>`}
            <span class="rim-profile-avatar-edit" aria-hidden="true">＋</span>
          </button>
          <div class="rim-profile-identity">
            <span class="rim-profile-eyebrow">ВАШ ПРОФИЛЬ RIM</span>
            <h2>${escapeHtml(name)}</h2>
            <div class="rim-profile-username">@${escapeHtml(p.username || '')}</div>
            <div class="rim-profile-badges">
              <span class="rim-profile-badge">${escapeHtml(roleLine)}</span>
              ${p.member_number != null ? `<span class="rim-profile-badge">№ ${escapeHtml(p.member_number)}</span>` : ''}
            </div>
          </div>
        </header>
        <div class="rim-profile-toolbar">
          <button class="rim-profile-tool" type="button" data-rim-profile-action="member-card"><span aria-hidden="true">🪪</span><b>Удостоверение</b></button>
          <button class="rim-profile-tool" type="button" data-rim-profile-action="sign-out"><span aria-hidden="true">↪</span><b>Выйти</b></button>
        </div>
        <section class="rim-profile-section">
          <div class="rim-profile-section-heading"><span class="rim-profile-section-icon" aria-hidden="true">✦</span><div><h3>Личные данные</h3><p>Как вас видят другие пользователи</p></div></div>
          <label class="rim-profile-field-label" for="editDisplayName">Отображаемое имя</label>
          <input class="field rim-profile-field" id="editDisplayName" maxlength="40" autocomplete="name" value="${escapeHtml(p.display_name || '')}">
          <label class="rim-profile-field-label" for="editUsername">Имя пользователя</label>
          <div class="rim-profile-username-field"><span>@</span><input class="field rim-profile-field" id="editUsername" maxlength="24" autocapitalize="none" spellcheck="false" value="${escapeHtml(p.username || '')}"></div>
          <label class="rim-profile-field-label" for="editBio">О себе</label>
          <textarea class="field rim-profile-field" id="editBio" rows="4" maxlength="500" placeholder="Расскажите немного о себе…">${escapeHtml(p.bio || '')}</textarea>
          <div class="rim-profile-field-hint">До 500 символов. Не добавляйте сюда личные данные, которыми не хотите делиться.</div>
        </section>
        <section class="rim-profile-section">
          <div class="rim-profile-section-heading"><span class="rim-profile-section-icon" aria-hidden="true">◉</span><div><h3>Дата рождения</h3><p>Управляйте видимостью отдельно от профиля</p></div></div>
          <label class="rim-profile-field-label" for="editBirthDate">Дата рождения</label>
          <input class="field rim-profile-field" id="editBirthDate" type="date" min="1900-01-01" max="${new Date().toISOString().slice(0, 10)}" value="${escapeHtml(this.privateDetails?.birth_date || '')}">
          <label class="rim-profile-field-label" for="editBirthDateVisibility">Кому показывать дату рождения</label>
          <select class="field rim-profile-field" id="editBirthDateVisibility">
            <option value="private" ${this.privateDetails?.birth_date_visibility === 'private' || !this.privateDetails?.birth_date_visibility ? 'selected' : ''}>Только мне</option>
            <option value="contacts" ${this.privateDetails?.birth_date_visibility === 'contacts' ? 'selected' : ''}>Моим собеседникам</option>
            <option value="public" ${this.privateDetails?.birth_date_visibility === 'public' ? 'selected' : ''}>Всем пользователям RIM</option>
          </select>
          <div class="rim-profile-field-hint">По умолчанию дата рождения скрыта и хранится в отдельной таблице.</div>
        </section>
        <section class="rim-profile-section">
          <div class="rim-profile-section-heading"><span class="rim-profile-section-icon" aria-hidden="true">◈</span><div><h3>Оформление имени</h3><p>Акцентный цвет вашего имени в RIM</p></div></div>
          <label class="rim-profile-color-control" for="editNameColor"><span><b>Цвет имени</b><small>Отображается в поддерживаемых списках и сообщениях</small></span><input id="editNameColor" type="color" value="${escapeHtml(p.name_color || '#c9a45d')}"></label>
        </section>
        <input class="rim-profile-file-input" type="file" id="avatarFile" accept="image/jpeg,image/png,image/webp,image/gif" aria-label="Выбрать фотографию профиля">
        <footer class="rim-profile-footer">
          <button class="action-btn" type="button" data-rim-profile-action="close">Отмена</button>
          <button class="primary-btn" type="button" data-rim-profile-action="save">Сохранить изменения</button>
        </footer>
      </div>
    `;
    this.showModal(html);
    const modal = this.document?.getElementById('modalRoot')?.querySelector<HTMLElement>('.modal')
      || this.document?.querySelector<HTMLElement>('#modalRoot .modal');
    if (modal !== this.boundModal) {
      this.boundModal?.removeEventListener?.('click', this.handleModalAction);
      this.boundModal = modal || null;
      this.boundModal?.addEventListener?.('click', this.handleModalAction);
    }
    queueMicrotask(() => {
      const doc = this.document;
      if (!doc) return;
      const tap = doc.getElementById('rimProfileAvatarTap') as HTMLButtonElement | null;
      const input = doc.getElementById('avatarFile') as HTMLInputElement | null;
      tap?.addEventListener?.('click', () => input?.click());
      input?.addEventListener?.('change', () => {
        const selected = input.files?.[0];
        if (!selected || !tap) return;
        try {
          if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
          this.previewUrl = URL.createObjectURL(selected);
          const image = doc.createElement('img');
          image.src = this.previewUrl;
          image.alt = 'Предпросмотр аватара';
          image.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:inherit';
          tap.replaceChildren(image);
        } catch (error) {
          this.notify(error instanceof Error ? error.message : String(error || 'Не удалось показать предпросмотр аватара.'));
        }
      });
    });
    return result;
  }


  async openPublicProfile(profileId: unknown): Promise<any> {
    const id = String((profileId as any)?.id || profileId || '').trim();
    if (!id) return Err(new Error('Не указан пользователь.'));
    if (this.disposed) return Err(new Error('Профильный контроллер остановлен.'));
    const sequence = ++this.publicProfileSequence;
    const isCurrent = () => !this.disposed && this.publicProfileSequence === sequence;
    try {
      const { data, error } = await this.client.from('profiles')
        .select('id,username,display_name,avatar_url,avatar_path,bio,member_number,created_at,name_color')
        .eq('id', id)
        .maybeSingle();
      if (!isCurrent()) return Err(new Error('Запрос публичного профиля устарел.'));
      if (error) return Err(error);
      if (!data) return Err(new Error('Пользователь не найден.'));
      let avatar = data.avatar_url || '';
      if (data.avatar_path) {
        try {
          const { data: signed } = await this.client.storage.from('avatars').createSignedUrl(data.avatar_path, 3600);
          if (!isCurrent()) return Err(new Error('Запрос публичного профиля устарел.'));
          if (signed?.signedUrl) avatar = signed.signedUrl;
        } catch { /* public profile remains readable without avatar */ }
      }
      if (!isCurrent()) return Err(new Error('Запрос публичного профиля устарел.'));
      const name = data.display_name || data.username || 'Пользователь RIM';
      const created = data.created_at ? new Date(data.created_at).toLocaleDateString('ru-RU', { year:'numeric', month:'long' }) : '';
      const avatarMarkup = avatar
        ? `<img src="${escapeHtml(avatar)}" alt="">`
        : `<span>${escapeHtml(initials(name))}</span>`;
      this.showModal(`
        <article class="rim-public-profile rim-tg-profile">
          <div class="rim-public-profile-topbar">
            <button type="button" class="rim-public-profile-back" data-rim-profile-action="close" aria-label="Назад">‹</button>
            <span>Профиль</span>
            <span class="rim-public-profile-topbar-spacer" aria-hidden="true"></span>
          </div>
          <header class="rim-tg-profile-hero">
            <div class="rim-tg-profile-cover-art" aria-hidden="true"><span>✦</span><span>❄</span><span>✧</span></div>
            <div class="rim-tg-profile-identity">
              <div class="rim-public-profile-avatar">${avatarMarkup}</div>
              <div class="rim-tg-profile-copy">
                <h2>${escapeHtml(name)}</h2>
                <p>@${escapeHtml(data.username || 'username не указан')}</p>
                ${data.member_number != null ? `<span class="rim-profile-badge">Участник № ${escapeHtml(data.member_number)}</span>` : ''}
              </div>
            </div>
            <button class="rim-tg-profile-message" type="button" data-rim-profile-action="message" data-user-id="${escapeHtml(data.id)}" aria-label="Написать пользователю"><span aria-hidden="true">✉</span></button>
          </header>
          <section class="rim-tg-profile-details" aria-label="Информация о пользователе">
            <div class="rim-tg-profile-section-title">Информация</div>
            <div class="rim-tg-profile-row">
              <span class="rim-tg-profile-row-icon" aria-hidden="true">@</span>
              <div class="rim-tg-profile-row-copy"><b>@${escapeHtml(data.username || '—')}</b><small>Имя пользователя</small></div>
              <button class="rim-tg-profile-copy" type="button" data-rim-profile-action="copy-username" data-username="${escapeHtml(data.username || '')}" aria-label="Скопировать username" ${data.username ? '' : 'disabled'}>▢</button>
            </div>
            <div class="rim-tg-profile-row">
              <span class="rim-tg-profile-row-icon" aria-hidden="true">✦</span>
              <div class="rim-tg-profile-row-copy"><b>${escapeHtml(created || '—')}</b><small>В RIM с</small></div>
            </div>
            <div class="rim-tg-profile-row rim-tg-profile-id-row">
              <span class="rim-tg-profile-row-icon" aria-hidden="true">⌘</span>
              <div class="rim-tg-profile-row-copy"><b title="${escapeHtml(data.id)}">${escapeHtml(String(data.id).slice(0, 8))}…</b><small>ID профиля</small></div>
              <button class="rim-tg-profile-copy" type="button" data-rim-profile-action="copy-profile-id" data-profile-id="${escapeHtml(data.id)}" aria-label="Скопировать ID профиля">▢</button>
            </div>
            ${data.member_number != null ? `<div class="rim-tg-profile-row"><span class="rim-tg-profile-row-icon" aria-hidden="true">№</span><div class="rim-tg-profile-row-copy"><b>${escapeHtml(data.member_number)}</b><small>Регистрационный номер</small></div></div>` : ''}
            <div class="rim-tg-profile-about">
              <b>О себе</b>
              <p>${escapeHtml(data.bio || 'Пользователь пока ничего не рассказал о себе.')}</p>
            </div>
          </section>
          <section class="rim-tg-profile-actions" aria-label="Действия с пользователем">
            <button class="rim-profile-tool" type="button" data-rim-profile-action="secret-chat" data-user-id="${escapeHtml(data.id)}"><span aria-hidden="true">🔒</span><b>Секретный чат</b></button>
            <button class="rim-profile-tool" type="button" data-rim-profile-action="add-to-group" data-user-id="${escapeHtml(data.id)}" data-username="${escapeHtml(data.username || '')}"><span aria-hidden="true">＋</span><b>Добавить в группу</b></button>
          </section>
        </article>`);
      const modal = this.document?.getElementById('modalRoot')?.querySelector<HTMLElement>('.modal')
        || this.document?.querySelector<HTMLElement>('#modalRoot .modal');
      if (modal !== this.boundModal) {
        this.boundModal?.removeEventListener?.('click', this.handleModalAction);
        this.boundModal = modal || null;
        this.boundModal?.addEventListener?.('click', this.handleModalAction);
      }
      return Ok(data);
    } catch (error) {
      if (!isCurrent()) return Err(new Error('Запрос публичного профиля устарел.'));
      this.notify(error instanceof Error ? error.message : String(error || 'Не удалось открыть профиль пользователя.'));
      return Err(error);
    }
  }

  dispose() {
    this.disposed = true;
    this.profileLoadSequence += 1;
    this.publicProfileSequence += 1;
    this.ensureInFlight.clear();
    this.boundModal?.removeEventListener?.('click', this.handleModalAction);
    this.boundModal = null;
    if (this.previewUrl) {
      try { URL.revokeObjectURL(this.previewUrl); } catch { /* ignore */ }
      this.previewUrl = null;
    }
  }

  async saveFromDom() {
    if (this.disposed) return Err(new Error('Профильный контроллер остановлен.'));
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    const userId = String(user.id);
    const isCurrentUser = () => !this.disposed && String(this.getUser?.()?.id || '') === userId;

    if (!this.document) return Err(new Error('Редактор профиля недоступен.'));
    const fieldValue = (id: string): string => {
      const field = this.document?.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
      return String(field?.value || '');
    };
    const displayName = fieldValue('editDisplayName').trim();
    const username = fieldValue('editUsername').trim().toLowerCase();
    const bio = fieldValue('editBio').trim();
    const birthDate = fieldValue('editBirthDate').trim();
    const birthDateVisibility = fieldValue('editBirthDateVisibility') || 'private';
    if (birthDateVisibility !== 'private' && birthDateVisibility !== 'contacts' && birthDateVisibility !== 'public') {
      return Err(new Error('Выберите допустимый режим видимости даты рождения.'));
    }
    const nameColor = fieldValue('editNameColor') || null;
    if (nameColor && !/^#[0-9a-f]{6}$/i.test(nameColor)) return Err(new Error('Выберите корректный цвет имени.'));
    const file = (this.document.getElementById('avatarFile') as HTMLInputElement | null)?.files?.[0] || null;

    if (!displayName || displayName.length > 40) return Err(new Error('Имя должно содержать от 1 до 40 символов.'));
    if (bio.length > 500) return Err(new Error('Описание «О себе» не должно превышать 500 символов.'));
    if (birthDate) {
      const parsed = new Date(birthDate + 'T00:00:00.000Z');
      if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(birthDate) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== birthDate || birthDate < '1900-01-01' || birthDate > new Date().toISOString().slice(0, 10)) return Err(new Error('Укажите корректную дату рождения не позднее сегодняшнего дня.'));
    }
    if (!/^[a-z0-9_]{3,24}$/i.test(username)) {
      return Err(new Error('Username должен содержать 3–24 символа: латиница, цифры, _.'));
    }

    return this.exclusive('profile-save', async () => {
      if (!isCurrentUser()) return Err(new Error('Сеанс изменился до сохранения профиля.'));
      const patch: Record<string, any> = {
        display_name: displayName,
        username,
        bio
      };
      if (nameColor) patch.name_color = nameColor;

      if (file) {
        const processedAvatar = await prepareAvatarImage(file, { documentRef: this.document || undefined });
        if (!processedAvatar) return Err(new Error('Не удалось подготовить изображение аватара.'));
        const avatarName = 'name' in processedAvatar ? processedAvatar.name : '';
        const ext = processedAvatar.type === 'image/webp' ? 'webp' : (avatarName?.split('.').pop() || 'jpg').toLowerCase();
        if (!isCurrentUser()) return Err(new Error('Сеанс изменился до загрузки аватара.'));
        const path = `${userId}/${crypto.randomUUID()}.${ext}`;
        const { error: up } = await this.client.storage.from('avatars').upload(path, processedAvatar, {
          contentType: processedAvatar.type || 'image/jpeg',
          upsert: false
        });
        if (up) return Err(up);
        patch.avatar_path = path;
      }

      if (!isCurrentUser()) return Err(new Error('Сеанс изменился до записи профиля.'));
      const { data, error } = await this.client
        .from('profiles')
        .update(patch)
        .eq('id', userId)
        .select()
        .single();
      if (!isCurrentUser()) return Err(new Error('Сеанс изменился во время сохранения профиля.'));
      if (error) return Err(error);

      const { error: privateError } = await this.client.from('profile_private_details').upsert({ user_id: userId, birth_date: birthDate || null, birth_date_visibility: birthDateVisibility, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
      if (!isCurrentUser()) return Err(new Error('Сеанс изменился во время сохранения приватных данных.'));
      if (privateError) { this.logger?.warn?.('profile.private_details.save_failed', { message: privateError.message }); return Err(new Error('Основные данные сохранены, но дата рождения не сохранена: ' + privateError.message)); }
      this.privateDetails = { birth_date: birthDate || null, birth_date_visibility: birthDateVisibility };

      const next = { ...(this.getProfile?.() || {}), ...data };
      if (next.avatar_path) {
        try {
          const { data: signed } = await this.client.storage.from('avatars').createSignedUrl(next.avatar_path, 3600);
          if (signed?.signedUrl) {
            next.avatar_url = signed.signedUrl;
            next.avatar_display_url = signed.signedUrl;
          }
        } catch { /* ignore */ }
      }
      if (!isCurrentUser()) return Err(new Error('Сеанс изменился до применения сохранённого профиля.'));
      try { this.setProfile?.(next); } catch { /* ignore */ }
      if (this.previewUrl) {
        try { URL.revokeObjectURL(this.previewUrl); } catch { /* ignore */ }
        this.previewUrl = null;
      }
      this.closeModal?.();
      this.notify('Профиль сохранён.');
      return Ok(next);
    });
  }
}
