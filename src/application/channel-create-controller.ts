// Modified from the Telegram Web K newChannel.tsx flow (GPL-3.0); adapted for RIM on 2026-12-26.
// Upstream: https://github.com/morethanwords/tweb/blob/master/src/components/sidebarLeft/tabs/newChannel.tsx
import { escapeHtml } from '../core/html.ts';

export interface ChannelCreateInput {
  readonly title: string; readonly description: string; readonly username: string | null;
  readonly isPublic: boolean; readonly isSecret: boolean; readonly avatarFile: File | null;
}
export interface ChannelCreateCommands { create(input: ChannelCreateInput): Promise<{ ok: boolean; value?: unknown; error?: unknown }>; }
interface ChannelCreateWindow extends Window { showModal?: (html: string) => void; closeModal?: () => void; }
const FORM_ID = 'rimChannelCreateForm';
const FORM_HTML = '<section class="rim-tweb-channel-create"><header class="rim-tweb-create-heading"><div class="rim-tweb-create-avatar" data-rim-create-avatar-preview aria-hidden="true">⚜</div><div><h2 class="modal-title">Создать канал</h2><p>Публикуйте новости и материалы для подписчиков.</p></div></header><form id="' + FORM_ID + '" novalidate><label for="rimChannelCreateAvatar">Изображение канала</label><input id="rimChannelCreateAvatar" name="avatar" type="file" accept="image/jpeg,image/png,image/webp,image/gif"><label for="rimChannelCreateTitle">Название канала</label><input class="field" id="rimChannelCreateTitle" name="title" maxlength="80" minlength="2" required autocomplete="off" placeholder="Например, Новости РИМа"><div class="rim-tweb-create-counter" data-rim-create-title-count>0 / 80</div><label for="rimChannelCreateDescription">Описание <span>(необязательно)</span></label><textarea class="field" id="rimChannelCreateDescription" name="description" rows="3" maxlength="1000" placeholder="О чём этот канал"></textarea><label for="rimChannelCreateUsername">Публичный адрес <span>(необязательно)</span></label><div class="rim-tweb-create-handle"><span>@</span><input class="field" id="rimChannelCreateUsername" name="username" maxlength="32" autocomplete="off" spellcheck="false" placeholder="rim_news"></div><fieldset class="rim-tweb-create-privacy"><legend>Тип канала</legend><label><input type="radio" name="visibility" value="public" checked> Публичный — можно найти в каталоге</label><label><input type="radio" name="visibility" value="private"> Частный — доступ по приглашению</label></fieldset><label class="rim-tweb-create-e2e"><input type="checkbox" name="secret"> Сквозное шифрование (E2E)</label><p class="rim-tweb-create-hint">Для E2E-канала доступ должен быть частным. Возможности публикации определяются защитными правилами РИМа.</p><p class="rim-tweb-create-error" data-rim-create-error role="alert" hidden></p><footer><button class="action-btn" type="button" data-rim-create-cancel>Отмена</button><button class="primary-btn" type="submit" data-rim-create-submit>Создать канал</button></footer></form></section>';

export function renderChannelCreateForm(): string { return FORM_HTML; }

/** Port of TWeb's newChannel flow, adapted to RIM's atomic Supabase command. */
export class ChannelCreateController {
  private previewUrl: string | null = null;
  private readonly commands: ChannelCreateCommands;
  private readonly document: Document;
  private readonly window: ChannelCreateWindow;
  private readonly notify: (message: string) => void;
  constructor({ commands, documentRef = globalThis.document, windowRef = globalThis.window, notify = () => {} }: {
    commands: ChannelCreateCommands; documentRef?: Document; windowRef?: ChannelCreateWindow; notify?: (message: string) => void;
  }) { this.commands = commands; this.document = documentRef; this.window = windowRef; this.notify = notify; }

