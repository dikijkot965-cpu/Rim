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
    this.handleModalAction = event => {
      const button = event.target?.closest?.('[data-rim-profile-action]');
      if (!button) return;
      const action = button.dataset?.rimProfileAction;
      if (action === 'close') this.closeModal?.();
      else if (action === 'save') {
        void this.saveFromDom().then(result => {
          if (!result?.ok) this.notify(result?.error?.message || 'Не удалось сохранить профиль.');
        });
      } else if (action === 'member-card') this.window?.openMemberCard?.();
      else if (action === 'sign-out') this.window?.signOut?.();
    };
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
      <h2 class="modal-title">Мой профиль</h2>
      <div class="profile-block">
        <div class="avatar profile-avatar" id="rimProfileAvatarTap" style="position:relative;cursor:pointer" title="Нажмите, чтобы выбрать аватар">
          ${avatar ? `<img src="${escapeHtml(avatar)}" alt="">` : escapeHtml(initials(name))}
          <span style="position:absolute;right:-1px;bottom:-1px;background:var(--gold);color:#21180d;border-radius:50%;width:20px;height:20px;display:grid;place-items:center;font-size:12px">＋</span>
        </div>
        <div>
          <strong>${escapeHtml(name)}</strong>
          <div class="muted">@${escapeHtml(p.username || '')}</div>
          <div class="feature-small">${escapeHtml(roleLine)}</div>
        </div>
      </div>
      <label class="field-label">Отображаемое имя</label>
      <input class="field" id="editDisplayName" value="${escapeHtml(p.display_name || '')}">
      <label class="field-label">Username</label>
      <input class="field" id="editUsername" value="${escapeHtml(p.username || '')}">
      <label class="field-label">О себе</label>
      <textarea class="field" id="editBio" rows="3">${escapeHtml(p.bio || '')}</textarea>
      <label class="field-label">Дата рождения</label>
      <input class="field" id="editBirthDate" type="date" min="1900-01-01" max="${new Date().toISOString().slice(0, 10)}" value="${escapeHtml(this.privateDetails?.birth_date || '')}">
      <label class="field-label" for="editBirthDateVisibility">Кому показывать дату рождения</label>
      <select class="field" id="editBirthDateVisibility">
        <option value="private" ${this.privateDetails?.birth_date_visibility === 'private' || !this.privateDetails?.birth_date_visibility ? 'selected' : ''}>Только мне</option>
        <option value="contacts" ${this.privateDetails?.birth_date_visibility === 'contacts' ? 'selected' : ''}>Моим собеседникам</option>
        <option value="public" ${this.privateDetails?.birth_date_visibility === 'public' ? 'selected' : ''}>Всем пользователям РИМа</option>
      </select>
      <div class="feature-small">Дата хранится отдельно от публичного профиля. По умолчанию она скрыта.</div>
      <label class="field-label">Цвет имени</label>
      <input class="field" id="editNameColor" type="color" value="${escapeHtml(p.name_color || '#c9a45d')}">
      <label class="field-label">Аватар</label>
      <input class="field" type="file" id="avatarFile" accept="image/jpeg,image/png,image/webp,image/gif">
      <div class="modal-actions">
        <button class="action-btn" type="button" data-rim-profile-action="close">Закрыть</button>
        <button class="primary-btn" type="button" data-rim-profile-action="save">Сохранить</button>
      </div>
      <button class="action-btn" type="button" style="width:100%;margin-top:8px" data-rim-profile-action="member-card">Открыть удостоверение</button>
      <button class="action-btn danger-btn" type="button" style="width:100%;margin-top:8px" data-rim-profile-action="sign-out">Выйти из аккаунта</button>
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

  dispose() {
    this.disposed = true;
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
