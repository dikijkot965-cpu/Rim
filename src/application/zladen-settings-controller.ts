import type { ZladenBotResult, ZladenBotService } from './zladen-bot-service.ts';

export interface ZladenSettingsWindow { openToolsPage?(): unknown; }
export type ZladenSettingsService = Pick<ZladenBotService, 'getOwnerProfile' | 'getAvatarPreviewUrl' | 'updateOwnerProfile'>;
export interface ZladenSettingsControllerOptions {
  readonly service: ZladenSettingsService;
  readonly isOwner?: () => boolean;
  readonly notify?: (message: string) => void;
  readonly documentRef?: Pick<Document, 'getElementById' | 'createElement'>;
  readonly windowRef?: ZladenSettingsWindow;
}
function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') return error.message;
  return String(error);
}
export class ZladenSettingsController {
  private readonly service: ZladenSettingsService;
  private readonly isOwner: NonNullable<ZladenSettingsControllerOptions['isOwner']>;
  private readonly notify: NonNullable<ZladenSettingsControllerOptions['notify']>;
  private readonly document: ZladenSettingsControllerOptions['documentRef'];
  private readonly window: ZladenSettingsWindow | undefined;
  private root: HTMLElement | null = null;
  private previewUrl: string | null = null;

  constructor({ service, isOwner = () => false, notify = () => {}, documentRef = globalThis.document, windowRef = globalThis.window as unknown as ZladenSettingsWindow }: ZladenSettingsControllerOptions) {
    this.service = service;
    this.isOwner = isOwner;
    this.notify = notify;
    this.document = documentRef;
    this.window = windowRef as ZladenSettingsWindow | undefined;
  }

  async open(): Promise<boolean> {
    if (!this.isOwner?.()) { this.notify('Настройки Злыди доступны только владельцу РИМа.'); return false; }
    this.window?.openToolsPage?.();
    const documentRef = this.document;
    if (!documentRef) return false;
    const section = documentRef.getElementById('toolsSection');
    const host = section?.querySelector?.('.rim-section-body') || section;
    if (!host) return false;
    this.root = documentRef.createElement('section');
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
    this.root.querySelector('form')?.addEventListener('submit', (event: Event) => { event.preventDefault(); void this.save(); });
    const avatarInput = this.root.querySelector('[name="avatar"]') as HTMLInputElement | null;
    avatarInput?.addEventListener('change', () => this.#previewFile(avatarInput.files?.[0]));
    const result = await this.service.getOwnerProfile();
    if (!result.ok) { this.notify(errorMessage(result.error) || 'Не удалось загрузить профиль Злыди.'); return false; }
    const form = this.root.querySelector('form') as HTMLFormElement | null;
    if (!form) return false;
    const displayNameInput = form.elements.namedItem('display_name') as HTMLInputElement | null;
    const usernameInput = form.elements.namedItem('username') as HTMLInputElement | null;
    if (!displayNameInput || !usernameInput) return false;
    displayNameInput.value = typeof result.value.display_name === 'string' ? result.value.display_name : 'Злыдя';
    usernameInput.value = typeof result.value.username === 'string' ? result.value.username : 'zladen_bot';
    const avatarPath = typeof result.value.avatar_path === 'string' ? result.value.avatar_path : null;
    const avatarUrl = await this.service.getAvatarPreviewUrl(avatarPath);
    const preview = this.root.querySelector('[data-zladen-avatar-preview]') as HTMLImageElement | null;
    if (preview && avatarUrl) preview.src = avatarUrl;
    return true;
  }

  #previewFile(file: File | undefined): void {
    if (!file || !this.root) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024) {
      this.notify('Выберите JPG, PNG или WebP размером до 3 МБ.');
      return;
    }
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = URL.createObjectURL(file);
    const preview = this.root.querySelector('[data-zladen-avatar-preview]') as HTMLImageElement | null;
    if (preview) preview.src = this.previewUrl;
  }

  async save(): Promise<boolean> {
    const form = this.root?.querySelector('form') as HTMLFormElement | null;
    if (!form) return false;
    const button = form.querySelector('[data-zladen-save]') as HTMLButtonElement | null;
    const fileInput = form.elements.namedItem('avatar') as HTMLInputElement | null;
    const displayNameInput = form.elements.namedItem('display_name') as HTMLInputElement | null;
    const usernameInput = form.elements.namedItem('username') as HTMLInputElement | null;
    if (!button || !fileInput || !displayNameInput || !usernameInput) return false;
    const file = fileInput.files?.[0] || null;
    button.disabled = true;
    try {
      const result = await this.service.updateOwnerProfile({
        display_name: displayNameInput.value.trim(),
        username: usernameInput.value.trim(),
        avatarFile: file || undefined
      });
      if (!result.ok) throw result.error;
      this.notify('Профиль Злыди обновлён.');
      return true;
    } catch (error) {
      this.notify(errorMessage(error) || 'Не удалось сохранить профиль Злыди.');
      return false;
    } finally { button.disabled = false; }
  }

  dispose(): void {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = null;
    this.root?.remove?.();
    this.root = null;
  }
}
