import {
  CHANNEL_MEMBER_ROLES,
  normalizeChannelHandle,
  normalizeChannelTitle
} from "../domain/channel.js";
function ok(value) {
  return { ok: true, value };
}
function err(error) {
  return { ok: false, error };
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (isRecord(error) && typeof error.message === "string") return error.message;
  return String(error);
}
class ChannelCommandService {
  client;
  getUser;
  notify;
  reloadDirectory;
  reloadChannel;
  reopenSettings;
  getChannel;
  setChannel;
  confirm;
  prompt;
  closeModal;
  logger;
  inFlight = /* @__PURE__ */ new Set();
  constructor({
    client,
    getUser,
    notify = () => {
    },
    reloadDirectory = async () => {
    },
    reloadChannel = async () => {
    },
    reopenSettings = async () => {
    },
    getChannel = () => null,
    setChannel = () => {
    },
    confirm = globalThis.confirm?.bind(globalThis),
    prompt = globalThis.prompt?.bind(globalThis),
    closeModal = null,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.reloadDirectory = reloadDirectory;
    this.reloadChannel = reloadChannel;
    this.reopenSettings = reopenSettings;
    this.getChannel = getChannel;
    this.setChannel = setChannel;
    this.confirm = confirm || (() => false);
    this.prompt = prompt || (() => null);
    this.closeModal = closeModal;
    this.logger = logger;
  }
  async create({
    title,
    description = "",
    username = null,
    isPublic = true,
    isSecret = false,
    avatarFile = null
  } = {}) {
    const current = this.getUser?.();
    if (!current?.id) return err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    const titleResult = normalizeChannelTitle(title);
    if (!titleResult.ok) return err(new Error(titleResult.error));
    const channelTitle = titleResult.value;
    if (isSecret && isPublic) return err(new Error("\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u043A\u0430\u043D\u0430\u043B \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C \u0437\u0430\u043A\u0440\u044B\u0442\u044B\u043C."));
    let channelUsername = null;
    if (username != null && String(username).trim() !== "") {
      const handleResult = normalizeChannelHandle(username);
      if (!handleResult.ok) return err(new Error(handleResult.error));
      channelUsername = handleResult.value;
    }
    const channelDescription = String(description || "").trim();
    if (channelDescription.length > 1e3) {
      return err(new Error("\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435 \u043A\u0430\u043D\u0430\u043B\u0430 \u043D\u0435 \u0434\u043E\u043B\u0436\u043D\u043E \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C 1000 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432."));
    }
    return this.exclusive("channel-create", async () => {
      let avatarPath = null;
      if (avatarFile) {
        if (avatarFile.size > 3 * 1024 * 1024) {
          return err(new Error("\u0410\u0432\u0430\u0442\u0430\u0440 \u043D\u0435 \u0434\u043E\u043B\u0436\u0435\u043D \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C 3 \u041C\u0411."));
        }
        if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(avatarFile.type)) {
          return err(new Error("\u0424\u043E\u0440\u043C\u0430\u0442 \u0430\u0432\u0430\u0442\u0430\u0440\u0430 \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442\u0441\u044F."));
        }
        const ext = (avatarFile.name?.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
        avatarPath = `${current.id}/channels/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await this.client.storage.from("avatars").upload(avatarPath, avatarFile, {
          contentType: avatarFile.type || "image/jpeg",
          upsert: false
        });
        if (uploadError) return err(uploadError);
      }
      const cleanupAvatar = async () => {
        if (!avatarPath) return;
        await this.#runUiEffect("create.avatar_cleanup", async () => {
          const { error: cleanupError } = await this.client.storage.from("avatars").remove([avatarPath]);
          if (cleanupError) throw cleanupError;
        }, { path: avatarPath });
      };
      let created;
      try {
        created = await this.client.rpc("rim_create_channel", {
          p_title: channelTitle,
          p_description: channelDescription,
          p_username: channelUsername,
          p_is_public: !!isPublic,
          p_avatar_path: avatarPath,
          p_e2e_enabled: isSecret === true
        });
      } catch (error) {
        await cleanupAvatar();
        return err(error);
      }
      if (created.error) {
        await cleanupAvatar();
        return err(created.error);
      }
      const rawChannelId = typeof created.data === "string" ? created.data : isRecord(created.data) ? created.data.id ?? created.data.channel_id : null;
      const channelId = rawChannelId == null ? "" : String(rawChannelId);
      if (!channelId) {
        await cleanupAvatar();
        return err(new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u0441\u043E\u0437\u0434\u0430\u043B \u043A\u0430\u043D\u0430\u043B, \u043D\u043E \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B \u0435\u0433\u043E \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440."));
      }
      await this.#runUiEffect("create.modal_close", () => this.closeModal?.(), { channelId });
      await this.#runUiEffect("create.directory_refresh", () => this.reloadDirectory?.(), { channelId });
      await this.#runUiEffect("create.open", () => this.reloadChannel?.(channelId), { channelId });
      return ok({
        id: channelId,
        title: channelTitle,
        username: channelUsername,
        is_public: !!isPublic,
        e2e_mode: isSecret ? "required" : "off",
        avatar_path: avatarPath
      });
    });
  }
  async exclusive(key, operation) {
    if (this.inFlight.has(key)) return err(new Error("\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u0443\u0436\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F."));
    this.inFlight.add(key);
    try {
      return await operation();
    } catch (error) {
      return err(error);
    } finally {
      this.inFlight.delete(key);
    }
  }
  #requireUser() {
    const user = this.getUser?.();
    if (!user?.id) return err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    return ok(user);
  }
  async #runUiEffect(event, operation, details = {}) {
    try {
      await operation();
      return true;
    } catch (error) {
      try {
        this.logger?.warn?.(`channel.${event}.failed`, {
          ...details,
          message: errorMessage(error)
        });
      } catch {
      }
      return false;
    }
  }
  async join(channelId) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!channelId) return err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D \u043A\u0430\u043D\u0430\u043B."));
    return this.exclusive(`channel-join:${channelId}`, async () => {
      const { error } = await this.client.rpc("rim_channel_join", { p_channel_id: channelId });
      if (error) return err(error);
      await this.#runUiEffect("join.directory", () => this.reloadDirectory(), { channelId });
      await this.#runUiEffect("join.channel", () => this.reloadChannel(channelId), { channelId });
      return ok(true);
    });
  }
  async leave(channelId, { skipConfirm = false } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!channelId) return err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D \u043A\u0430\u043D\u0430\u043B."));
    if (!skipConfirm && !this.confirm("\u041E\u0442\u043F\u0438\u0441\u0430\u0442\u044C\u0441\u044F \u043E\u0442 \u043A\u0430\u043D\u0430\u043B\u0430?")) return ok({ cancelled: true });
    return this.exclusive(`channel-leave:${channelId}`, async () => {
      const { error } = await this.client.rpc("rim_channel_leave", { p_channel_id: channelId });
      if (error) return err(error);
      await this.#runUiEffect("leave.directory", () => this.reloadDirectory(), { channelId });
      await this.#runUiEffect("leave.channel", () => this.reloadChannel(channelId), { channelId });
      return ok(true);
    });
  }
  async moderate(channelId, userId, action, { skipPrompts = false, durationHours = null, reason = "" } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!channelId || !userId) return err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D \u043A\u0430\u043D\u0430\u043B \u0438\u043B\u0438 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C."));
    const normalized = String(action || "").toLowerCase();
    if (!["mute", "kick", "ban"].includes(normalized)) {
      return err(new Error("\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u043E\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435 \u043C\u043E\u0434\u0435\u0440\u0430\u0446\u0438\u0438."));
    }
    let hours = durationHours;
    let reasonText = reason;
    if (!skipPrompts) {
      if (normalized === "mute") {
        const raw = this.prompt("\u0421\u0440\u043E\u043A \u043C\u0443\u0442\u0430 \u0432 \u0447\u0430\u0441\u0430\u0445 (1\u20138760):", "24");
        if (raw === null) return ok({ cancelled: true });
        hours = Number(raw);
        if (hours === null || !Number.isInteger(hours) || hours < 1 || hours > 8760) {
          return err(new Error("\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u0446\u0435\u043B\u043E\u0435 \u0447\u0438\u0441\u043B\u043E \u0447\u0430\u0441\u043E\u0432 \u043E\u0442 1 \u0434\u043E 8760."));
        }
      } else if (!this.confirm(normalized === "ban" ? "\u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F?" : "\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0438\u0437 \u043F\u043E\u0434\u043F\u0438\u0441\u0447\u0438\u043A\u043E\u0432?")) {
        return ok({ cancelled: true });
      }
      const reasonRaw = this.prompt("\u041F\u0440\u0438\u0447\u0438\u043D\u0430 (\u043D\u0435\u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E):", "");
      if (reasonRaw === null) return ok({ cancelled: true });
      reasonText = reasonRaw || "";
    }
    if (normalized === "mute" && (hours === null || !Number.isInteger(hours) || hours < 1 || hours > 8760)) {
      return err(new Error("\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u0446\u0435\u043B\u043E\u0435 \u0447\u0438\u0441\u043B\u043E \u0447\u0430\u0441\u043E\u0432 \u043E\u0442 1 \u0434\u043E 8760."));
    }
    reasonText = String(reasonText ?? "").trim().slice(0, 500);
    return this.exclusive(`channel-mod:${channelId}:${userId}:${normalized}`, async () => {
      const { error } = await this.client.rpc("rim_channel_moderate_member", {
        p_channel_id: channelId,
        p_user_id: userId,
        p_action: normalized,
        p_reason: reasonText,
        p_duration_hours: normalized === "mute" ? hours : null
      });
      if (error) return err(error);
      await this.#runUiEffect("moderate.refresh", () => this.reopenSettings(), { channelId, userId });
      return ok(true);
    });
  }
  async unrestrict(channelId, userId, action) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!channelId || !userId) return err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D \u043A\u0430\u043D\u0430\u043B \u0438\u043B\u0438 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C."));
    const normalized = String(action || "").toLowerCase();
    if (!["unmute", "unban"].includes(normalized)) {
      return err(new Error("\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u043E\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435 \u0441\u043D\u044F\u0442\u0438\u044F \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u044F."));
    }
    return this.exclusive(`channel-unrestrict:${channelId}:${userId}:${normalized}`, async () => {
      const { error } = await this.client.rpc("rim_channel_moderate_member", {
        p_channel_id: channelId,
        p_user_id: userId,
        p_action: normalized,
        p_reason: null,
        p_duration_hours: null
      });
      if (error) return err(error);
      await this.#runUiEffect("unrestrict.refresh", () => this.reopenSettings(), { channelId, userId });
      return ok(true);
    });
  }
  async saveSettings(form = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const channel = this.getChannel?.() || null;
    if (!channel?.id) return err(new Error("\u041A\u0430\u043D\u0430\u043B \u043D\u0435 \u0432\u044B\u0431\u0440\u0430\u043D."));
    const titleResult = normalizeChannelTitle(form.title);
    if (!titleResult.ok) return err(new Error(titleResult.error));
    const title = titleResult.value;
    const rawUsername = String(form.username ?? "").trim();
    const description = String(form.description ?? "").trim();
    const isPublic = form.isPublic === true || form.isPublic === "true";
    const discussion = form.discussionConversationId || null;
    if (description.length > 1e3) return err(new Error("\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435 \u043A\u0430\u043D\u0430\u043B\u0430 \u043D\u0435 \u0434\u043E\u043B\u0436\u043D\u043E \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C 1000 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432."));
    const handleResult = rawUsername ? normalizeChannelHandle(rawUsername) : { ok: true, value: "" };
    if (!handleResult.ok) return err(new Error("\u0410\u0434\u0440\u0435\u0441 \u043A\u0430\u043D\u0430\u043B\u0430: " + handleResult.error));
    const username = handleResult.value;
    return this.exclusive(`channel-save:${channel.id}`, async () => {
      const { data, error } = await this.client.from("channels").update({
        title,
        description: description || "",
        username: username || null,
        is_public: isPublic
      }).eq("id", channel.id).select("*").single();
      if (error) return err(error);
      const { error: groupError } = await this.client.rpc("rim_set_channel_discussion", {
        p_channel_id: channel.id,
        p_conversation_id: discussion
      });
      const next = {
        ...isRecord(data) ? data : {},
        id: channel.id,
        discussion_conversation_id: discussion
      };
      await this.#runUiEffect("settings.state", () => this.setChannel?.(next), { channelId: channel.id });
      if (groupError) {
        return ok({
          channel: next,
          warning: "\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u044B, \u043D\u043E \u0433\u0440\u0443\u043F\u043F\u0430 \u043D\u0435 \u043F\u0440\u0438\u0432\u044F\u0437\u0430\u043D\u0430: " + errorMessage(groupError)
        });
      }
      await this.#runUiEffect("settings.refresh", () => this.reloadChannel(channel.id), { channelId: channel.id });
      return ok({ channel: next });
    });
  }
  async changeAvatar(file) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const channel = this.getChannel?.() || null;
    if (!channel?.id) return err(new Error("\u041A\u0430\u043D\u0430\u043B \u043D\u0435 \u0432\u044B\u0431\u0440\u0430\u043D."));
    if (!file) return err(new Error("\u0424\u0430\u0439\u043B \u043D\u0435 \u0432\u044B\u0431\u0440\u0430\u043D."));
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowed.includes(file.type) || file.size > 3 * 1024 * 1024) {
      return err(new Error("\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 JPG, PNG, WEBP \u0438\u043B\u0438 GIF \u0434\u043E 3 \u041C\u0411."));
    }
    return this.exclusive(`channel-avatar:${channel.id}`, async () => {
      const ext = (file.name?.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const path = `${user.value.id}/channels/${channel.id}/${crypto.randomUUID()}.${ext}`;
      const { error: up } = await this.client.storage.from("avatars").upload(path, file, {
        contentType: file.type,
        upsert: false
      });
      if (up) return err(up);
      const cleanupUploadedAvatar = async () => this.#runUiEffect("avatar.cleanup", async () => {
        const { error: cleanupError } = await this.client.storage.from("avatars").remove([path]);
        if (cleanupError) throw cleanupError;
      }, { channelId: channel.id, path });
      let updated;
      try {
        updated = await this.client.from("channels").update({ avatar_path: path }).eq("id", channel.id);
      } catch (error) {
        await cleanupUploadedAvatar();
        return err(error);
      }
      if (updated.error) {
        await cleanupUploadedAvatar();
        return err(updated.error);
      }
      const next = { ...channel, avatar_path: path };
      await this.#runUiEffect("avatar.state", () => this.setChannel?.(next), { channelId: channel.id });
      await this.#runUiEffect("avatar.refresh", () => this.reloadChannel(channel.id), { channelId: channel.id });
      return ok(next);
    });
  }
  async createInvite(options = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const channel = this.getChannel?.() || null;
    if (!channel?.id) return err(new Error("\u041A\u0430\u043D\u0430\u043B \u043D\u0435 \u0432\u044B\u0431\u0440\u0430\u043D."));
    const hasMaxUses = Object.prototype.hasOwnProperty.call(options, "maxUses");
    const hasDays = Object.prototype.hasOwnProperty.call(options, "days");
    let max = options.maxUses ?? null;
    let dayCount = options.days ?? null;
    if (!hasMaxUses) {
      const maxRaw = this.prompt("\u041B\u0438\u043C\u0438\u0442 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u0439 (\u043F\u0443\u0441\u0442\u043E \u2014 \u0431\u0435\u0437 \u043B\u0438\u043C\u0438\u0442\u0430):", "");
      if (maxRaw === null) return ok({ cancelled: true });
      max = maxRaw.trim() ? Number(maxRaw) : null;
    }
    if (max !== null && (!Number.isInteger(max) || max < 1 || max > 1e5)) {
      return err(new Error("\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u0446\u0435\u043B\u043E\u0435 \u0447\u0438\u0441\u043B\u043E \u043E\u0442 1 \u0434\u043E 100000."));
    }
    if (!hasDays) {
      const daysRaw = this.prompt("\u0421\u0440\u043E\u043A \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u0432 \u0434\u043D\u044F\u0445 (\u043F\u0443\u0441\u0442\u043E \u2014 \u0431\u0435\u0437 \u0441\u0440\u043E\u043A\u0430):", "");
      if (daysRaw === null) return ok({ cancelled: true });
      dayCount = daysRaw.trim() ? Number(daysRaw) : null;
    }
    if (dayCount !== null && (!Number.isInteger(dayCount) || dayCount < 1 || dayCount > 3650)) {
      return err(new Error("\u0421\u0440\u043E\u043A \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C \u043E\u0442 1 \u0434\u043E 3650 \u0434\u043D\u0435\u0439."));
    }
    const expires = dayCount ? new Date(Date.now() + dayCount * 864e5).toISOString() : null;
    return this.exclusive(`channel-invite:${channel.id}`, async () => {
      const { data, error } = await this.client.rpc("rim_channel_create_invite", {
        p_channel_id: channel.id,
        p_max_uses: max,
        p_expires_at: expires
      });
      if (error) return err(error);
      const item = Array.isArray(data) ? data[0] : data;
      if (!item) return err(new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B \u043A\u043E\u0434 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F."));
      return ok(item);
    });
  }
  async revokeInvite(inviteId, { skipConfirm = false } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!inviteId) return err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D\u043E \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435."));
    if (!skipConfirm && !this.confirm("\u041E\u0442\u043E\u0437\u0432\u0430\u0442\u044C \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435?")) return ok({ cancelled: true });
    return this.exclusive(`channel-invite-revoke:${inviteId}`, async () => {
      const { error } = await this.client.rpc("rim_channel_revoke_invite", { p_invite_id: inviteId });
      if (error) return err(error);
      await this.#runUiEffect("invite.revoke.refresh", () => this.reopenSettings(), { inviteId });
      return ok(true);
    });
  }
  async joinByInvite(code) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const value = String(code ?? "").trim();
    if (!value) return ok({ cancelled: true });
    return this.exclusive(`channel-invite-join:${value}`, async () => {
      const { data, error } = await this.client.rpc("rim_channel_join_invite", { p_code: value });
      if (error) return err(error);
      await this.#runUiEffect("invite.join.directory", () => this.reloadDirectory(), { channelId: data || null });
      if (data) await this.#runUiEffect("invite.join.channel", () => this.reloadChannel(String(data)), { channelId: data });
      return ok(data);
    });
  }
  async setMemberRoleByUsername({
    username,
    role
  } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const channel = this.getChannel?.() || null;
    if (!channel?.id) return err(new Error("\u041A\u0430\u043D\u0430\u043B \u043D\u0435 \u0432\u044B\u0431\u0440\u0430\u043D."));
    const name = String(username ?? "").trim().replace(/^@/, "");
    if (!name) return err(new Error("\u0412\u0432\u0435\u0434\u0438\u0442\u0435 username \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430."));
    if (!/^[A-Za-z0-9_]{3,32}$/.test(name)) {
      return err(new Error("Username \u0434\u043E\u043B\u0436\u0435\u043D \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C 3\u201332 \u043B\u0430\u0442\u0438\u043D\u0441\u043A\u0438\u0445 \u0441\u0438\u043C\u0432\u043E\u043B\u0430, \u0446\u0438\u0444\u0440\u044B \u0438\u043B\u0438 \u043F\u043E\u0434\u0447\u0451\u0440\u043A\u0438\u0432\u0430\u043D\u0438\u044F."));
    }
    const normalizedRole = String(role ?? "").trim();
    const validRoles = Object.values(CHANNEL_MEMBER_ROLES);
    if (!validRoles.includes(normalizedRole)) {
      return err(new Error("\u041D\u0435\u0434\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u0430\u044F \u0440\u043E\u043B\u044C \u043A\u0430\u043D\u0430\u043B\u0430."));
    }
    const roleValue = normalizedRole;
    return this.exclusive(`channel-role:${channel.id}:${name}`, async () => {
      const { data: profile, error: profileError } = await this.client.from("profiles").select("id,username").eq("username", name).maybeSingle();
      if (profileError) return err(profileError);
      if (!isRecord(profile) || typeof profile.id !== "string") return err(new Error("\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D."));
      const { data: changed, error } = await this.client.rpc("rim_channel_set_member_role", {
        p_channel_id: channel.id,
        p_user_id: profile.id,
        p_role: roleValue
      });
      if (error) return err(error);
      if (!changed) return err(new Error("\u042D\u0442\u043E\u0442 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u0441\u043E\u0441\u0442\u043E\u0438\u0442 \u0432 \u043A\u0430\u043D\u0430\u043B\u0435."));
      await this.#runUiEffect("role.refresh", () => this.reopenSettings(), { channelId: channel.id, username: name });
      return ok(true);
    });
  }
}
export {
  ChannelCommandService
};
