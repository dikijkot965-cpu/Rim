import { Err, Ok, type Result } from '../core/result.js';

export type AppearanceTheme =
  | 'imperial'
  | 'dark'
  | 'light'
  | 'halloween'
  | 'halloween-imperial'
  | 'new-year';
export type AppearanceLanguage = 'ru' | 'be' | 'pl' | 'fi' | 'en';

export interface AppearanceUser {
  readonly id: string;
}
export interface AppearanceError {
  readonly message: string;
  readonly [key: string]: unknown;
}
export interface AppearanceSettingsRow {
  readonly theme?: unknown;
  readonly theme_preference?: unknown;
  readonly language?: unknown;
}
export interface AppearanceSettingsPayload {
  readonly user_id: string;
  readonly theme: AppearanceTheme;
  readonly theme_preference: AppearanceTheme;
  readonly language: AppearanceLanguage;
  readonly updated_at: string;
}
export interface AppearanceTable {
  upsert(payload: AppearanceSettingsPayload): Promise<{ readonly error: AppearanceError | null }>;
  select(columns: string): AppearanceTable;
  eq(column: string, value: string): AppearanceTable;
  maybeSingle(): Promise<{ readonly data: AppearanceSettingsRow | null; readonly error: AppearanceError | null }>;
}
export interface AppearanceClient {
  from(table: 'user_settings'): AppearanceTable;
}
export interface AppearanceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export interface AppearanceWindow {
  currentTheme?: string;
  currentLanguage?: string;
  RIMNativeTheme?: {
    setSystemBars?(color: string, light: boolean): void;
  };
}
export interface AppearanceElement {
  textContent: string | null;
  placeholder?: string;
  setAttribute?(name: string, value: string): void;
}
export interface AppearanceDocument {
  body?: { dataset: { theme?: string; [key: string]: string | undefined } } | null;
  documentElement?: { style?: { backgroundColor: string } } | null;
  querySelector?(selector: string): AppearanceElement | null;
  getElementById?(id: string): AppearanceElement | null;
}
export interface AppearanceLogger {
  warn(event: string, details?: Readonly<Record<string, unknown>>): void;
}
export interface AppearancePreferencesServiceOptions {
  readonly client?: AppearanceClient | null;
  readonly getUser?: () => AppearanceUser | null | undefined;
  readonly documentRef?: AppearanceDocument;
  readonly windowRef?: AppearanceWindow;
  readonly storage?: AppearanceStorage;
  readonly notify?: (message: string) => void;
  readonly applyLanguageLabels?: ((language: string) => void) | null;
  readonly logger?: AppearanceLogger | null;
}
export type AppearanceSaveResult =
  | { readonly synced: false; readonly theme: AppearanceTheme; readonly language: AppearanceLanguage }
  | { readonly synced: true; readonly theme: AppearanceTheme; readonly language: AppearanceLanguage; readonly dbTheme: AppearanceTheme };
export interface AppearanceLoadResult {
  readonly source: 'local' | 'server';
  readonly theme: AppearanceTheme;
  readonly language: AppearanceLanguage;
}

const THEME_KEY = 'rim_theme';
const LANGUAGE_KEY = 'rim_language';
const ALLOWED_LANGUAGES: readonly AppearanceLanguage[] = ['ru', 'be', 'pl', 'fi', 'en'];
const ALLOWED_THEMES: readonly AppearanceTheme[] = Object.freeze([
  'imperial',
  'dark',
  'light',
  'halloween',
  'halloween-imperial',
  'new-year'
]);
const THEME_COLORS: Readonly<Record<AppearanceTheme, string>> = Object.freeze({
  imperial: '#17130e',
  dark: '#101216',
  light: '#f1f2f5',
  halloween: '#160e20',
  'halloween-imperial': '#100d19',
  'new-year': '#101b2a'
});
// DB CHECK historically allows halloween but not halloween-imperial.
const DB_THEME_ALIAS: Readonly<Partial<Record<AppearanceTheme, AppearanceTheme>>> = Object.freeze({
  'halloween-imperial': 'halloween',
  'new-year': 'imperial'
});
const LANGUAGE_LABELS: Readonly<Record<AppearanceLanguage, Readonly<{
  chats: string; channels: string; music: string; search: string; message: string;
}>>> = Object.freeze({
  ru: { chats: 'Чаты', channels: 'Каналы', music: 'Музыка', search: 'Поиск', message: 'Сообщение' },
  be: { chats: 'Чаты', channels: 'Каналы', music: 'Музыка', search: 'Пошук', message: 'Паведамленне' },
  en: { chats: 'Chats', channels: 'Channels', music: 'Music', search: 'Search', message: 'Message' },
  pl: { chats: 'Czaty', channels: 'Kanały', music: 'Muzyka', search: 'Szukaj', message: 'Wiadomość' },
  fi: { chats: 'Keskustelut', channels: 'Kanavat', music: 'Musiikki', search: 'Haku', message: 'Viesti' }
});