  mount(): boolean {
    const section = this.document.getElementById('channelsSection');
    if (!section) return false;
    let button = this.document.getElementById('rimOpenCreateChannel') as HTMLButtonElement | null;
    if (!button) {
      button = this.document.createElement('button'); button.id = 'rimOpenCreateChannel'; button.type = 'button';
      button.className = 'primary-btn rim-tweb-create-entry'; button.textContent = '＋ Создать канал';
      button.setAttribute('aria-haspopup', 'dialog'); section.insertBefore(button, section.querySelector('#channelList'));
    }
    button.addEventListener('click', this.open); return true;
  }
  dispose(): void {
    this.document.getElementById('rimOpenCreateChannel')?.removeEventListener('click', this.open);
    this.revokePreview();
  }
  open = (): void => {
    this.revokePreview(); this.window.showModal?.(renderChannelCreateForm());
    const form = this.document.getElementById(FORM_ID) as HTMLFormElement | null;
    if (!form) return;
    form.addEventListener('submit', this.submit);
    const title = form.querySelector<HTMLInputElement>('[name="title"]');
    title?.addEventListener('input', () => {
      const counter = form.querySelector<HTMLElement>('[data-rim-create-title-count]');
      if (counter) counter.textContent = title.value.length + ' / 80';
    });
    const avatar = form.querySelector<HTMLInputElement>('[name="avatar"]');
    avatar?.addEventListener('change', () => this.previewAvatar(avatar.files?.[0] || null));
    const secret = form.querySelector<HTMLInputElement>('[name="secret"]');
    secret?.addEventListener('change', () => {
      const privateOption = form.querySelector<HTMLInputElement>('[name="visibility"][value="private"]');
      const publicOption = form.querySelector<HTMLInputElement>('[name="visibility"][value="public"]');
      if (secret?.checked && privateOption && publicOption) { privateOption.checked = true; publicOption.disabled = true; }
      else if (publicOption) publicOption.disabled = false;
    });
    form.querySelector('[data-rim-create-cancel]')?.addEventListener('click', () => { this.window.closeModal?.(); this.revokePreview(); });
    title?.focus();
  };
  private previewAvatar(file: File | null): void {
    this.revokePreview(); if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) || file.size > 3 * 1024 * 1024) {
      this.showError('Выберите JPG, PNG, WebP или GIF размером не более 3 МБ.'); return;
    }
    this.previewUrl = URL.createObjectURL(file);
    const preview = this.document.querySelector<HTMLElement>('[data-rim-create-avatar-preview]');
    if (preview) preview.innerHTML = '<img src="' + escapeHtml(this.previewUrl) + '" alt="Предпросмотр аватара">';
  }
  private revokePreview(): void { if (this.previewUrl) URL.revokeObjectURL(this.previewUrl); this.previewUrl = null; }
  private showError(message: string): void {
    const error = this.document.querySelector<HTMLElement>('[data-rim-create-error]');
    if (error) { error.textContent = message; error.hidden = false; } else this.notify(message);
  }
  private validate(input: { title: string; description: string; username: string; avatarFile: File | null }): string | null {
    if (input.title.length < 2 || input.title.length > 80) return 'Название должно содержать от 2 до 80 символов.';
    if (input.description.length > 1000) return 'Описание не должно превышать 1000 символов.';
    if (input.username && !/^[a-z0-9_]{3,32}$/.test(input.username)) return 'Публичный адрес: 3–32 символа, латиница, цифры и _.';
    if (input.avatarFile && (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(input.avatarFile.type) || input.avatarFile.size > 3 * 1024 * 1024)) return 'Формат аватара не поддерживается или файл превышает 3 МБ.';
    return null;
  }
  private submit = async (event: Event): Promise<void> => {
    event.preventDefault(); const form = event.currentTarget as HTMLFormElement; const data = new FormData(form);
    const title = String(data.get('title') || '').trim().replace(/\s+/g, ' ');
    const description = String(data.get('description') || '').trim();
    const username = String(data.get('username') || '').trim().replace(/^@+/, '').toLowerCase();
    const isSecret = data.get('secret') === 'on';
    const isPublic = !isSecret && data.get('visibility') !== 'private';
    const selected = data.get('avatar'); const avatarFile = selected instanceof File && selected.size ? selected : null;
    const invalid = this.validate({ title, description, username, avatarFile });
    if (invalid) { this.showError(invalid); return; }
    const button = form.querySelector<HTMLButtonElement>('[data-rim-create-submit]');
    if (button?.disabled) return;
    if (button) { button.disabled = true; button.textContent = 'Создаём…'; }
    try {
      const result = await this.commands.create({ title, description, username: username || null, isPublic, isSecret, avatarFile });
      if (!result?.ok) throw result?.error || new Error('Не удалось создать канал.');
      this.revokePreview();
    } catch (cause) {
      this.showError(cause instanceof Error ? cause.message : 'Не удалось создать канал.');
      if (button) { button.disabled = false; button.textContent = 'Создать канал'; }
    }
  };
}
