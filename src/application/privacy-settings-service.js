import { Err, Ok } from "../core/result.js";
const STORAGE_KEY = "rim_privacy_preferences_v1";
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function toError(value) {
  if (value instanceof Error) return value;
  if (isRecord(value) && "message" in value) return new Error(String(value.message));
  return new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438.");
}
class PrivacySettingsService {
  client;
  getUser;
  getTheme;
  getLanguage;
  storage;
  notify;
  logger;
  constructor({
    client,
    getUser,
    getTheme = () => "dark",
    getLanguage = () => "ru",
    storage = globalThis.localStorage,
    notify = () => {
    },
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getTheme = getTheme;
    this.getLanguage = getLanguage;
    this.storage = storage;
    this.notify = notify;
    this.logger = logger;
  }
  readLocal() {
    try {
      const raw = this.storage?.getItem?.(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      const value = isRecord(parsed) ? parsed : {};
      return {
        showOnline: value.showOnline !== false,
        allowForward: value.allowForward !== false,
        showRead: value.showRead !== false,
        blurLastMessagePreviews: value.blurLastMessagePreviews === true
      };
    } catch {
      return { showOnline: true, allowForward: true, showRead: true, blurLastMessagePreviews: false };
    }
  }
  writeLocal(preferences) {
    const value = {
      showOnline: preferences.showOnline !== false,
      allowForward: preferences.allowForward !== false,
      showRead: preferences.showRead !== false,
      blurLastMessagePreviews: preferences.blurLastMessagePreviews === true
    };
    try {
      this.storage?.setItem?.(STORAGE_KEY, JSON.stringify(value));
    } catch (error) {
      try {
        this.logger?.warn?.("privacy.local.write.failed", { message: toError(error).message });
      } catch {
      }
    }
    return value;
  }
  setBlurLastMessagePreviews(enabled) {
    const current = this.readLocal();
    return this.writeLocal({ ...current, blurLastMessagePreviews: enabled === true });
  }
  async saveFromDom(preferences = {}) {
    const user = this.getUser?.();
    const current = this.readLocal();
    const local = this.writeLocal({
      showOnline: preferences.showOnline === void 0 ? current.showOnline : preferences.showOnline,
      allowForward: preferences.allowForward === void 0 ? current.allowForward : preferences.allowForward,
      showRead: preferences.showRead === void 0 ? current.showRead : preferences.showRead,
      blurLastMessagePreviews: preferences.blurLastMessagePreviews === void 0 ? current.blurLastMessagePreviews : preferences.blurLastMessagePreviews
    });
    if (!user?.id) {
      this.notify("\u0421\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E \u043D\u0430 \u044D\u0442\u043E\u043C \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435.");
      return Ok({ local, synced: false });
    }
    if (!this.client) {
      this.notify("\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u043E \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E. \u041E\u0431\u043B\u0430\u0447\u043D\u0430\u044F \u0441\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0430\u0446\u0438\u044F \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430.");
      return Err(new Error("Supabase client \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D. \u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u044B \u0442\u043E\u043B\u044C\u043A\u043E \u043D\u0430 \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435."));
    }
    try {
      const payload = {
        user_id: user.id,
        show_online: local.showOnline,
        allow_message_forward: local.allowForward,
        show_read_receipts: local.showRead,
        theme: this.getTheme?.() || "dark",
        language: this.getLanguage?.() || "ru",
        updated_at: (/* @__PURE__ */ new Date()).toISOString()
      };
      const { error } = await this.client.from("user_settings").upsert(payload);
      if (error) {
        this.notify("\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u043E \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E. \u0421\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0430\u0446\u0438\u044F \u043E\u0436\u0438\u0434\u0430\u0435\u0442 \u043C\u0438\u0433\u0440\u0430\u0446\u0438\u044E \u0411\u0414.");
        return Ok({ local, synced: false, warning: error.message });
      }
      const { error: profileError } = await this.client.from("profiles").update({ show_online: local.showOnline }).eq("id", user.id);
      if (profileError) {
        this.notify("\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u044B, \u043D\u043E \u0441\u0442\u0430\u0442\u0443\u0441 \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u043E\u0441\u0442\u0438 \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0438\u0440\u043E\u0432\u0430\u0442\u044C. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0438\u0435.");
        return Ok({ local, synced: true, profileSynced: false, warning: profileError.message });
      }
      this.notify("\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u044B.");
      return Ok({ local, synced: true, profileSynced: true });
    } catch (error) {
      try {
        this.logger?.warn?.("privacy.save.failed", { message: toError(error).message });
      } catch {
      }
      this.notify("\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u043E \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E. \u041E\u0431\u043B\u0430\u0447\u043D\u0430\u044F \u0441\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0430\u0446\u0438\u044F \u043D\u0435 \u0443\u0434\u0430\u043B\u0430\u0441\u044C.");
      return Err(toError(error));
    }
  }
}
export {
  PrivacySettingsService
};
