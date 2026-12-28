import { escapeHtml } from '../core/html.ts';

export interface SettingsPrivacyState {
  readonly showOnline?: boolean;
  readonly allowForward?: boolean;
  readonly showRead?: boolean;
  readonly blurLastMessagePreviews?: boolean;
}
export interface SettingsShellWindow {
  readonly document?: Pick<Document, 'querySelector'>;
  showModal?(html: string): void;
  isImperator?(): boolean;
  closeModal?(): void;
  changeTheme?(value: string): void;
  currentTheme?: string;
  applyTheme?(): void;
  changeLanguage?(value: string): void;
  currentLanguage?: string;
  __rimSettingsReturn?: (() => void) | null;
  openProfile?(): void;
  rimSavePrivacy?(): void;
  rimOpenBlocks?(): void;
  openNotificationSettings?(): void;
  rimGenerateRecoveryCodes?(): void;
  rimGenerateRecoveryPhrase?(): void;
  rimOpenDeviceLockSettings?(): void;
  rimOpenE2EDeviceLinkSettings?(): void;
  rimOpenTelegramBotSettings?(): void;
  rimOpenMCPSettings?(): void;
  rimOpenSeedOnlySettings?(): void;
  rimOpenZladenSettings?(): void;
}
export interface SettingsShellControllerOptions {
  readonly documentRef?: Pick<Document, 'querySelector'> | null;
  readonly windowRef?: SettingsShellWindow;
  readonly getTheme?: () => string;
  readonly getLanguage?: () => string;
  readonly getPrivacy?: () => SettingsPrivacyState;
  readonly showModal?: ((html: string) => void) | null;
  readonly logger?: { warn?: (event: string, details?: Record<string, unknown>) => void } | null;
}
/**
 * Settings modal shell: theme, language, privacy block, blocks entry.
 * Delegates persistence to existing changeTheme/changeLanguage/privacy services when present.
 */