function isTheme(value: string): value is AppearanceTheme {
  return ALLOWED_THEMES.includes(value as AppearanceTheme);
}
function isLanguage(value: string): value is AppearanceLanguage {
  return ALLOWED_LANGUAGES.includes(value as AppearanceLanguage);
}
function toError(value: unknown): Error {
  if (value instanceof Error) return value;
  if (value && typeof value === 'object' && 'message' in value) {
    return new Error(String(value.message));
  }
  return new Error('Не удалось выполнить операцию с настройками оформления.');
}

/**
 * Theme + language preference boundary.
 * Applies DOM theme tokens and optionally upserts user_settings.
 */
export class AppearancePreferencesService {
  private readonly client: AppearanceClient | null | undefined;
  private readonly getUser: (() => AppearanceUser | null | undefined) | undefined;
  private readonly document: AppearanceDocument | undefined;
  private readonly window: AppearanceWindow | undefined;
  private readonly storage: AppearanceStorage | undefined;
  private readonly notify: (message: string) => void;
  private readonly applyLanguageLabels: ((language: string) => void) | null;
  private readonly logger: AppearanceLogger | null;

  constructor({
    client,
    getUser,
    documentRef = globalThis.document,
    windowRef = globalThis.window as unknown as AppearanceWindow,
    storage = globalThis.localStorage,
    notify = () => {},
    applyLanguageLabels = null,
    logger = null
  }: AppearancePreferencesServiceOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.document = documentRef;
    this.window = windowRef;
    this.storage = storage;
    this.notify = notify;
    this.applyLanguageLabels = applyLanguageLabels;
    this.logger = logger;
  }

  getTheme(): AppearanceTheme {
    try {
      const stored = this.storage?.getItem?.(THEME_KEY);
      const current = this.window?.currentTheme;
      return stored && isTheme(stored) ? stored : current && isTheme(current) ? current : 'imperial';
    } catch {
      return 'imperial';
    }
  }

  getLanguage(): AppearanceLanguage {
    try {
      const current = this.window?.currentLanguage;
      const stored = this.storage?.getItem?.(LANGUAGE_KEY);
      return current && isLanguage(current) ? current : stored && isLanguage(stored) ? stored : 'ru';
    } catch {
      return 'ru';
    }
  }

  applyTheme(theme: unknown = this.getTheme()): AppearanceTheme {
    const raw = String(theme || 'imperial');
    const value: AppearanceTheme = isTheme(raw) ? raw : 'imperial';
    try { if (this.window) this.window.currentTheme = value; } catch { /* ignore */ }
    try { this.storage?.setItem?.(THEME_KEY, value); } catch { /* ignore */ }
    try {
      if (this.document?.body) this.document.body.dataset.theme = value;
      if (this.document?.documentElement?.style) {
        this.document.documentElement.style.backgroundColor = THEME_COLORS[value] || THEME_COLORS.imperial;
      }
    } catch { /* ignore */ }
    const systemBarColor = THEME_COLORS[value] || THEME_COLORS.imperial;
    try {
      const meta = this.document?.querySelector?.('meta[name="theme-color"]');
      if (meta) meta.setAttribute?.('content', systemBarColor);
    } catch { /* ignore */ }
    try { this.window?.RIMNativeTheme?.setSystemBars?.(systemBarColor, value === 'light'); } catch { /* native bridge is optional in browser/PWA */ }
    return value;
  }

