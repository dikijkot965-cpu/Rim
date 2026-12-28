import { Err, Ok } from "../core/result.js";
function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
class ZladenBotService {
  client;
  getUser;
  logger;
  inFlight = /* @__PURE__ */ new Map();
  constructor({ client, getUser, logger = null } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.logger = logger;
  }
  warn(event, fields) {
    try {
      this.logger?.warn?.(event, fields);
    } catch {
    }
  }
  async invokeForUser(action, payload, expectedUserId) {
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error("\u0414\u043B\u044F \u0440\u0430\u0431\u043E\u0442\u044B \u0441\u043E \u0417\u043B\u044B\u0434\u0435\u0439 \u0432\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 \u0420\u0418\u041C."));
      const userId = String(user.id);
      if (expectedUserId && userId !== expectedUserId) {
        return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E."));
      }
      if (typeof action !== "string" || !action.trim()) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D\u043E \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435 \u0417\u043B\u044B\u0434\u0438."));
      if (!isRecord(payload)) return Err(new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0435 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440\u044B \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u0417\u043B\u044B\u0434\u0438."));
      const response = await this.client?.functions?.invoke?.("rim-zladen", {
        body: { ...payload, action }
      });
      if (!response) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0417\u043B\u044B\u0434\u0438 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
      if (response.error) return Err(response.error);
      const data = response.data;
      if (!isRecord(data)) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0417\u043B\u044B\u0434\u0438 \u0432\u0435\u0440\u043D\u0443\u043B \u043D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u043E\u0442\u0432\u0435\u0442."));
      if (data.error) return Err(new Error(String(data.error)));
      const value = Object.prototype.hasOwnProperty.call(data, "result") ? data.result : data;
      if (!isRecord(value)) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0417\u043B\u044B\u0434\u0438 \u0432\u0435\u0440\u043D\u0443\u043B \u043D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0440\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442."));
      return Ok(value);
    } catch (error) {
      this.warn("zladen.request.failed", { action, message: error instanceof Error ? error.message : String(error) });
      return Err(error instanceof Error ? error : new Error(String(error || "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430")));
    }
  }
  invoke(action, payload = {}) {
    return this.invokeForUser(action, payload);
  }
  async install() {
    const user = this.getUser?.();
    if (!user?.id) return this.invoke("install");
    const userId = String(user.id);
    const pending = this.inFlight.get(userId);
    if (pending) return pending;
    const operation = this.invokeForUser("install", {}, userId).finally(() => {
      if (this.inFlight.get(userId) === operation) this.inFlight.delete(userId);
    });
    this.inFlight.set(userId, operation);
    const result = await operation;
    if (!result.ok) this.warn("zladen.install.failed", { message: result.error instanceof Error ? result.error.message : String(result.error) });
    return result;
  }
  setState(state) {
    if (!["active", "blocked", "unsubscribed"].includes(state)) {
      return Promise.resolve(Err(new Error("\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u043E\u0435 \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u0441\u0438\u0441\u0442\u0435\u043C\u043D\u043E\u0433\u043E \u0431\u043E\u0442\u0430.")));
    }
    return this.invoke("state", { state });
  }
  getOwnerProfile() {
    return this.invoke("profile");
  }
  getPublicProfile() {
    return this.invoke("public_profile");
  }
  async getAvatarPreviewUrl(path) {
    if (!path || !this.client?.storage) return null;
    try {
      const storage = this.client.storage.from("avatars");
      const signed = await storage.createSignedUrl(path, 3600);
      if (!signed.error && signed.data?.signedUrl) return signed.data.signedUrl;
      const fallback = storage.getPublicUrl?.(path);
      return fallback?.data?.publicUrl || null;
    } catch (error) {
      this.warn("zladen.avatar.preview_failed", { message: error instanceof Error ? error.message : String(error) });
      return null;
    }
  }
  async updateOwnerProfile({
    display_name,
    username,
    avatar_path,
    avatarFile
  } = {}) {
    let uploadedPath = avatar_path ?? void 0;
    let cleanupPath = null;
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
      const userId = String(user.id);
      if (avatarFile) {
        if (!Number.isFinite(avatarFile.size) || avatarFile.size <= 0 || avatarFile.size > 3 * 1024 * 1024) {
          return Err(new Error("\u0410\u0432\u0430\u0442\u0430\u0440 \u0417\u043B\u044B\u0434\u0438 \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C \u0431\u043E\u043B\u044C\u0448\u0435 0 \u0438 \u043D\u0435 \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C 3 \u041C\u0411."));
        }
        if (!["image/jpeg", "image/png", "image/webp"].includes(avatarFile.type)) {
          return Err(new Error("\u041F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u044E\u0442\u0441\u044F JPG, PNG \u0438 WebP."));
        }
        const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[avatarFile.type];
        if (typeof globalThis.crypto?.randomUUID !== "function") {
          return Err(new Error("\u0411\u0440\u0430\u0443\u0437\u0435\u0440 \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442 \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u0443\u044E \u0433\u0435\u043D\u0435\u0440\u0430\u0446\u0438\u044E \u0438\u043C\u0435\u043D\u0438 \u0444\u0430\u0439\u043B\u0430."));
        }
        uploadedPath = userId + "/system-bots/zladen/" + globalThis.crypto.randomUUID() + "." + ext;
        cleanupPath = uploadedPath;
        const storage = this.client?.storage?.from("avatars");
        if (!storage?.upload) return Err(new Error("\u0425\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435 \u0430\u0432\u0430\u0442\u0430\u0440\u043E\u0432 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E."));
        const upload = await storage.upload(uploadedPath, avatarFile, {
          contentType: avatarFile.type,
          upsert: false
        });
        if (upload?.error) return Err(upload.error);
      }
      const result = await this.invokeForUser("owner_update", {
        display_name,
        username,
        avatar_path: uploadedPath
      }, userId);
      if (!result.ok && cleanupPath) {
        try {
          await this.client?.storage?.from("avatars")?.remove?.([cleanupPath]);
        } catch (error) {
          this.warn("zladen.avatar.cleanup_failed", { message: error instanceof Error ? error.message : String(error) });
        }
      }
      return result;
    } catch (error) {
      if (cleanupPath) {
        try {
          await this.client?.storage?.from("avatars")?.remove?.([cleanupPath]);
        } catch (cleanupError) {
          this.warn("zladen.avatar.cleanup_failed", { message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError) });
        }
      }
      this.warn("zladen.profile.update_failed", { message: error instanceof Error ? error.message : String(error) });
      return Err(error instanceof Error ? error : new Error(String(error || "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430")));
    }
  }
}
export {
  ZladenBotService
};
