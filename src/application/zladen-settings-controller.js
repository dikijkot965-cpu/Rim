import { escapeHtml } from '../core/html.js';

export class ZladenSettingsController {
  constructor({ service, isOwner = () => false, notify = () => {}, documentRef = globalThis.document, windowRef = globalThis.window } = {}) {
    this.service = service;
    this.isOwner = isOwner;
    this.notify = notify;
    this.document = documentRef;
    this.window = windowRef;
    this.root = null;
    this.previewUrl = null;
  }

  async open() {
    if (!this.isOwner?.()) { this.notify('Настройки Злыди доступны только владельцу РИМа.'); return false; }
    this.window?.openToolsPage?.();
    const section = this.document?.getElementById?.('toolsSection');
    const host = section?.querySelector?.('.rim-section-body') || section;
    if (!host) return false;
    this.root = this.document.createElement('section');
    this.root.className = 'rim-zladen-settings';
    this.root.innerHTML = `
      <style>
        .rim-zladen-settings{padding:16px;color:var(--text-primary,#eee);max-width:760px;margin:auto}
        .rim-zladen-settings-head{display:flex;gap:14px;align-items:center;margin-bottom:20px}
        .rim-zladen-settings-head button,.rim-zladen-settings-form button{border:1px solid var(--border-color,#555);border-radius:12px;padding:11px 15px;background:var(--surface-2,#222);color:inherit}
        .rim-zladen-settings-head small{display:block;opacity:.7}
        .rim-zladen-settings-form{display:grid;gap:14px;max-width:520px}
        .rim-zladen-settings-form label{display:grid;gap:7px}
        .rim-zladen-settings-form input{width:100%;box-sizing:border-box;padding:12px;border:1px solid var(--border-color,#555);border-radius:10px;background:var(--surface-1,#171717);color:inherit}
        .rim-zladen-avatar-row{display:flex;align-items:center;gap:16px;margin:4px 0 8px}
        .rim-zladen-avatar-preview{width:92px;height:92px;border-radius:50%;object-fit:cover;background:var(--surface-2,#222);border:1px solid var(--border-color,#555)}
        .rim-zladen-settings-note{opacity:.7;font-size:13px;line-height:1.5}
        .rim-zladen-settings-form button:disabled{opacity:.55;cursor:wait}
      </style>
      <header class="rim-zladen-settings-head"><button type="button" data-zladen-back>← Инструменты</button><div><b>Злыдя</b><small>Профиль системного помощника</small></div></header>
      <form class="rim-zladen-settings-form">
        <div class="rim-zladen-avatar-row"><img class="rim-zladen-avatar-preview" data-zladen-avatar-preview alt="Аватар Злыди"><div><b>Аватар Злыди</b><p class="rim-zladen-settings-note">JPG, PNG или WebP, до 3 МБ.</p></div></div>
        <label>Имя<input name="display_name" maxlength="40" required autocomplete="off"></label>
        <label>Username<input name="username" maxlength="35" required placeholder="zladen_bot" autocomplete="off"></label>
        <label>Изменить аватар<input name="avatar" type="file" accept="image/png,image/jpeg,image/webp"></label>
        <button type="submit" data-zladen-save>Сохранить профиль</button>
        <p class="rim-zladen-settings-note">Изменения синхронизируются с системным аккаунтом, публичной карточкой и реестром ботов.</p>
      </form>`;
    host.replaceChildren(this.root);
    this.root.querySelector('[data-zladen-back]')?.addEventListener('click', () => this.window?.openToolsPage?.());
    this.root.querySelector('form')?.addEventListener('submit', event => { event.preventDefault(); void this.save(); });
    this.root.querySelector('[name="avatar"]')?.addEventListener('change', event => this.#previewFile(event.target?.files?.[0]));
    const result = await this.service.getOwnerProfile();
    if (!result.ok) { this.notify(result.error?.message || 'Не удалось загрузить профиль Злыди.'); return false; }
    const form = this.root.querySelector('form');
    form.elements.display_name.value = result.value.display_name || 'Злыдя';
    form.elements.username.value = result.value.username || 'zladen_bot';
    const avatarUrl = await this.service.getAvatarPreviewUrl?.(result.value.avatar_path);
    const preview = this.root.querySelector('[data-zladen-avatar-preview]');
    if (preview && avatarUrl) preview.src = avatarUrl;
    return true;
  }

  #previewFile(file) {
    if (!file || !this.root) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024) {
      this.notify('Выберите JPG, PNG или WebP размером до 3 МБ.');
      return;
    }
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = URL.createObjectURL(file);
    const preview = this.root.querySelector('[data-zladen-avatar-preview]');
    if (preview) preview.src = this.previewUrl;
  }

  async save() {
    const form = this.root?.querySelector?.('form');
    if (!form) return false;
    const button = form.querySelector('[data-zladen-save]');
    const file = form.elements.avatar.files?.[0] || null;
    button.disabled = true;
    try {
      const result = await this.service.updateOwnerProfile({
        display_name: form.elements.display_name.value.trim(),
        username: form.elements.username.value.trim(),
        avatarFile: file || undefined
      });
      if (!result.ok) throw result.error;
      this.notify('Профиль Злыди обновлён.');
      return true;
    } catch (error) {
      this.notify(error?.message || 'Не удалось сохранить профиль Злыди.');
      return false;
    } finally { button.disabled = false; }
  }

  dispose() {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = null;
    this.root?.remove?.();
    this.root = null;
  }
}