  applyLanguage(language: unknown = this.getLanguage()): string {
    const value = String(language || 'ru');
    try { if (this.window) this.window.currentLanguage = value; } catch { /* ignore */ }
    try { this.storage?.setItem?.(LANGUAGE_KEY, value); } catch { /* ignore */ }
    try { this.applyLanguageLabels?.(value); } catch { /* ignore */ }
    try {
      const labels = LANGUAGE_LABELS[value as AppearanceLanguage] || LANGUAGE_LABELS.ru;
      const set = (id: string, text: string): void => {
        const node = this.document?.getElementById?.(id);
        if (node) node.textContent = text;
      };
      set('tabChats', labels.chats);
      set('tabChannels', labels.channels);
      set('tabMusic', labels.music);
      const search = this.document?.getElementById?.('chatSearch');
      if (search) search.placeholder = labels.search;
      const input = this.document?.getElementById?.('messageInput');
      if (input) input.placeholder = labels.message;
    } catch { /* ignore */ }
    return value;
  }

  async saveSettings(): Promise<Result<AppearanceSaveResult, Error | AppearanceError>> {
    const user = this.getUser?.();
    const theme = this.getTheme();
    const language = this.getLanguage();
    if (!user?.id) return Ok({ synced: false, theme, language });
    if (!this.client) return Err(new Error('Supabase client недоступен. Настройки сохранены только на устройстве.'));

    const dbTheme = DB_THEME_ALIAS[theme] || theme;
    try {
      const { error } = await this.client.from('user_settings').upsert({
        user_id: user.id,
        theme: dbTheme,
        theme_preference: theme,
        language,
        updated_at: new Date().toISOString()
      });
      if (error) {
        this.notify(`Не удалось сохранить настройки: ${error.message}`);
        return Err(error);
      }
      return Ok({ synced: true, theme, language, dbTheme });
    } catch (error: unknown) {
      this.logger?.warn?.('appearance.save.failed', { message: toError(error).message });
      return Err(toError(error));
    }
  }

  async changeTheme(value: unknown): Promise<Result<AppearanceSaveResult, Error | AppearanceError>> {
    if (!isTheme(String(value))) return Err(new Error('Неизвестная тема.'));
    this.applyTheme(value);
    return this.saveSettings();
  }

  async changeLanguage(value: unknown): Promise<Result<AppearanceSaveResult, Error | AppearanceError>> {
    let language = String(value || '').trim();
    if (!language) return Err(new Error('Не указан язык.'));
    if (language === 'uk' || language === 'kk') language = 'ru';
    if (!isLanguage(language)) language = 'ru';
    this.applyLanguage(language);
    return this.saveSettings();
  }

  bootstrap(): void {
    this.applyTheme(this.getTheme());
    this.applyLanguage(this.getLanguage());
  }

  /**
   * Hydrate theme/language from user_settings (server), then apply.
   * Falls back to local storage values when offline or row missing.
   */
  async loadFromServer(): Promise<Result<AppearanceLoadResult, Error | AppearanceError>> {
    const user = this.getUser?.();
    if (!user?.id || !this.client) {
      this.bootstrap();
      return Ok({ source: 'local', theme: this.getTheme(), language: this.getLanguage() });
    }
    try {
      const { data, error } = await this.client
        .from('user_settings')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();
      if (error) {
        this.logger?.warn?.('appearance.load.failed', { message: error.message });
        this.bootstrap();
        return Err(error);
      }
      if (data) {
        let themeValue = data.theme_preference || data.theme || 'imperial';
        const localTheme = this.storage?.getItem?.(THEME_KEY);
        let theme = String(themeValue);
        if (!data.theme_preference && localTheme && DB_THEME_ALIAS[localTheme as AppearanceTheme] === theme) theme = localTheme;
        if (theme === 'halloween' && localTheme === 'halloween-imperial') theme = 'halloween-imperial';
        const resolvedTheme: AppearanceTheme = isTheme(theme) ? theme : 'imperial';
        let language = String(data.language || 'ru');
        if (language === 'uk' || language === 'kk') language = 'ru';
        const resolvedLanguage: AppearanceLanguage = isLanguage(language) ? language : 'ru';
        this.applyTheme(resolvedTheme);
        this.applyLanguage(resolvedLanguage);
        return Ok({ source: 'server', theme: resolvedTheme, language: resolvedLanguage });
      }
      this.bootstrap();
      return Ok({ source: 'local', theme: this.getTheme(), language: this.getLanguage() });
    } catch (error: unknown) {
      this.logger?.warn?.('appearance.load.failed', { message: toError(error).message });
      this.bootstrap();
      return Err(toError(error));
    }
  }
}
