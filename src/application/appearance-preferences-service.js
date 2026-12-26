import { Err, Ok } from "../core/result.js";
const THEME_KEY = "rim_theme";
const LANGUAGE_KEY = "rim_language";
const ALLOWED_LANGUAGES = ["ru", "be", "pl", "fi", "en"];
const ALLOWED_THEMES = Object.freeze([
  "imperial",
  "dark",
  "light",
  "halloween",
  "halloween-imperial",
  "new-year"
]);
const THEME_COLORS = Object.freeze({
  imperial: "#17130e",
  dark: "#101216",
  light: "#f1f2f5",
  halloween: "#160e20",
  "halloween-imperial": "#100d19",
  "new-year": "#101b2a"
});
const DB_THEME_ALIAS = Object.freeze({
  "halloween-imperial": "halloween",
  "new-year": "imperial"
});
const LANGUAGE_LABELS = Object.freeze({
  ru: { chats: "\u0427\u0430\u0442\u044B", channels: "\u041A\u0430\u043D\u0430\u043B\u044B", music: "\u041C\u0443\u0437\u044B\u043A\u0430", search: "\u041F\u043E\u0438\u0441\u043A", message: "\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435" },
  be: { chats: "\u0427\u0430\u0442\u044B", channels: "\u041A\u0430\u043D\u0430\u043B\u044B", music: "\u041C\u0443\u0437\u044B\u043A\u0430", search: "\u041F\u043E\u0448\u0443\u043A", message: "\u041F\u0430\u0432\u0435\u0434\u0430\u043C\u043B\u0435\u043D\u043D\u0435" },
  en: { chats: "Chats", channels: "Channels", music: "Music", search: "Search", message: "Message" },
  pl: { chats: "Czaty", channels: "Kana\u0142y", music: "Muzyka", search: "Szukaj", message: "Wiadomo\u015B\u0107" },
  fi: { chats: "Keskustelut", channels: "Kanavat", music: "Musiikki", search: "Haku", message: "Viesti" }
});
function isTheme(value) {
  return ALLOWED_THEMES.includes(value);
}
function isLanguage(value) {
  return ALLOWED_LANGUAGES.includes(value);
}
function toError(value) {
  if (value instanceof Error) return value;
  if (value && typeof value === "object" && "message" in value) {
    return new Error(String(value.message));
  }
  return new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u044B\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E \u0441 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430\u043C\u0438 \u043E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u0438\u044F.");
}
class AppearancePreferencesService {
  client;
  getUser;
  document;
  window;
  storage;
  notify;
  applyLanguageLabels;
  logger;
  constructor({
    client,
    getUser,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    storage = globalThis.localStorage,
    notify = () => {
    },
    applyLanguageLabels = null,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.document = documentRef;
    this.window = windowRef;
    this.storage = storage;
    this.notify = notify;
    this.applyLanguageLabels = applyLanguageLabels;
    this.logger = logger;
  }
  getTheme() {
    try {
      const stored = this.storage?.getItem?.(THEME_KEY);
      const current = this.window?.currentTheme;
      return stored && isTheme(stored) ? stored : current && isTheme(current) ? current : "imperial";
    } catch {
      return "imperial";
    }
  }
  getLanguage() {
    try {
      const current = this.window?.currentLanguage;
      const stored = this.storage?.getItem?.(LANGUAGE_KEY);
      return current && isLanguage(current) ? current : stored && isLanguage(stored) ? stored : "ru";
    } catch {
      return "ru";
    }
  }
  applyTheme(theme = this.getTheme()) {
    const raw = String(theme || "imperial");
    const value = isTheme(raw) ? raw : "imperial";
    try {
      if (this.window) this.window.currentTheme = value;
    } catch {
    }
    try {
      this.storage?.setItem?.(THEME_KEY, value);
    } catch {
    }
    try {
      if (this.document?.body) this.document.body.dataset.theme = value;
      if (this.document?.documentElement?.style) {
        this.document.documentElement.style.backgroundColor = THEME_COLORS[value] || THEME_COLORS.imperial;
      }
    } catch {
    }
    const systemBarColor = THEME_COLORS[value] || THEME_COLORS.imperial;
    try {
      const meta = this.document?.querySelector?.('meta[name="theme-color"]');
      if (meta) meta.setAttribute?.("content", systemBarColor);
    } catch {
    }
    try {
      this.window?.RIMNativeTheme?.setSystemBars?.(systemBarColor, value === "light");
    } catch {
    }
    return value;
  }
  applyLanguage(language = this.getLanguage()) {
    const value = String(language || "ru");
    try {
      if (this.window) this.window.currentLanguage = value;
    } catch {
    }
    try {
      this.storage?.setItem?.(LANGUAGE_KEY, value);
    } catch {
    }
    try {
      this.applyLanguageLabels?.(value);
    } catch {
    }
    try {
      const labels = LANGUAGE_LABELS[value] || LANGUAGE_LABELS.ru;
      const set = (id, text) => {
        const node = this.document?.getElementById?.(id);
        if (node) node.textContent = text;
      };
      set("tabChats", labels.chats);
      set("tabChannels", labels.channels);
      set("tabMusic", labels.music);
      const search = this.document?.getElementById?.("chatSearch");
      if (search) search.placeholder = labels.search;
      const input = this.document?.getElementById?.("messageInput");
      if (input) input.placeholder = labels.message;
    } catch {
    }
    return value;
  }
  async saveSettings() {
    const user = this.getUser?.();
    const theme = this.getTheme();
    const language = this.getLanguage();
    if (!user?.id) return Ok({ synced: false, theme, language });
    if (!this.client) return Err(new Error("Supabase client \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D. \u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u044B \u0442\u043E\u043B\u044C\u043A\u043E \u043D\u0430 \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435."));
    const dbTheme = DB_THEME_ALIAS[theme] || theme;
    try {
      const { error } = await this.client.from("user_settings").upsert({
        user_id: user.id,
        theme: dbTheme,
        theme_preference: theme,
        language,
        updated_at: (/* @__PURE__ */ new Date()).toISOString()
      });
      if (error) {
        this.notify(`\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438: ${error.message}`);
        return Err(error);
      }
      return Ok({ synced: true, theme, language, dbTheme });
    } catch (error) {
      this.logger?.warn?.("appearance.save.failed", { message: toError(error).message });
      return Err(toError(error));
    }
  }
  async changeTheme(value) {
    if (!isTheme(String(value))) return Err(new Error("\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u0442\u0435\u043C\u0430."));
    this.applyTheme(value);
    return this.saveSettings();
  }
  async changeLanguage(value) {
    let language = String(value || "").trim();
    if (!language) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D \u044F\u0437\u044B\u043A."));
    if (language === "uk" || language === "kk") language = "ru";
    if (!isLanguage(language)) language = "ru";
    this.applyLanguage(language);
    return this.saveSettings();
  }
  bootstrap() {
    this.applyTheme(this.getTheme());
    this.applyLanguage(this.getLanguage());
  }
  /**
   * Hydrate theme/language from user_settings (server), then apply.
   * Falls back to local storage values when offline or row missing.
   */
  async loadFromServer() {
    const user = this.getUser?.();
    if (!user?.id || !this.client) {
      this.bootstrap();
      return Ok({ source: "local", theme: this.getTheme(), language: this.getLanguage() });
    }
    try {
      const { data, error } = await this.client.from("user_settings").select("*").eq("user_id", user.id).maybeSingle();
      if (error) {
        this.logger?.warn?.("appearance.load.failed", { message: error.message });
        this.bootstrap();
        return Err(error);
      }
      if (data) {
        let themeValue = data.theme_preference || data.theme || "imperial";
        const localTheme = this.storage?.getItem?.(THEME_KEY);
        let theme = String(themeValue);
        if (!data.theme_preference && localTheme && DB_THEME_ALIAS[localTheme] === theme) theme = localTheme;
        if (theme === "halloween" && localTheme === "halloween-imperial") theme = "halloween-imperial";
        const resolvedTheme = isTheme(theme) ? theme : "imperial";
        let language = String(data.language || "ru");
        if (language === "uk" || language === "kk") language = "ru";
        const resolvedLanguage = isLanguage(language) ? language : "ru";
        this.applyTheme(resolvedTheme);
        this.applyLanguage(resolvedLanguage);
        return Ok({ source: "server", theme: resolvedTheme, language: resolvedLanguage });
      }
      this.bootstrap();
      return Ok({ source: "local", theme: this.getTheme(), language: this.getLanguage() });
    } catch (error) {
      this.logger?.warn?.("appearance.load.failed", { message: toError(error).message });
      this.bootstrap();
      return Err(toError(error));
    }
  }
}
export {
  AppearancePreferencesService
};