export class SettingsShellController {
  private readonly document: SettingsShellControllerOptions['documentRef'];
  private readonly window: SettingsShellWindow | undefined;
  private readonly getTheme: NonNullable<SettingsShellControllerOptions['getTheme']>;
  private readonly getLanguage: NonNullable<SettingsShellControllerOptions['getLanguage']>;
  private readonly getPrivacy: NonNullable<SettingsShellControllerOptions['getPrivacy']>;
  private readonly showModal: (html: string) => void;
  private readonly logger: SettingsShellControllerOptions['logger'];
  openSequence = 0;

  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window as unknown as SettingsShellWindow,
    getTheme = () => 'imperial',
    getLanguage = () => 'ru',
    getPrivacy = () => ({ showOnline: true, allowForward: true, showRead: true }),
    showModal = null,
    logger = null
  }: SettingsShellControllerOptions = {}) {
    this.document = documentRef || windowRef?.document || globalThis.document;
    this.window = windowRef;
    this.getTheme = getTheme;
    this.getLanguage = getLanguage;
    this.getPrivacy = getPrivacy;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.logger = logger;
  }

  #esc(value: unknown): string {
    return escapeHtml(value);
  }

  #selected(current: unknown, value: unknown): string {
    return String(current) === String(value) ? 'selected' : '';
  }

  open(): void {
    const theme = this.getTheme?.() || 'imperial';
    const language = this.getLanguage?.() || 'ru';
    const privacy = this.getPrivacy?.() || {};
    const showOnline = privacy.showOnline !== false;
    const allowForward = privacy.allowForward !== false;
    const showRead = privacy.showRead !== false;
    const blurLastMessagePreviews = privacy.blurLastMessagePreviews === true;
    const zladenSettingsEntry = this.window?.isImperator?.() === true
      ? '<button class="rim-settings-link" type="button" data-rim-settings-action="zladen-profile"><span><b>Профиль Злыди</b><small>Имя, username и фотография системного бота</small></span><span class="rim-settings-chevron">›</span></button>'
      : '';

    const themeOptions: string = [
      ['imperial', 'Имперская'],
      ['dark', 'Тёмная'],
      ['light', 'Светлая'],
      ['halloween', 'Хэллоуинская 🎃'],
      ['halloween-imperial', '⚜ Хэллоуинская имперская'],
      ['new-year', '🎄 Новый год · снег и огни']
    ].map(([value, label]) => (
      `<option value="${value}" ${this.#selected(theme, value)}>${label}</option>`
    )).join('');

    const languageOptions: string = [
      ['ru', 'Русский'],
      ['be', 'Беларуская'],
      ['pl', 'Polski'],
      ['fi', 'Suomi'],
      ['en', 'English']
    ].map(([value, label]) => (
      `<option value="${value}" ${this.#selected(language, value)}>${label}</option>`
    )).join('') + '<option value="zh" disabled>中文 — в разработке</option>';

    const html = `
      <div class="rim-settings-shell">
        <header class="rim-settings-header"><div><span class="rim-settings-eyebrow">ПЕРСОНАЛЬНОЕ ПРОСТРАНСТВО</span><h2 class="modal-title">Настройки</h2><p>Управляйте оформлением, конфиденциальностью и защитой аккаунта.</p></div><span class="rim-settings-emblem" aria-hidden="true">⚜</span></header>
        <button class="rim-settings-profile" type="button" data-rim-settings-action="profile"><span class="rim-settings-profile-icon">◉</span><span><b>Мой профиль</b><small>Личные данные и публичная информация</small></span><span class="rim-settings-chevron">›</span></button>
        <section class="rim-settings-card"><div class="rim-settings-card-title"><span class="rim-settings-icon">◐</span><span><b>Внешний вид</b><small>Оформление приложения и язык</small></span></div><div class="rim-settings-control"><label for="themeSelect">Тема оформления</label><select id="themeSelect">${themeOptions}</select></div><div class="rim-settings-control"><label for="languageSelect">Язык интерфейса</label><select id="languageSelect">${languageOptions}</select></div></section>
        <section class="rim-settings-card"><div class="rim-settings-card-title"><span class="rim-settings-icon">◉</span><span><b>Конфиденциальность</b><small>Что видят другие пользователи</small></span></div>
          <label class="rim-settings-toggle"><span><b>Время последней активности</b><small>Показывать, когда вы были в сети.</small></span><input class="rim-switch" type="checkbox" id="rimOnline" ${showOnline ? 'checked' : ''}></label>
          <label class="rim-settings-toggle"><span><b>Пересылка сообщений</b><small>Разрешить другим пересылать ваши сообщения.</small></span><input class="rim-switch" type="checkbox" id="rimForward" ${allowForward ? 'checked' : ''}></label>
          <label class="rim-settings-toggle"><span><b>Отметки о прочтении</b><small>Показывать отправителям статус прочтения.</small></span><input class="rim-switch" type="checkbox" id="rimRead" ${showRead ? 'checked' : ''}></label>
          <label class="rim-settings-toggle"><span><b>Размывать превью сообщений</b><small>Скрывать текст последних сообщений в списке чатов мягким размытием.</small></span><input class="rim-switch" type="checkbox" id="rimBlurPreviews" ${blurLastMessagePreviews ? 'checked' : ''}></label>
          <button class="primary-btn rim-settings-save" type="button" data-rim-settings-action="save-privacy">Сохранить настройки приватности</button></section>
        <section class="rim-settings-card"><div class="rim-settings-card-title"><span class="rim-settings-icon">⬡</span><span><b>Безопасность аккаунта</b><small>Восстановление, устройства и защита входа</small></span></div>
          <div class="rim-recovery-explainer"><b>Секретная фраза RIM — резервный ключ вашего аккаунта.</b><p>Она состоит из 24 слов в строго заданном порядке. Используйте её, если потеряли доступ к основному способу входа. При восстановлении RIM проверяет фразу, выдаёт новую сессию и помечает фразу использованной — после этого её нужно заменить.</p><p><b>Как хранить:</b> запишите на бумаге; храните в закрытом месте; при необходимости держите вторую копию отдельно. Можно использовать надёжный менеджер паролей. Не отправляйте слова другим людям, не публикуйте их, не вставляйте в сторонние сайты и не сохраняйте в обычных заметках или скриншотах.</p><p><b>Если фраза потеряна:</b> RIM не может восстановить её или показать повторно. Если вы всё ещё вошли в аккаунт, создайте новую фразу здесь. Выпуск новой фразы аннулирует старую.</p><p><b>Границы защиты:</b> фраза помогает подтвердить право на восстановление аккаунта, но не шифрует сообщения и не скрывает IP-адрес или другие сетевые метаданные. Администраторы RIM не видят сами слова.</p></div>
          <div class="rim-settings-actions"><button type="button" data-rim-settings-action="recovery-phrase"><b>Создать / заменить секретную фразу</b><small>24 слова для восстановления аккаунта</small></button><button type="button" data-rim-settings-action="recovery-codes"><b>Одноразовые коды восстановления</b><small>Создать или заменить 10 кодов</small></button><button type="button" data-rim-settings-action="seed-only"><b>Строгий вход по seed-фразе</b><small>Дополнительное ограничение способов входа</small></button><button type="button" data-rim-settings-action="device-lock"><b>Код-пароль приложения</b><small>Локальная блокировка этого устройства</small></button><button type="button" data-rim-settings-action="e2e-devices"><b>Защищённые E2E-устройства</b><small>Управление доверенными устройствами Signal</small></button></div></section>
        <section class="rim-settings-card"><div class="rim-settings-card-title"><span class="rim-settings-icon">↗</span><span><b>Подключения и интеграции</b><small>Связанные сервисы и внешние инструменты</small></span></div>
          <button class="rim-settings-link" type="button" data-rim-settings-action="telegram-bot"><span><b>Telegram</b><small>Привязка аккаунта, бот и уведомления</small></span><span class="rim-settings-chevron">›</span></button>
          <button class="rim-settings-link" type="button" data-rim-settings-action="mcp"><span><b>MCP-подключения</b><small>Внешние AI-клиенты и разрешения доступа</small></span><span class="rim-settings-chevron">›</span></button>
          <button class="rim-settings-link" type="button" data-rim-settings-action="notifications"><span><b>Уведомления</b><small>Настройка способов оповещения</small></span><span class="rim-settings-chevron">›</span></button>
          <button class="rim-settings-link" type="button" data-rim-settings-action="blocks"><span><b>Заблокированные пользователи</b><small>Просмотр и управление блокировками</small></span><span class="rim-settings-chevron">›</span></button>
          ${zladenSettingsEntry}</section>
        <footer class="rim-settings-footer"><button class="primary-btn" type="button" data-rim-settings-action="done">Готово</button></footer>
      </div>
    `;
    const sequence = ++this.openSequence;
    this.showModal(html);
    // Capture this modal instance. A second modal can replace #modalRoot before
    // the microtask runs; querying the global root later would bind settings
    // handlers to an unrelated dialog.
    const modal = this.document?.querySelector?.('#modalRoot .modal');
    queueMicrotask(() => {
      if (sequence === this.openSequence) this.#bind(modal ?? null);
    });
  }

  #bind(modal: Element | null): void {
    if (!modal || (modal.isConnected === false) || !modal.querySelector?.('.rim-settings-shell')) return;

    // Resolve controls inside the captured settings dialog, not the document.
    // This prevents duplicate IDs in another modal from stealing these events.
    const themeSelect = modal.querySelector<HTMLSelectElement>('#themeSelect');
    themeSelect?.addEventListener?.('change', () => {
      const value = themeSelect.value;
      if (typeof this.window?.changeTheme === 'function') this.window.changeTheme(value);
      else if (this.window) {
        try { this.window.currentTheme = value; } catch { /* ignore */ }
        this.window.applyTheme?.();
      }
    });

    const languageSelect = modal.querySelector<HTMLSelectElement>('#languageSelect');
    languageSelect?.addEventListener?.('change', () => {
      const value = languageSelect.value;
      if (typeof this.window?.changeLanguage === 'function') this.window.changeLanguage(value);
      else if (this.window) {
        try { this.window.currentLanguage = value; } catch { /* ignore */ }
      }
    });

    modal.querySelectorAll<HTMLElement>('[data-rim-settings-action]').forEach(node => {
      node.addEventListener('click', event => {
        const action = node.getAttribute('data-rim-settings-action');
        if (!action) return;
        if (action === 'done') {
          if (this.window) { try { delete this.window.__rimSettingsReturn; } catch { this.window.__rimSettingsReturn = null; } }
          this.window?.closeModal?.();
        } else {
          // Child settings screens replace the current modal. Remember the
          // parent settings shell so closing the child returns here, not to Chats.
          if (['profile','blocks','notifications','recovery-codes','recovery-phrase','device-lock','e2e-devices','telegram-bot','mcp','seed-only','zladen-profile'].includes(action)) {
            if (this.window) this.window.__rimSettingsReturn = () => this.open();
          }
          if (action === 'profile') this.window?.openProfile?.();
          else if (action === 'save-privacy') this.window?.rimSavePrivacy?.();
          else if (action === 'blocks') this.window?.rimOpenBlocks?.();
          else if (action === 'notifications') this.window?.openNotificationSettings?.();
          else if (action === 'recovery-codes') this.window?.rimGenerateRecoveryCodes?.();
          else if (action === 'recovery-phrase') this.window?.rimGenerateRecoveryPhrase?.();
          else if (action === 'device-lock') this.window?.rimOpenDeviceLockSettings?.();
          else if (action === 'e2e-devices') this.window?.rimOpenE2EDeviceLinkSettings?.();
          else if (action === 'telegram-bot') this.window?.rimOpenTelegramBotSettings?.();
          else if (action === 'mcp') this.window?.rimOpenMCPSettings?.();
          else if (action === 'seed-only') this.window?.rimOpenSeedOnlySettings?.();
          else if (action === 'zladen-profile') this.window?.rimOpenZladenSettings?.();
        }
        event.preventDefault?.();
      });
    });
  }
}
