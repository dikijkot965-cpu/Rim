import { Err, Ok } from '../core/result.js';
import { prepareAvatarImage } from './avatar-image-processor.js';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);
}

function initials(name) {
  const text = String(name || '?').trim();
  return (text.slice(0, 1) || '?').toUpperCase();
}

/**
 * Own profile open/save boundary.
 * Preserves imperial profile modal contract (fields + actions).
 */
export class ProfileController {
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
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getProfile = getProfile;
    this.setProfile = setProfile;
    this.isImperator = isImperator;
    this.notify = notify;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.closeModal = closeModal || (() => this.window?.closeModal?.());
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.privateDetails = null;
    this.inFlight = new Set();
    this.boundModal = null;
    this.previewUrl = null;
    this.disposed = false;
    this.profileGestureRoot = null;
    this.profileLongPressTimer = null;
    this.profileLongPressTriggered = false;
    this.handleModalAction = event => {
      const button = event.target?.closest?.('[data-rim-profile-action]');
      if (!button) return;
      const action = button.dataset?.rimProfileAction;
      if (action === 'close') { this.unbindPublicProfileGestures(); this.closeModal?.(); }
      else if (action === 'message') { this.unbindPublicProfileGestures(); this.closeModal?.(); this.window?.startChatWith?.(button.dataset?.userId || ''); }
      else if (action === 'secret-chat') { this.unbindPublicProfileGestures(); this.closeModal?.(); this.window?.startSecretChatWith?.(button.dataset?.userId || ''); }
      else if (action === 'add-to-group') { this.unbindPublicProfileGestures(); this.closeModal?.(); this.window?.rimOpenAddUserToGroup?.(button.dataset?.userId || '', button.dataset?.username || ''); }
      else if (action === 'save') {
        void this.saveFromDom().then(result => {
          if (!result?.ok) this.notify(result?.error?.message || 'Не удалось сохранить профиль.');
        });
      } else if (action === 'member-card') this.window?.openMemberCard?.();
      else if (action === 'sign-out') this.window?.signOut?.();
    };
  }

  clearProfileLongPress() {
    if (this.profileLongPressTimer != null) clearTimeout(this.profileLongPressTimer);
    this.profileLongPressTimer = null;
  }

  bindPublicProfileGestures(root, profileId = null) {
    this.unbindPublicProfileGestures();
    if (!root?.addEventListener) return;
    this.publicProfileUserId = String(profileId || '');
    this.profileGestureRoot = root;
    this.profilePointerDownHandler = event => {
      if (event.button != null && event.button !== 0) return;
      if (event.target?.closest?.('button,a,input,textarea,select')) return;
      const conversation = this.window?.activeConversation
        || this.window?.__RIM_LEGACY_CONTEXT?.getActiveConversation?.()
        || null;
      if (conversation?.type !== 'direct' || !this.publicProfileUserId) return;
      const peer = conversation.other_profile || conversation.peer_profile || conversation.other_user || null;
      const peerId = peer?.id || conversation.peer_user_id || conversation.other_user_id;
      if (!peerId || String(peerId) !== this.publicProfileUserId) return;
      this.profileLongPressTriggered = false;
      this.clearProfileLongPress();
      this.profileLongPressTimer = setTimeout(() => {
        this.profileLongPressTimer = null;
        this.profileLongPressTriggered = true;
        this.unbindPublicProfileGestures();
        this.closeModal?.();
        this.window?.rimSearchInConversation?.();
      }, 520);
    };
    this.profilePointerEndHandler = () => this.clearProfileLongPress();
    this.profilePointerCancelHandler = () => {
      this.clearProfileLongPress();
      this.profileLongPressTriggered = false;
    };
    this.profileClickHandler = event => {
      if (!this.profileLongPressTriggered) return;
      this.profileLongPressTriggered = false;
      event.preventDefault?.();
      event.stopPropagation?.();
    };
    this.profileContextMenuHandler = event => {
      if (this.profileLongPressTriggered) event.preventDefault?.();
    };
    root.addEventListener('pointerdown', this.profilePointerDownHandler);
    root.addEventListener('pointerup', this.profilePointerEndHandler);
    root.addEventListener('pointerleave', this.profilePointerEndHandler);
    root.addEventListener('pointercancel', this.profilePointerCancelHandler);
    root.addEventListener('click', this.profileClickHandler);
    root.addEventListener('contextmenu', this.profileContextMenuHandler);
  }

  unbindPublicProfileGestures() {
    this.clearProfileLongPress();
    const root = this.profileGestureRoot;
    if (!root) return;
    root.removeEventListener?.('pointerdown', this.profilePointerDownHandler);
    root.removeEventListener?.('pointerup', this.profilePointerEndHandler);
    root.removeEventListener?.('pointerleave', this.profilePointerEndHandler);
    root.removeEventListener?.('pointercancel', this.profilePointerCancelHandler);
    root.removeEventListener?.('click', this.profileClickHandler);
    root.removeEventListener?.('contextmenu', this.profileContextMenuHandler);
    this.profileGestureRoot = null;
    this.publicProfileUserId = '';
    this.profileLongPressTriggered = false;
  }

  async exclusive(key, operation) {
    if (this.inFlight.has(key)) return Err(new Error('Операция уже выполняется.'));
    this.inFlight.add(key);
    try { return await operation(); }
    catch (error) { return Err(error); }
    finally { this.inFlight.delete(key); }
  }

  async ensureProfile() {
    if (this.disposed) return Err(new Error('Профильный контроллер остановлен.'));
    const result = await this.loadProfile();
    if (!result.ok) return result;
    if (result.value && (result.value.id || result.value.username)) return result;
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    const username = `user_${String(user.id).slice(0, 8)}`;
    const { data, error } = await this.client
      .from('profiles')
      .insert({ id: user.id, username, display_name: username })
      .select()
      .single();
    if (error) return Err(error);
    try { this.setProfile?.(data); } catch { /* ignore */ }
    return Ok(data);
  }

  async loadProfile() {
    if (this.disposed) return Err(new Error('Профильный контроллер остановлен.'));
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    const { data, error } = await this.client
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();
    if (error) return Err(error);
    const privateResult = await this.client.from('profile_private_details').select('birth_date,birth_date_visibility').eq('user_id', user.id).maybeSingle();
    if (privateResult.error) { this.logger?.warn?.('profile.private_details.load_failed', { message: privateResult.error.message }); this.privateDetails = null; }
    else this.privateDetails = privateResult.data || null;
    if (!data) return Ok(null);
    const profile = { ...(this.getProfile?.() || {}), ...(data || {}) };
    if (profile.avatar_path) {
      try {
        const { data: signed } = await this.client.storage.from('avatars').createSignedUrl(profile.avatar_path, 3600);
        if (signed?.signedUrl) {
          profile.avatar_url = signed.signedUrl;
          profile.avatar_display_url = signed.signedUrl;
        }
      } catch { /* ignore */ }
    }
    try { this.setProfile?.(profile); } catch { /* ignore */ }
    return Ok(profile);
  }

  async open() {
    if (this.disposed) return Err(new Error('Профильный контроллер остановлен.'));
    const result = await this.loadProfile();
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
    const modal = this.document?.getElementById?.('modalRoot')?.querySelector?.('.modal')
      || this.document?.querySelector?.('#modalRoot .modal');
    if (modal !== this.boundModal) {
      this.boundModal?.removeEventListener?.('click', this.handleModalAction);
      this.boundModal = modal || null;
      this.boundModal?.addEventListener?.('click', this.handleModalAction);
    }
    queueMicrotask(() => {
      const tap = this.document.getElementById('rimProfileAvatarTap');
      const input = this.document.getElementById('avatarFile');
      tap?.addEventListener?.('click', () => input?.click());
      input?.addEventListener?.('change', () => {
        const selected = input.files?.[0];
        if (!selected || !tap) return;
        try {
          if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
          this.previewUrl = URL.createObjectURL(selected);
          const image = this.document.createElement('img');
          image.src = this.previewUrl;
          image.alt = 'Предпросмотр аватара';
          image.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:inherit';
          tap.replaceChildren(image);
        } catch (error) {
          this.notify(error?.message || 'Не удалось показать предпросмотр аватара.');
        }
      });
    });
    return result;
  }


  async openPublicProfile(profileId) {
    const id = String(profileId?.id || profileId || '').trim();
    if (!id) return Err(new Error('Не указан пользователь.'));
    if (this.disposed) return Err(new Error('Профильный контроллер остановлен.'));
    try {
      const { data, error } = await this.client.from('profiles')
        .select('id,username,display_name,avatar_url,avatar_path,bio,member_number,created_at,name_color')
        .eq('id', id)
        .maybeSingle();
      if (error) return Err(error);
      if (!data) return Err(new Error('Пользователь не найден.'));
      let avatar = data.avatar_url || '';
      if (data.avatar_path) {
        try {
          const { data: signed } = await this.client.storage.from('avatars').createSignedUrl(data.avatar_path, 3600);
          if (signed?.signedUrl) avatar = signed.signedUrl;
        } catch { /* public profile remains readable without avatar */ }
      }
      const name = data.display_name || data.username || 'Пользователь RIM';
      const created = data.created_at ? new Date(data.created_at).toLocaleDateString('ru-RU', { year:'numeric', month:'long' }) : '';
      const avatarMarkup = avatar
        ? `<img src="${escapeHtml(avatar)}" alt="">`
        : `<span>${escapeHtml(initials(name))}</span>`;
      this.showModal(`
        <article class="rim-public-profile">
          <header class="rim-public-profile-hero">
            <div class="rim-public-profile-avatar">${avatarMarkup}</div>
            <div class="rim-public-profile-identity">
              <span class="rim-profile-eyebrow">ПРОФИЛЬ RIM</span>
              <h2>${escapeHtml(name)}</h2>
              <p>@${escapeHtml(data.username || 'username не указан')}</p>
              ${data.member_number != null ? `<span class="rim-profile-badge">Участник № ${escapeHtml(data.member_number)}</span>` : ''}
            </div>
          </header>
          <section class="rim-profile-section">
            <div class="rim-profile-section-heading"><span class="rim-profile-section-icon" aria-hidden="true">✦</span><div><h3>О пользователе</h3><p>Публичная информация</p></div></div>
            <p class="rim-public-profile-bio">${escapeHtml(data.bio || 'Пользователь пока ничего не рассказал о себе.')}</p>
          </section>
          <section class="rim-profile-section rim-public-profile-meta">
            <div><span>Имя пользователя</span><b>@${escapeHtml(data.username || '—')}</b></div>
            <div><span>Регистрация в RIM</span><b>${escapeHtml(created || '—')}</b></div>
            ${data.member_number != null ? `<div><span>Регистрационный номер</span><b>${escapeHtml(data.member_number)}</b></div>` : ''}
          </section>
          <div class="rim-profile-toolbar rim-public-profile-actions">
            <button class="rim-profile-tool" type="button" data-rim-profile-action="message" data-user-id="${escapeHtml(data.id)}"><span aria-hidden="true">✉</span><b>Написать</b></button>
            <button class="rim-profile-tool" type="button" data-rim-profile-action="secret-chat" data-user-id="${escapeHtml(data.id)}"><span aria-hidden="true">🔒</span><b>Секретный чат</b></button>
            <button class="rim-profile-tool" type="button" data-rim-profile-action="add-to-group" data-user-id="${escapeHtml(data.id)}" data-username="${escapeHtml(data.username || '')}"><span aria-hidden="true">＋</span><b>Добавить в группу</b></button>
          </div>
          <footer class="rim-profile-footer"><button class="primary-btn" type="button" data-rim-profile-action="close">Закрыть профиль</button></footer>
        </article>`);
      const modal = this.document?.getElementById?.('modalRoot')?.querySelector?.('.modal')
        || this.document?.querySelector?.('#modalRoot .modal');
      this.bindPublicProfileGestures(modal?.querySelector?.('.rim-public-profile'), id);
      if (modal !== this.boundModal) {
        this.boundModal?.removeEventListener?.('click', this.handleModalAction);
        this.boundModal = modal || null;
        this.boundModal?.addEventListener?.('click', this.handleModalAction);
      }
      return Ok(data);
    } catch (error) {
      this.notify(error?.message || 'Не удалось открыть профиль пользователя.');
      return Err(error);
    }
  }

  dispose() {
    this.disposed = true;
    this.unbindPublicProfileGestures();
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

    const displayName = String(this.document.getElementById('editDisplayName')?.value || '').trim();
    const username = String(this.document.getElementById('editUsername')?.value || '').trim().toLowerCase();
    const bio = String(this.document.getElementById('editBio')?.value || '').trim();
    const birthDate = String(this.document.getElementById('editBirthDate')?.value || '').trim();
    const birthDateVisibility = String(this.document.getElementById('editBirthDateVisibility')?.value || 'private');
    if (!['private', 'contacts', 'public'].includes(birthDateVisibility)) return Err(new Error('Выберите допустимый режим видимости даты рождения.'));
    const nameColor = this.document.getElementById('editNameColor')?.value || null;
    if (nameColor && !/^#[0-9a-f]{6}$/i.test(nameColor)) return Err(new Error('Выберите корректный цвет имени.'));
    const file = this.document.getElementById('avatarFile')?.files?.[0] || null;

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
      const patch = {
        display_name: displayName,
        username,
        bio
      };
      if (nameColor) patch.name_color = nameColor;

      if (file) {
        const processedAvatar = await prepareAvatarImage(file, { documentRef: this.document });
        const ext = processedAvatar.type === 'image/webp' ? 'webp' : (processedAvatar.name?.split('.').pop() || 'jpg').toLowerCase();
        const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
        const { error: up } = await this.client.storage.from('avatars').upload(path, processedAvatar, {
          contentType: processedAvatar.type || 'image/jpeg',
          upsert: false
        });
        if (up) return Err(up);
        patch.avatar_path = path;
      }

      const { data, error } = await this.client
        .from('profiles')
        .update(patch)
        .eq('id', user.id)
        .select()
        .single();
      if (error) return Err(error);

      const { error: privateError } = await this.client.from('profile_private_details').upsert({ user_id: user.id, birth_date: birthDate || null, birth_date_visibility: birthDateVisibility, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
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
